import { useCallback } from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { platformClient } from '../platform';
import { findDuplicateLocations } from '../core/manuscript/duplicate-location-check';
import {
  isSnapshotLockToggleAllowed,
  normalizeCardManifestHash,
  type SnapshotListItem,
  type SnapshotRetentionPolicy,
} from '../features/history/snapshot-ui';
import type { ScheduledCheckpointPolicy } from '../core/workspace/scheduled-checkpoint';
import type { FormatPreset } from '../core/manuscript/format-preset';
import type { StructureNode } from '../core/workspace/project-model';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { WorkspaceProject } from './shared';

export interface CardSnapshotArchive {
  readonly manifestHash: string;
  readonly fileCount?: number;
  readonly archivedAt?: string;
}

export interface RetentionPolicyChangeOutcome {
  readonly policy: SnapshotRetentionPolicy;
  readonly statusText: string;
}

export function describeRetentionPolicyChange(
  policy: SnapshotRetentionPolicy,
): RetentionPolicyChangeOutcome {
  return {
    policy,
    statusText: `保留策略已设为每场景 ${policy.maxCountPerScene} 份、保留 ${policy.retainDays} 天${policy.keepLocked ? '、保护锁定快照' : ''}`,
  };
}

export function prepareCardSnapshotRestoreCall(
  manifestHash: string,
): { manifestHash: string } | null {
  const normalizedHash = normalizeCardManifestHash(manifestHash);
  return normalizedHash === null ? null : { manifestHash: normalizedHash };
}

export interface SnapshotActionsDeps {
  readonly project: WorkspaceProject | null;
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly activeSceneId: string | null;
  readonly activeSceneIdRef: RefObject<string | null>;
  readonly activeSceneRelativePathRef: RefObject<string>;
  readonly activeFormatPreset: FormatPreset;
  readonly nodes: readonly StructureNode[];
  readonly sceneTextByNode: Readonly<Record<string, string>>;
  readonly snapshotRetentionPolicy: SnapshotRetentionPolicy;
  readonly scheduledCheckpointEnabled: boolean;
  readonly scheduledCheckpointDocument: {
    readonly policy: ScheduledCheckpointPolicy;
    readonly lastCheckpointAt: string | null;
  };
  readonly flushPendingSaveRefCallback: () => void;
  readonly persistNodes: (updatedNodes: readonly StructureNode[], previousNodes: readonly StructureNode[]) => void;
  readonly restoreCardBundleFromRecords: (records: readonly import('../platform/commands').CardFileRecord[]) => {
    readonly bundle: import('./shared').CardBundle;
  };
  readonly setSnapshotRetentionPolicy?: Dispatch<SetStateAction<SnapshotRetentionPolicy>>;
  readonly setSnapshotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setSaveErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setSnapshots: Dispatch<SetStateAction<readonly SnapshotListItem[]>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setCardBundle: Dispatch<SetStateAction<import('./shared').CardBundle>>;
  readonly setCardSnapshotArchives: Dispatch<SetStateAction<readonly CardSnapshotArchive[]>>;
  readonly setUndoHistory: Dispatch<SetStateAction<readonly import('./shared').UndoEntry[]>>;
  readonly setRedoHistory: Dispatch<SetStateAction<readonly import('./shared').UndoEntry[]>>;
  readonly setScheduledCheckpointEnabled: Dispatch<SetStateAction<boolean>>;
  readonly setScheduledCheckpointDocument: Dispatch<SetStateAction<{
    readonly version: 1;
    readonly policy: ScheduledCheckpointPolicy;
    readonly lastCheckpointAt: string | null;
  }>>;
  readonly workspaceStore: WorkspaceStore;
  readonly sceneRelativePathForNode: (node: StructureNode | null, nodeId: string) => string;
}

export function useSnapshotActions(deps: SnapshotActionsDeps) {
  const {
    project, projectRef, activeSceneId, activeSceneIdRef, activeSceneRelativePathRef,
    activeFormatPreset, nodes, sceneTextByNode, snapshotRetentionPolicy,
    scheduledCheckpointEnabled, scheduledCheckpointDocument,
    flushPendingSaveRefCallback, persistNodes, restoreCardBundleFromRecords,
    setSnapshotRetentionPolicy, setSnapshotStatusText, setSaveErrorText, setSnapshots, setSceneTextByNode, setCardBundle,
    setCardSnapshotArchives, setUndoHistory, setRedoHistory,
    setScheduledCheckpointEnabled, setScheduledCheckpointDocument, workspaceStore,
    sceneRelativePathForNode,
  } = deps;

  const handleNamedCheckpoint = useCallback((sceneId: string, label: string) => {
    if (project === null) {
      setSnapshotStatusText('作品尚未创建，无法打点');
      return;
    }
    const relativePath = sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    flushPendingSaveRefCallback();
    void platformClient.createSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId,
      label,
      reason: 'manual',
    }).then((result) => {
      setSnapshotStatusText(`已留命名快照 ${result.snapshot_id}（${relativePath}）`);
    }).catch((error: unknown) => {
      setSnapshotStatusText(`打点失败：${String(error)}`);
    });
  }, [flushPendingSaveRefCallback, nodes, project, sceneRelativePathForNode, setSnapshotStatusText]);

  // 一键重排只改疑似重复场景的标题后缀编号，先留快照再按场景小命令落盘，不动场景正文。
  const handleReorderDuplicateLocations = useCallback(() => {
    const currentProject = projectRef.current;
    if (currentProject === null) {
      setSnapshotStatusText('作品尚未创建，无法重排地点');
      return;
    }
    flushPendingSaveRefCallback();
    const sceneNodes = nodes
      .filter((node) => node.levelKind === 'scene')
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder);
    const { notices, locationBySceneId } = findDuplicateLocations(
      sceneNodes.map((node) => ({
        sceneId: node.nodeId,
        text: `${node.displayTitle}\n${sceneTextByNode[node.nodeId] ?? ''}`,
      })),
      activeFormatPreset,
    );
    if (notices.length === 0) {
      setSnapshotStatusText('未发现疑似同名地点，无需重排');
      return;
    }
    const occurrenceByLocation: Record<string, number> = {};
    const suffixBySceneId: Record<string, string> = {};
    for (const node of sceneNodes) {
      const location = locationBySceneId[node.nodeId];
      if (location === undefined) continue;
      const nextCount = (occurrenceByLocation[location] ?? 0) + 1;
      occurrenceByLocation[location] = nextCount;
      suffixBySceneId[node.nodeId] = nextCount === 1 ? location : `${location}（${nextCount}）`;
    }
    const affectedSceneIds = new Set(notices.map((notice) => notice.sceneId));
    const updatedNodes = nodes.map((node) => {
      const suffix = suffixBySceneId[node.nodeId];
      if (suffix === undefined || !affectedSceneIds.has(node.nodeId)) return node;
      const baseTitle = node.displayTitle.replace(/（\d+）$/, '');
      return { ...node, displayTitle: `${baseTitle}（${suffix}）` };
    });
    void platformClient.createSnapshot({
      projectDirectory: currentProject.projectDirectory,
      projectId: currentProject.projectId,
      sceneId: activeSceneId ?? [...affectedSceneIds][0],
      label: '一键重排地点前留档',
      reason: 'manual',
    }).then(() => persistNodes(updatedNodes, nodes)).then(() => {
      setSnapshotStatusText(`已重排 ${affectedSceneIds.size} 个疑似同名地点场景标题并保存结构树`);
    }).catch((error: unknown) => {
      setSnapshotStatusText(`重排地点失败：${String(error)}`);
    });
  }, [activeFormatPreset, activeSceneId, flushPendingSaveRefCallback, nodes, persistNodes, projectRef, sceneTextByNode, setSnapshotStatusText]);

  const handleRestoreSnapshot = useCallback((snapshotId: string) => {
    if (project === null) {
      setSnapshotStatusText('作品尚未创建，无法回退');
      return;
    }
    flushPendingSaveRefCallback();
    void platformClient.createSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId: activeSceneId ?? snapshotId,
      label: '回退前留档',
      reason: 'before_restore',
    }).then((backup) => platformClient.restoreSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      snapshotId,
    }).then((restoredCount) => ({ backupId: backup.snapshot_id, restoredCount })))
      .then((outcome) => {
        const sceneId = activeSceneIdRef.current;
        if (sceneId !== null) {
          void platformClient.loadSceneText({
            projectDirectory: project.projectDirectory,
            sceneRelativePath: activeSceneRelativePathRef.current,
          }).then((restoredText) => {
            setUndoHistory([]);
            setRedoHistory([]);
            setSceneTextByNode((previous) => ({ ...previous, [sceneId]: restoredText }));
          }).catch((error: unknown) => {
            setSaveErrorText(`回退后重读正文失败：${String(error)}`);
          });
        }
        setUndoHistory([]);
        setRedoHistory([]);
        setSnapshotStatusText(`已回退 ${outcome.restoredCount} 个场景，回退前留档 ${outcome.backupId}`);
        workspaceStore.setSaveStatus('saved');
      })
      .catch((error: unknown) => {
        setSnapshotStatusText(`快照回退失败：${String(error)}`);
      });
  }, [activeSceneId, activeSceneIdRef, activeSceneRelativePathRef, flushPendingSaveRefCallback, project, setRedoHistory, setSaveErrorText, setSnapshotStatusText, setUndoHistory, workspaceStore]);

  const handleRetentionPolicyChange = useCallback((policy: SnapshotRetentionPolicy) => {
    const outcome = describeRetentionPolicyChange(policy);
    setSnapshotRetentionPolicy?.(outcome.policy);
    setSnapshotStatusText(outcome.statusText);
  }, [setSnapshotRetentionPolicy, setSnapshotStatusText]);

  const handleApplyRetentionPolicy = useCallback((_snapshotIds: readonly string[]) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.applySnapshotRetentionPolicy({
      projectId: currentProject.projectId,
      maxCountPerScene: snapshotRetentionPolicy.maxCountPerScene,
      retainDays: snapshotRetentionPolicy.retainDays,
      keepLocked: snapshotRetentionPolicy.keepLocked,
    }).then((result) => {
      const removed = new Set(result.removedSnapshotIds);
      setSnapshots((previous) => previous.filter((entry) => !removed.has(entry.snapshotId)));
      setSnapshotStatusText(`已按保留策略清理 ${result.removedCount} 条快照，剩余 ${result.remainingCount} 条`);
    }).catch((error: unknown) => setSnapshotStatusText(`保留策略执行失败：${String(error)}`));
  }, [projectRef, setSnapshotStatusText, setSnapshots, snapshotRetentionPolicy]);

  const handleArchiveCardSnapshotAndRecord = useCallback(() => {
    const currentProject = projectRef.current;
    if (currentProject === null) {
      setSnapshotStatusText('作品尚未创建，无法归档卡片快照');
      return;
    }
    void platformClient.createCardSnapshot({ projectId: currentProject.projectId })
      .then((result) => {
        setCardSnapshotArchives((previous) => [
          { manifestHash: result.manifestHash, fileCount: result.fileCount, archivedAt: new Date().toISOString() },
          ...previous,
        ]);
        setSnapshotStatusText(`卡片快照已归档：${result.manifestHash}（${result.fileCount} 个文件）`);
      })
      .catch((error: unknown) => setSnapshotStatusText(`卡片快照归档失败：${String(error)}`));
  }, [projectRef, setCardSnapshotArchives, setSnapshotStatusText]);

  const handleRestoreCardSnapshotAndReload = useCallback((manifestHash: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null) {
      setSnapshotStatusText('作品尚未创建，无法回退卡片快照');
      return;
    }
    const preparedCall = prepareCardSnapshotRestoreCall(manifestHash);
    if (preparedCall === null) {
      setSnapshotStatusText('卡片快照回退清单哈希无效，已取消回退');
      return;
    }
    void platformClient.restoreCardSnapshot({
      projectId: currentProject.projectId,
      manifestHash: preparedCall.manifestHash,
    })
      .then(async (result) => {
        const restored = await platformClient.loadProjectCards({ projectId: currentProject.projectId });
        setCardBundle(restoreCardBundleFromRecords(restored.cards).bundle);
        setSnapshotStatusText(
          `卡片快照已回退至 ${result.manifestHash}，回退前留档 ${result.beforeRestoreManifestHash}；需刷新工程核对卡片真源`,
        );
      })
      .catch((error: unknown) => setSnapshotStatusText(`卡片快照回退失败：${String(error)}`));
  }, [projectRef, restoreCardBundleFromRecords, setCardBundle, setSnapshotStatusText]);

  const handleToggleSnapshotLock = useCallback((snapshotId: string, locked: boolean) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.setSnapshotLock({
      projectId: currentProject.projectId,
      snapshotId,
      locked,
    }).then((applied) => {
      if (!applied) return;
      setSnapshots((previous) => previous.map((entry) => (
        entry.snapshotId === snapshotId && isSnapshotLockToggleAllowed(entry)
          ? { ...entry, isLocked: locked }
          : entry
      )));
      setSnapshotStatusText(`快照 ${snapshotId} 锁定状态已更新为 ${locked ? '已锁定' : '未锁定'}`);
    }).catch((error: unknown) => setSnapshotStatusText(`快照锁定失败：${String(error)}`));
  }, [projectRef, setSnapshotStatusText, setSnapshots]);

  const handleArchiveCardSnapshot = useCallback(() => {
    if (project === null) return;
    void platformClient.createCardSnapshot({ projectId: project.projectId })
      .then((result) => {
        setCardSnapshotArchives((previous) => [
          { manifestHash: result.manifestHash, fileCount: result.fileCount, archivedAt: new Date().toISOString() },
          ...previous,
        ]);
        setSnapshotStatusText(`卡片快照已归档：${result.manifestHash}（${result.fileCount} 个文件）`);
      })
      .catch((error: unknown) => setSnapshotStatusText(`卡片快照归档失败：${String(error)}`));
  }, [project, setCardSnapshotArchives, setSnapshotStatusText]);

  const handleRestoreCardSnapshot = useCallback((manifestHash: string) => {
    if (project === null) return;
    void platformClient.restoreCardSnapshot({ projectId: project.projectId, manifestHash })
      .then(async (result) => {
        const restored = await platformClient.loadProjectCards({ projectId: project.projectId });
        setCardBundle(restoreCardBundleFromRecords(restored.cards).bundle);
        setSnapshotStatusText(
          `卡片快照已回退至 ${result.manifestHash}，回退前留档 ${result.beforeRestoreManifestHash}；需刷新工程核对卡片真源`,
        );
      })
      .catch((error: unknown) => setSnapshotStatusText(`卡片快照回退失败：${String(error)}`));
  }, [project, restoreCardBundleFromRecords, setCardBundle, setSnapshotStatusText]);

  const handleScheduledCheckpointPolicyChange = useCallback((policy: ScheduledCheckpointPolicy) => {
    setScheduledCheckpointDocument((previous) => ({ ...previous, policy }));
    void platformClient.setScheduledCheckpointPolicy({
      enabled: scheduledCheckpointEnabled,
      intervalMinutes: policy.intervalMinutes,
      onlyWhenSceneDirty: policy.onlyWhenSceneDirty,
      excludeLockedSnapshots: policy.excludeLockedSnapshots,
    }).then((updated) => {
      setScheduledCheckpointEnabled(updated.enabled);
      setSnapshotStatusText(`定时打点策略已更新：每 ${updated.intervalMinutes} 分钟${updated.onlyWhenSceneDirty ? '（仅场景脏时）' : ''}`);
    }).catch((error: unknown) => {
      setSnapshotStatusText(`定时打点策略更新失败：${String(error)}`);
    });
  }, [scheduledCheckpointEnabled, setScheduledCheckpointDocument, setScheduledCheckpointEnabled, setSnapshotStatusText]);

  const handleScheduledCheckpointEnabledChange = useCallback((enabled: boolean) => {
    setScheduledCheckpointEnabled(enabled);
    void platformClient.setScheduledCheckpointPolicy({
      enabled,
      intervalMinutes: scheduledCheckpointDocument.policy.intervalMinutes,
      onlyWhenSceneDirty: scheduledCheckpointDocument.policy.onlyWhenSceneDirty,
      excludeLockedSnapshots: scheduledCheckpointDocument.policy.excludeLockedSnapshots,
    }).then((updated) => {
      setScheduledCheckpointEnabled(updated.enabled);
      setSnapshotStatusText(`定时打点策略：${updated.enabled ? '已启用' : '已停用'} · 每 ${updated.intervalMinutes} 分钟`);
    }).catch((error: unknown) => {
      setScheduledCheckpointEnabled(!enabled);
      setSnapshotStatusText(`定时打点策略更新失败：${String(error)}`);
    });
  }, [scheduledCheckpointDocument.policy, setScheduledCheckpointEnabled, setSnapshotStatusText]);

  return {
    handleNamedCheckpoint,
    handleReorderDuplicateLocations,
    handleRestoreSnapshot,
    handleRetentionPolicyChange,
    handleApplyRetentionPolicy,
    handleToggleSnapshotLock,
    handleArchiveCardSnapshot,
    handleRestoreCardSnapshot,
    handleArchiveCardSnapshotAndRecord,
    handleRestoreCardSnapshotAndReload,
    handleScheduledCheckpointPolicyChange,
    handleScheduledCheckpointEnabledChange,
  };
}
