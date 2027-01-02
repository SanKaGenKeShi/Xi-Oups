import { useCallback, useEffect, useRef } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { platformClient } from '../platform';
import { StructureNodeSchema, type NodeStatus, type StructureNode } from '../core/workspace/project-model';
import { suggestedExportTargetPath } from './use-import-export';
import { REASON_LABELS, type SnapshotListItem, type SnapshotReasonLabel } from '../features/history/snapshot-ui';
import { SceneSaveSerializer } from '../features/editor-infra';
import { AUTOSAVE_DEBOUNCE_MS, CARD_STATUS_SET, MAX_UNDO_HISTORY, type CardBundle, type UndoEntry, type WorkspaceProject } from './shared';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { EventLogEntry, TrashEntryPayload } from '../platform/commands';
import type { DraftRecoveryCandidatePayload } from '../features/app-shell/draft-recovery-types';
import type { AutomationEventEmitter } from './shared';
import type { ScheduledCheckpointPolicyDocument } from '../core/workspace/scheduled-checkpoint';
import type { KeymapRuntime } from '../features/interaction/keymap-runtime';
import type { EditorPaperSettings } from '../features/settings';
import { loadPersistedKeymapBindings } from './use-credentials-and-settings';
import { createKeymapRuntime } from '../features/interaction/keymap-runtime';

// 主进程以 SHA-256(UTF-8 正文) 记录真源哈希，前端须使用同一算法才能判定外部修改。
function sha256HexUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const constants = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const bitLength = bytes.length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  const schedule = new Uint32Array(64);
  const rotateRight = (value: number, shift: number) => (value >>> shift) | (value << (32 - shift));
  for (let blockOffset = 0; blockOffset < paddedLength; blockOffset += 64) {
    for (let wordIndex = 0; wordIndex < 16; wordIndex += 1) {
      schedule[wordIndex] = view.getUint32(blockOffset + wordIndex * 4, false);
    }
    for (let wordIndex = 16; wordIndex < 64; wordIndex += 1) {
      const previous = schedule[wordIndex - 15];
      const earlier = schedule[wordIndex - 2];
      const sigma0 = rotateRight(previous, 7) ^ rotateRight(previous, 18) ^ (previous >>> 3);
      const sigma1 = rotateRight(earlier, 17) ^ rotateRight(earlier, 19) ^ (earlier >>> 10);
      schedule[wordIndex] = (schedule[wordIndex - 16] + sigma0 + schedule[wordIndex - 7] + sigma1) >>> 0;
    }
    let [alpha, beta, gamma, delta, epsilon, zeta, eta, theta] = state;
    for (let wordIndex = 0; wordIndex < 64; wordIndex += 1) {
      const sum1 = rotateRight(epsilon, 6) ^ rotateRight(epsilon, 11) ^ rotateRight(epsilon, 25);
      const choose = (epsilon & zeta) ^ (~epsilon & eta);
      const temp1 = (theta + sum1 + choose + constants[wordIndex] + schedule[wordIndex]) >>> 0;
      const sum0 = rotateRight(alpha, 2) ^ rotateRight(alpha, 13) ^ rotateRight(alpha, 22);
      const majority = (alpha & beta) ^ (alpha & gamma) ^ (beta & gamma);
      const temp2 = (sum0 + majority) >>> 0;
      theta = eta;
      eta = zeta;
      zeta = epsilon;
      epsilon = (delta + temp1) >>> 0;
      delta = gamma;
      gamma = beta;
      beta = alpha;
      alpha = (temp1 + temp2) >>> 0;
    }
    state[0] = (state[0] + alpha) >>> 0;
    state[1] = (state[1] + beta) >>> 0;
    state[2] = (state[2] + gamma) >>> 0;
    state[3] = (state[3] + delta) >>> 0;
    state[4] = (state[4] + epsilon) >>> 0;
    state[5] = (state[5] + zeta) >>> 0;
    state[6] = (state[6] + eta) >>> 0;
    state[7] = (state[7] + theta) >>> 0;
  }
  return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
}



export interface WorkspaceDataDeps {
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly activeSceneIdRef: RefObject<string | null>;
  readonly sceneTextByNodeRef: RefObject<Record<string, string>>;
  readonly activeSceneTextRef: RefObject<string>;
  readonly activeSceneRelativePathRef: RefObject<string>;
  readonly saveTimerRef: RefObject<ReturnType<typeof setTimeout> | null>;
  readonly flushPendingSaveRef: RefObject<() => void>;
  readonly aiHandleRef: RefObject<{ readonly cancel: () => Promise<boolean> } | null>;
  readonly keymapRuntimeRef: RefObject<KeymapRuntime>;
  readonly nodes: readonly StructureNode[];
  readonly exportFormat: import('../features/export/ExportPanel').ExportFormatId;
  readonly externalConflictText: string | null;
  readonly workspaceStore: WorkspaceStore;
  readonly emitAutomationEvent: AutomationEventEmitter;
  readonly sceneRelativePathForNode: (node: StructureNode | null, nodeId: string) => string;
  readonly toWorkspaceProject: (summary: import('../platform/commands').ProjectSummary | {
    readonly projectId: string; readonly title: string; readonly creationMode: string;
    readonly projectDirectory: string; readonly defaultFormatPresetId: string;
  } | {
    readonly project_id: string; readonly title: string;
    readonly creation_mode: string; readonly project_directory: string;
  }) => WorkspaceProject;
  readonly defaultFormatPresetId: string;
  readonly restoreCardBundleFromRecords: (records: readonly import('../platform/commands').CardFileRecord[]) => {
    readonly bundle: CardBundle;
    readonly invalidCount: number;
  };
  readonly setProjects: Dispatch<SetStateAction<readonly WorkspaceProject[]>>;
  readonly setProject: Dispatch<SetStateAction<WorkspaceProject | null>>;
  readonly setNodes: Dispatch<SetStateAction<readonly StructureNode[]>>;
  readonly setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setCardBundle: Dispatch<SetStateAction<CardBundle>>;
  readonly setCardsDirty: Dispatch<SetStateAction<boolean>>;
  readonly setCardsPersisted: Dispatch<SetStateAction<boolean>>;
  readonly setUndoHistory: Dispatch<SetStateAction<readonly UndoEntry[]>>;
  readonly setRedoHistory: Dispatch<SetStateAction<readonly UndoEntry[]>>;
  readonly setSnapshots: Dispatch<SetStateAction<readonly SnapshotListItem[]>>;
  readonly setSnapshotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setEventLogEntries: Dispatch<SetStateAction<readonly EventLogEntry[]>>;
  readonly setTrashEntries: Dispatch<SetStateAction<readonly TrashEntryPayload[]>>;
  readonly setExportTargetPath: Dispatch<SetStateAction<string>>;
  readonly setBackupTargetPath: Dispatch<SetStateAction<string>>;
  readonly setSaveErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setExternalConflictText: Dispatch<SetStateAction<string | null>>;
  readonly setUncleanDraftNotice: Dispatch<SetStateAction<string | null>>;
  readonly setDraftRecoveryCandidates: Dispatch<SetStateAction<readonly DraftRecoveryCandidatePayload[]>>;
  readonly setBackendProbe: Dispatch<SetStateAction<{ readonly statusText: string; readonly fts5Text: string; readonly errorText: string | null }>>;
  readonly setKeymapBindings: Dispatch<SetStateAction<ReturnType<typeof loadPersistedKeymapBindings>>>;
  readonly setEditorPaperApplied: Dispatch<SetStateAction<EditorPaperSettings>>;
  readonly setEditorPaper: Dispatch<SetStateAction<EditorPaperSettings>>;
  readonly setDailyGoalWords: Dispatch<SetStateAction<number>>;
  readonly setDailyGoalMinutes: Dispatch<SetStateAction<number | undefined>>;
  readonly setScheduledCheckpointEnabled: Dispatch<SetStateAction<boolean>>;
  readonly setScheduledCheckpointDocument: Dispatch<SetStateAction<ScheduledCheckpointPolicyDocument>>;
}

export function useWorkspaceData(deps: WorkspaceDataDeps) {
  const {
    projectRef, activeSceneIdRef, activeSceneTextRef, activeSceneRelativePathRef, sceneTextByNodeRef,
    saveTimerRef, flushPendingSaveRef, aiHandleRef, keymapRuntimeRef,
    nodes, exportFormat, externalConflictText, workspaceStore,
    emitAutomationEvent, sceneRelativePathForNode, toWorkspaceProject,
    restoreCardBundleFromRecords, defaultFormatPresetId,
    setProjects, setProject, setNodes, setSelectedNodeId, setSceneTextByNode,
    setCardBundle, setCardsDirty, setCardsPersisted, setUndoHistory, setRedoHistory,
    setSnapshots, setSnapshotStatusText, setEventLogEntries, setTrashEntries,
    setExportTargetPath, setBackupTargetPath, setSaveErrorText,
    setExternalConflictText, setUncleanDraftNotice, setDraftRecoveryCandidates,
    setBackendProbe, setKeymapBindings, setEditorPaperApplied, setEditorPaper,
    setDailyGoalWords, setDailyGoalMinutes, setScheduledCheckpointEnabled,
    setScheduledCheckpointDocument,
  } = deps;

  const persistCardBundle = useCallback(async (
    bundle: CardBundle,
    projectId: string,
    deletedAnnotationIds: readonly string[] = [],
    deletedRelationEventIds: readonly string[] = [],
  ) => {
    const entries: Array<{ cardType: string; card: Record<string, unknown> }> = [
      ...bundle.characterCards.map((card) => ({ cardType: 'character', card: card as unknown as Record<string, unknown> })),
      ...Object.values(bundle.sceneCards).map((card) => ({ cardType: 'scene', card: card as unknown as Record<string, unknown> })),
      ...bundle.blueprints.map((card) => ({ cardType: 'act_blueprint', card: card as unknown as Record<string, unknown> })),
      ...bundle.foreshadows.map((card) => ({ cardType: 'foreshadow', card: card as unknown as Record<string, unknown> })),
      ...bundle.itemCards.map((card) => ({ cardType: 'item', card: card as unknown as Record<string, unknown> })),
      ...bundle.locationCards.map((card) => ({ cardType: 'location', card: card as unknown as Record<string, unknown> })),
      ...bundle.factionCards.map((card) => ({ cardType: 'faction', card: card as unknown as Record<string, unknown> })),
      ...bundle.worldRules.map((card) => ({ cardType: 'world_rule', card: card as unknown as Record<string, unknown> })),
      ...bundle.termCards.map((card) => ({ cardType: 'term', card: card as unknown as Record<string, unknown> })),
      ...bundle.plotLines.map((card) => ({ cardType: 'plot_line', card: card as unknown as Record<string, unknown> })),
      ...bundle.annotations.map((card) => ({ cardType: 'annotation', card: card as unknown as Record<string, unknown> })),
      ...bundle.relationEvents.map((event) => ({ cardType: 'relation_event', card: event as unknown as Record<string, unknown> })),
      ...bundle.scrapbookEntries.map((entry) => ({ cardType: 'scrapbook', card: entry as unknown as Record<string, unknown> })),
      { cardType: 'state_events', card: { events: bundle.stateEvents } as unknown as Record<string, unknown> },
      { cardType: 'possession_events', card: { events: bundle.possessionEvents } as unknown as Record<string, unknown> },
      { cardType: 'review_suppressions', card: { suppressedKeys: bundle.suppressedReviewKeys } as unknown as Record<string, unknown> },
    ];
    for (const entry of entries) {
      await platformClient.saveWorldCard({ projectId, cardType: entry.cardType, cardJson: entry.card });
    }
    for (const annotationId of deletedAnnotationIds) {
      await platformClient.deleteCard({ projectId, cardType: 'annotation', cardId: annotationId });
    }
    for (const eventId of deletedRelationEventIds) {
      await platformClient.deleteCard({ projectId, cardType: 'relation_event', cardId: eventId });
    }
    setCardsDirty(false);
    setCardsPersisted(true);
    workspaceStore.setSaveStatus('saved');
  }, [setCardsDirty, setCardsPersisted, workspaceStore]);

  const loadUncleanDrafts = useCallback(() => {
    // 脏标记由主进程写在 app_data_directory()，项目目录不是标记目录；传 '.' 由主进程解析到真实数据目录。
    void platformClient.listUncleanDrafts({ dataDirectory: '.' })
      .then((drafts) => {
        if (drafts.length > 0) {
          setUncleanDraftNotice(`检测到 ${drafts.length} 条未正常关闭的场景草稿标记，请核对正文真源`);
        }
      })
      .catch(() => {});
  }, [setUncleanDraftNotice]);

  const checkExternalChanges = useCallback((beforeSave: boolean) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return Promise.resolve([]);
    const expectedHashes: Record<string, string> = {};
    for (const node of nodes) {
      if (node.levelKind !== 'scene' || node.sceneFileRelativePath === null) continue;
      const body = sceneTextByNodeRef.current?.[node.nodeId];
      if (body !== undefined) {
        expectedHashes[node.sceneFileRelativePath] = sha256HexUtf8(body);
      }
    }
    if (Object.keys(expectedHashes).length === 0) return Promise.resolve([]);
    return platformClient.checkExternalSceneChanges({
      projectDirectory: currentProject.projectDirectory,
      expectedHashes,
    }).then((events) => {
      const conflicts = events.filter((event) => event.status !== 'unchanged');
      if (conflicts.length > 0) {
        setExternalConflictText(
          `检测到 ${conflicts.length} 个场景被外部修改或缺失，${beforeSave ? '已阻断自动保存以避免静默覆写' : '请先核对磁盘文件'}：` +
          conflicts.map((event) => `${event.relativePath}(${event.status})`).join('、'),
        );
      } else {
        setExternalConflictText(null);
      }
      return conflicts;
    }).catch((error: unknown) => {
      setExternalConflictText(`外部变更检测失败：${String(error)}`);
      return [];
    });
  }, [nodes, projectRef, sceneTextByNodeRef, setExternalConflictText]);

  const openProject = useCallback(async (target: WorkspaceProject) => {
    const [listed, structure, cardRecords] = await Promise.all([
      platformClient.listProjects(),
      platformClient.loadProjectStructure({ projectId: target.projectId }),
      platformClient.loadProjectCards({ projectId: target.projectId }),
    ]);
    setProjects(listed.map((summary) => toWorkspaceProject(summary)));
    setProject(target);
    setSelectedNodeId(null);
    setCardsDirty(false);
    setCardsPersisted(cardRecords.cards.length > 0);
    void platformClient.listProjectSnapshots({ projectId: target.projectId })
      .then((listedSnapshots) => setSnapshots(listedSnapshots.map((entry) => ({
        ...entry,
        reason: Object.hasOwn(REASON_LABELS, entry.reason)
          ? (entry.reason as SnapshotReasonLabel)
          : 'manual',
      }))))
      .catch((error: unknown) => setSnapshotStatusText(`快照列表加载失败：${String(error)}`));
    void platformClient.listProjectEventLog({ projectId: target.projectId })
      .then((entries) => setEventLogEntries(entries))
      .catch(() => setEventLogEntries([]));
    setUndoHistory([]);
    setRedoHistory([]);
    setExportTargetPath(suggestedExportTargetPath(target.projectDirectory, exportFormat));
    const safeTitle = target.title.replace(/[\\/:*?"<>|]/g, '_');
    setBackupTargetPath(`${target.projectDirectory}/exports/${safeTitle}-backup.zip`);

    const restored = restoreCardBundleFromRecords(cardRecords.cards);
    setCardBundle(restored.bundle);
    if (restored.invalidCount > 0) {
      setSaveErrorText(`已跳过 ${restored.invalidCount} 条格式不合法的设定卡 JSON`);
    }

    const restoredNodes = structure
      .flatMap((entry) => {
        const parsed = StructureNodeSchema.safeParse({
          ...entry,
          status: CARD_STATUS_SET.has(entry.status as NodeStatus) ? (entry.status as NodeStatus) : 'draft',
        });
        return parsed.success ? [parsed.data] : [];
      })
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder);
    setNodes(restoredNodes);
    setSceneTextByNode({});

    let activeNodes = restoredNodes;
    if (activeNodes.length === 0) {
      const sceneId = uuidv7();
      const relativePath = `scenes/0001-${sceneId}.md`;
      const initialBody = [
        '内景 · 候船室 · 夜',
        '',
        '雨点敲在铁皮屋顶上。沈砚把一只旧木箱推到长椅下，抬头看向时刻表。',
        '',
        '阿澜',
        '（从门口走进来，收起伞）',
        '这班船今晚不会靠岸。',
        '',
        '沈砚',
        '我知道。我在等的是送信的人。',
      ].join('\n');
      const initialNode = StructureNodeSchema.parse({
        nodeId: sceneId,
        parentNodeId: null,
        levelKind: 'scene',
        displayTitle: '内景 · 候船室 · 夜',
        summary: '沈砚与阿澜第一次交锋，木箱里的信被提起。',
        status: 'draft',
        narrativeOrder: 0,
        sceneFileRelativePath: relativePath,
      });
      await platformClient.saveSceneText({
        projectDirectory: target.projectDirectory,
        projectId: target.projectId,
        sceneId,
        sceneRelativePath: relativePath,
        text: initialBody,
      });
      activeNodes = [initialNode];
      setNodes(activeNodes);
      setSceneTextByNode({ [sceneId]: initialBody });
    } else {
      const sceneNodes = activeNodes.filter((node) => node.levelKind === 'scene' && node.sceneFileRelativePath !== null);
      const loaded = await Promise.all(sceneNodes.map((node) =>
        platformClient.loadSceneText({
          projectDirectory: target.projectDirectory,
          sceneRelativePath: node.sceneFileRelativePath as string,
        }).then((text) => ({ nodeId: node.nodeId, text })),
      ));
      setSceneTextByNode(Object.fromEntries(loaded.map((entry) => [entry.nodeId, entry.text])));
    }

    const firstScene = activeNodes.find((node) => node.levelKind === 'scene') ?? activeNodes[0];
    if (firstScene !== undefined) {
      setSelectedNodeId(firstScene.nodeId);
      workspaceStore.selectScene(firstScene.nodeId);
    }
    workspaceStore.setSaveStatus('saved');
    void platformClient.listTrashEntries({ projectId: target.projectId }).then((entries) => setTrashEntries(entries)).catch(() => {});
    void checkExternalChanges(false);
    void loadUncleanDrafts();
  }, [checkExternalChanges, exportFormat, loadUncleanDrafts, restoreCardBundleFromRecords, setBackupTargetPath, setCardBundle, setCardsDirty, setCardsPersisted, setEventLogEntries, setExportTargetPath, setNodes, setProject, setProjects, setRedoHistory, setSaveErrorText, setSceneTextByNode, setSelectedNodeId, setSnapshotStatusText, setSnapshots, setTrashEntries, setUndoHistory, toWorkspaceProject, workspaceStore]);

  const sceneSaveSerializerRef = useRef<SceneSaveSerializer | null>(null);
  if (sceneSaveSerializerRef.current === null) {
    sceneSaveSerializerRef.current = new SceneSaveSerializer({
      debounceMs: AUTOSAVE_DEBOUNCE_MS,
      transport: {
        saveSceneText: (request) => platformClient.saveSceneText({
          projectDirectory: request.target.projectDirectory,
          projectId: request.target.projectId,
          sceneId: request.sceneId,
          sceneRelativePath: request.target.sceneRelativePath,
          text: request.text,
        }).then(() => {
          workspaceStore.setSaveStatus('saved');
          emitAutomationEvent('scene_saved');
        }).catch((error: unknown) => {
          workspaceStore.setSaveStatus('error');
          setSaveErrorText(`场景保存失败（本地正文仍在内存中）：${String(error)}`);
        }),
      },
    });
  }

  const saveSceneText = useCallback((sceneId: string, textToSave: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null || sceneId.length === 0) {
      workspaceStore.setSaveStatus('error');
      setSaveErrorText('作品尚未在磁盘创建，保存已推迟；请检查后端连接后重试');
      return;
    }
    const relativePath = activeSceneIdRef.current === sceneId
      ? activeSceneRelativePathRef.current
      : sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    setSaveErrorText(null);
    workspaceStore.setSaveStatus('saving');
    sceneSaveSerializerRef.current?.enqueue({
      sceneId,
      text: textToSave,
      target: {
        projectDirectory: currentProject.projectDirectory,
        projectId: currentProject.projectId,
        sceneRelativePath: relativePath,
      },
    }).catch(() => {});
  }, [activeSceneIdRef, activeSceneRelativePathRef, emitAutomationEvent, nodes, projectRef, sceneRelativePathForNode, setSaveErrorText, workspaceStore]);

  const flushPendingSaveRefCallback = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const sceneId = activeSceneIdRef.current;
      if (sceneId !== null) {
        saveSceneText(sceneId, activeSceneTextRef.current);
      }
    }
    void sceneSaveSerializerRef.current?.flushAll().catch(() => {});
  }, [activeSceneIdRef, activeSceneTextRef, saveSceneText, saveTimerRef]);
  flushPendingSaveRef.current = flushPendingSaveRefCallback;

  // 切换场景前先落盘旧场景的待写文本，避免新场景的防抖回调沿用旧场景 ID 或反之。
  const previousActiveSceneIdRef = useRef<string | null>(activeSceneIdRef.current);
  if (previousActiveSceneIdRef.current !== activeSceneIdRef.current) {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    sceneSaveSerializerRef.current?.setActiveScene(activeSceneIdRef.current);
    previousActiveSceneIdRef.current = activeSceneIdRef.current;
  }

  const handleSceneTextChange = useCallback((updatedText: string) => {
    const sceneId = activeSceneIdRef.current;
    if (sceneId === null) return;
    const previousText = activeSceneTextRef.current;
    if (previousText !== updatedText) {
      setUndoHistory((history) => [
        ...history.slice(-(MAX_UNDO_HISTORY - 1)),
        { sceneId, beforeText: previousText, afterText: updatedText },
      ]);
      setRedoHistory([]);
    }
    setSceneTextByNode((previous) => ({ ...previous, [sceneId]: updatedText }));
    setSaveErrorText(null);
    workspaceStore.setSaveStatus('unsaved');
    const currentProject = projectRef.current;
    if (currentProject === null) {
      workspaceStore.setSaveStatus('error');
      setSaveErrorText('作品尚未在磁盘创建，保存已推迟；请检查后端连接后重试');
      return;
    }
    const relativePath = activeSceneIdRef.current === sceneId
      ? activeSceneRelativePathRef.current
      : sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    setSaveErrorText(null);
    sceneSaveSerializerRef.current?.scheduleWrite({
      sceneId,
      text: updatedText,
      target: {
        projectDirectory: currentProject.projectDirectory,
        projectId: currentProject.projectId,
        sceneRelativePath: relativePath,
      },
    });
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, [activeSceneIdRef, activeSceneTextRef, nodes, projectRef, activeSceneRelativePathRef, sceneRelativePathForNode, setRedoHistory, setSaveErrorText, setSceneTextByNode, setUndoHistory, workspaceStore]);

  const handleSaveRequested = useCallback(() => {
    if (externalConflictText !== null) {
      setSaveErrorText(`外部变更冲突未解决，已阻断保存：${externalConflictText}`);
      return;
    }
    void checkExternalChanges(true).then((conflicts) => {
      if (conflicts.length > 0) return;
      flushPendingSaveRefCallback();
    });
  }, [checkExternalChanges, externalConflictText, flushPendingSaveRefCallback, setSaveErrorText]);

  useWorkspaceStartupEffect({
    workspaceStore, keymapRuntimeRef, setKeymapBindings,
    setEditorPaperApplied, setEditorPaper, setDailyGoalWords, setDailyGoalMinutes,
    setDraftRecoveryCandidates, setUncleanDraftNotice, setScheduledCheckpointEnabled,
    setScheduledCheckpointDocument, setSnapshotStatusText, setBackendProbe,
    setProjects, setSaveErrorText, toWorkspaceProject, openProject, defaultFormatPresetId,
  });

  useEffect(() => {
    const flushBeforeUnload = () => {
      flushPendingSaveRef.current();
    };
    window.addEventListener('beforeunload', flushBeforeUnload);
    window.addEventListener('pagehide', flushBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', flushBeforeUnload);
      window.removeEventListener('pagehide', flushBeforeUnload);
    };
  }, [flushPendingSaveRef]);

  useEffect(() => () => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }
    void aiHandleRef.current?.cancel();
  }, [aiHandleRef, saveTimerRef]);

  return {
    persistCardBundle,
    loadUncleanDrafts,
    checkExternalChanges,
    openProject,
    saveSceneText,
    flushPendingSaveRefCallback,
    handleSceneTextChange,
    handleSaveRequested,
  };
}

interface StartupEffectDeps {
  readonly workspaceStore: WorkspaceStore;
  readonly keymapRuntimeRef: RefObject<KeymapRuntime>;
  readonly setKeymapBindings: WorkspaceDataDeps['setKeymapBindings'];
  readonly setEditorPaperApplied: WorkspaceDataDeps['setEditorPaperApplied'];
  readonly setEditorPaper: WorkspaceDataDeps['setEditorPaper'];
  readonly setDailyGoalWords: WorkspaceDataDeps['setDailyGoalWords'];
  readonly setDailyGoalMinutes: WorkspaceDataDeps['setDailyGoalMinutes'];
  readonly setDraftRecoveryCandidates: WorkspaceDataDeps['setDraftRecoveryCandidates'];
  readonly setUncleanDraftNotice: WorkspaceDataDeps['setUncleanDraftNotice'];
  readonly setScheduledCheckpointEnabled: WorkspaceDataDeps['setScheduledCheckpointEnabled'];
  readonly setScheduledCheckpointDocument: WorkspaceDataDeps['setScheduledCheckpointDocument'];
  readonly setSnapshotStatusText: WorkspaceDataDeps['setSnapshotStatusText'];
  readonly setBackendProbe: WorkspaceDataDeps['setBackendProbe'];
  readonly setProjects: WorkspaceDataDeps['setProjects'];
  readonly setSaveErrorText: WorkspaceDataDeps['setSaveErrorText'];
  readonly toWorkspaceProject: WorkspaceDataDeps['toWorkspaceProject'];
  readonly openProject: (target: WorkspaceProject) => Promise<void>;
  readonly defaultFormatPresetId: string;
}

function useWorkspaceStartupEffect(deps: StartupEffectDeps) {
  const {
    workspaceStore, keymapRuntimeRef, setKeymapBindings, setEditorPaperApplied,
    setEditorPaper, setDailyGoalWords, setDailyGoalMinutes, setDraftRecoveryCandidates,
    setUncleanDraftNotice, setScheduledCheckpointEnabled, setScheduledCheckpointDocument,
    setSnapshotStatusText, setBackendProbe, setProjects, setSaveErrorText,
    toWorkspaceProject, openProject, defaultFormatPresetId,
  } = deps;
  const openProjectRef = useRef(openProject);
  openProjectRef.current = openProject;

useEffect(() => {
    workspaceStore.loadFromStorage();
    const restoredKeymap = loadPersistedKeymapBindings();
    keymapRuntimeRef.current = createKeymapRuntime(restoredKeymap);
    setKeymapBindings(restoredKeymap);
    setEditorPaperApplied(workspaceStore.editorPaper);
    setEditorPaper(workspaceStore.editorPaper);
    setDailyGoalWords(workspaceStore.dailyGoalWords);
    setDailyGoalMinutes(workspaceStore.dailyGoalMinutes ?? undefined);
    let isMounted = true;
    platformClient
      .listDraftRecoveryCandidates({ dataDirectory: '.' })
      .then((candidates) => {
        if (isMounted && candidates.length > 0) {
          setDraftRecoveryCandidates(candidates);
          setUncleanDraftNotice(`检测到 ${candidates.length} 条未正常关闭的场景草稿标记`);
        }
      })
      .catch(() => {});
    // 定时打点策略由主进程持有；启动时读取真实策略，避免面板只显示本地默认值。
    platformClient
      .getScheduledCheckpointPolicy({})
      .then((backendPolicy) => {
        if (!isMounted) return;
        setScheduledCheckpointEnabled(backendPolicy.enabled);
        setScheduledCheckpointDocument((previous) => ({
          ...previous,
          policy: {
            intervalMinutes: backendPolicy.intervalMinutes,
            onlyWhenSceneDirty: backendPolicy.onlyWhenSceneDirty,
            excludeLockedSnapshots: backendPolicy.excludeLockedSnapshots,
          },
        }));
        setSnapshotStatusText(`定时打点策略：${backendPolicy.enabled ? '已启用' : '已停用'} · 每 ${backendPolicy.intervalMinutes} 分钟`);
      })
      .catch((error: unknown) => {
        if (isMounted) setSnapshotStatusText(`定时打点策略读取失败：${String(error)}`);
      });
    platformClient
      .checkBackendConnection()
      .then((result) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          statusText: result.connected ? `后端已连接 v${result.backendVersion}` : '后端未连接',
        }));
      })
      .catch((error: unknown) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          statusText: '后端探测失败',
          errorText: `后端探测失败：${String(error)}`,
        }));
      });
    platformClient
      .fetchSqliteCompileOptions()
      .then((compileOptions) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          fts5Text: compileOptions.includes('ENABLE_FTS5') ? 'FTS5 可用' : 'FTS5 未启用',
        }));
      })
      .catch((error: unknown) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          fts5Text: 'FTS5 检测失败',
          errorText: `FTS5 检测失败：${String(error)}`,
        }));
      });
    platformClient
      .listProjects()
      .then((listed) => {
        if (!isMounted) return;
        const workspaceProjects = listed.map((summary) => toWorkspaceProject(summary));
        setProjects(workspaceProjects);
        const latestProject = workspaceProjects[0] ?? null;
        if (latestProject !== null) {
          void openProjectRef.current(latestProject).catch((error: unknown) => {
            if (isMounted) setSaveErrorText(`打开已有作品失败：${String(error)}`);
          });
          return;
        }
        return platformClient.createProject({
          title: '雨夜渡口（示例）',
          creationMode: 'screenplay',
          defaultFormatPresetId,
          parentDirectory: '',
        }).then((created) => {
          if (!isMounted) return;
          const createdProject = toWorkspaceProject(created);
          setProjects((previous) => [createdProject, ...previous]);
          return openProjectRef.current(createdProject);
        });
      })
      .catch((error: unknown) => {
        if (!isMounted) return;
        setSaveErrorText(`作品目录读取失败：${String(error)}`);
      });
    return () => {
      isMounted = false;
    };
  }, []);
}
