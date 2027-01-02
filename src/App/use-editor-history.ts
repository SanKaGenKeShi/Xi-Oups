import { useCallback, useEffect } from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { platformClient } from '../platform';
import type { KeymapRuntime } from '../features/interaction/keymap-runtime';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import { MAX_UNDO_HISTORY } from './shared';
import type { UndoEntry, WorkspaceProject } from './shared';
import type { DraftRecoveryCandidatePayload } from '../features/app-shell/draft-recovery-types';

export interface AutosaveGuardContext {
  readonly project: WorkspaceProject | null;
  readonly sceneRelativePath: string;
  readonly expectedContentHash: string;
}

export interface AutosaveGuardResult {
  readonly allowed: boolean;
  readonly reasonText: string | null;
}

/** 自动保存前核对磁盘真源哈希，外部改动存在时拒绝覆写并交由人工裁决。 */
export async function checkAutosaveConflict(
  context: AutosaveGuardContext,
): Promise<AutosaveGuardResult> {
  const { project, sceneRelativePath, expectedContentHash } = context;
  if (project === null || sceneRelativePath.length === 0 || expectedContentHash.length === 0) {
    return { allowed: true, reasonText: null };
  }
  const events = await platformClient.checkExternalSceneChanges({
    projectDirectory: project.projectDirectory,
    expectedHashes: { [sceneRelativePath]: expectedContentHash },
  });
  const conflict = events.find((event) => event.status !== 'unchanged');
  if (conflict === undefined) {
    return { allowed: true, reasonText: null };
  }
  return {
    allowed: false,
    reasonText: `外部变更冲突（${conflict.relativePath}：${conflict.status}），已阻断自动保存以避免静默覆写，请核对磁盘真源`,
  };
}

/** 采纳磁盘正文或人工清除后，清掉对应的崩溃草稿脏标记并刷新候选列表。 */
export async function clearDraftRecoveryMarker(
  candidate: DraftRecoveryCandidatePayload,
  setDraftRecoveryCandidates: Dispatch<SetStateAction<readonly DraftRecoveryCandidatePayload[]>>,
  setSlotStatusText: Dispatch<SetStateAction<string | null>>,
): Promise<boolean> {
  const cleared = await platformClient.clearDirtyMarker({
    sceneRelativePath: candidate.sceneRelativePath,
  });
  if (cleared) {
    setDraftRecoveryCandidates((previous) =>
      previous.filter((entry) => entry.sceneRelativePath !== candidate.sceneRelativePath),
    );
  }
  setSlotStatusText(
    cleared
      ? `已清除草稿脏标记：${candidate.sceneRelativePath}`
      : `草稿脏标记未清除：${candidate.sceneRelativePath}`,
  );
  return cleared;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT';
}

export interface EditorHistoryDeps {
  readonly undoHistory: readonly UndoEntry[];
  readonly redoHistory: readonly UndoEntry[];
  readonly setUndoHistory: Dispatch<SetStateAction<readonly UndoEntry[]>>;
  readonly setRedoHistory: Dispatch<SetStateAction<readonly UndoEntry[]>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setIsFocusMode: Dispatch<SetStateAction<boolean>>;
  readonly setQuickCaptureOpen: Dispatch<SetStateAction<boolean>>;
  readonly saveSceneText: (sceneId: string, textToSave: string) => void;
  readonly saveTimerRef: RefObject<ReturnType<typeof setTimeout> | null>;
  readonly workspaceStore: WorkspaceStore;
  readonly keymapRuntimeRef: RefObject<KeymapRuntime>;
  readonly handleSaveRequested: () => void;
  readonly autosaveGuardContext?: AutosaveGuardContext;
  readonly setExternalConflictText?: Dispatch<SetStateAction<string | null>>;
}

export function useEditorHistory(deps: EditorHistoryDeps) {
  const {
    undoHistory, redoHistory, setUndoHistory, setRedoHistory,
    setSceneTextByNode, setSlotStatusText, setIsFocusMode, setQuickCaptureOpen,
    saveSceneText, saveTimerRef, workspaceStore, keymapRuntimeRef, handleSaveRequested,
    autosaveGuardContext, setExternalConflictText,
  } = deps;

  const saveWithConflictGuard = useCallback((sceneId: string, textToSave: string) => {
    if (autosaveGuardContext === undefined) {
      saveSceneText(sceneId, textToSave);
      return;
    }
    void checkAutosaveConflict(autosaveGuardContext).then((guard) => {
      if (!guard.allowed) {
        setExternalConflictText?.(guard.reasonText);
        setSlotStatusText(guard.reasonText);
        workspaceStore.setSaveStatus('error');
        return;
      }
      setExternalConflictText?.(null);
      saveSceneText(sceneId, textToSave);
    }).catch((error: unknown) => {
      setExternalConflictText?.(`外部变更检测失败：${String(error)}`);
      workspaceStore.setSaveStatus('error');
    });
  }, [autosaveGuardContext, saveSceneText, setExternalConflictText, setSlotStatusText, workspaceStore]);

  const handleUndo = useCallback(() => {
    const lastEntry = undoHistory[undoHistory.length - 1];
    if (lastEntry === undefined) {
      setSlotStatusText('没有可撤销的正文改动');
      return;
    }
    setUndoHistory((history) => history.slice(0, -1));
    setRedoHistory((history) => [...history, lastEntry]);
    setSceneTextByNode((previous) => ({ ...previous, [lastEntry.sceneId]: lastEntry.beforeText }));
    workspaceStore.setSaveStatus('unsaved');
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    saveWithConflictGuard(lastEntry.sceneId, lastEntry.beforeText);
    setSlotStatusText(`已撤销上一步正文改动并写回场景 ${lastEntry.sceneId}`);
  }, [redoHistory, saveTimerRef, saveWithConflictGuard, setRedoHistory, setSceneTextByNode, setSlotStatusText, setUndoHistory, undoHistory, workspaceStore]);

  const handleRedo = useCallback(() => {
    const lastEntry = redoHistory[redoHistory.length - 1];
    if (lastEntry === undefined) {
      setSlotStatusText('没有可重做的正文改动');
      return;
    }
    setRedoHistory((history) => history.slice(0, -1));
    setUndoHistory((history) => [...history.slice(-(MAX_UNDO_HISTORY - 1)), lastEntry]);
    setSceneTextByNode((previous) => ({ ...previous, [lastEntry.sceneId]: lastEntry.afterText }));
    workspaceStore.setSaveStatus('unsaved');
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    saveWithConflictGuard(lastEntry.sceneId, lastEntry.afterText);
    setSlotStatusText(`已重做正文改动并写回场景 ${lastEntry.sceneId}`);
  }, [redoHistory, saveTimerRef, saveWithConflictGuard, setRedoHistory, setSceneTextByNode, setSlotStatusText, setUndoHistory, workspaceStore]);

  useEffect(() => {
    const handleGlobalKeydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || isTypingTarget(event.target)) return;
      const result = keymapRuntimeRef.current.handleKeydown({
        code: event.code,
        key: event.key,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        isComposing: event.isComposing,
        keyCode: event.keyCode,
      });
      if (result.kind !== 'matched') return;
      for (const match of result.matches) {
        switch (match.commandId) {
          case 'save-scene':
            event.preventDefault();
            handleSaveRequested();
            break;
          case 'focus-mode':
            event.preventDefault();
            setIsFocusMode((previous) => !previous);
            break;
          case 'open-search':
            event.preventDefault();
            workspaceStore.setActiveView('stats');
            break;
          case 'toggle-outline':
            event.preventDefault();
            workspaceStore.setActiveView('outline');
            break;
          case 'toggle-sidebar':
            event.preventDefault();
            workspaceStore.setPanelCollapsed('left', !workspaceStore.panelCollapsed.left);
            break;
          case 'quick-capture-material':
            event.preventDefault();
            workspaceStore.setActiveView('world');
            setQuickCaptureOpen(true);
            break;
          default:
            break;
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeydown);
    return () => window.removeEventListener('keydown', handleGlobalKeydown);
  }, [handleSaveRequested, keymapRuntimeRef, setQuickCaptureOpen, setIsFocusMode, workspaceStore.panelCollapsed.left, workspaceStore.setPanelCollapsed, workspaceStore.setActiveView]);

  return { handleUndo, handleRedo, saveWithConflictGuard };
}
