import { useCallback, useEffect } from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { KeymapRuntime } from '../features/interaction/keymap-runtime';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import { MAX_UNDO_HISTORY } from './shared';
import type { UndoEntry } from './shared';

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
}

export function useEditorHistory(deps: EditorHistoryDeps) {
  const {
    undoHistory, redoHistory, setUndoHistory, setRedoHistory,
    setSceneTextByNode, setSlotStatusText, setIsFocusMode, setQuickCaptureOpen,
    saveSceneText, saveTimerRef, workspaceStore, keymapRuntimeRef, handleSaveRequested,
  } = deps;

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
    saveSceneText(lastEntry.sceneId, lastEntry.beforeText);
    setSlotStatusText(`已撤销上一步正文改动并写回场景 ${lastEntry.sceneId}`);
  }, [redoHistory, saveSceneText, saveTimerRef, setRedoHistory, setSceneTextByNode, setSlotStatusText, setUndoHistory, undoHistory, workspaceStore]);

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
    saveSceneText(lastEntry.sceneId, lastEntry.afterText);
    setSlotStatusText(`已重做正文改动并写回场景 ${lastEntry.sceneId}`);
  }, [redoHistory, saveSceneText, saveTimerRef, setRedoHistory, setSceneTextByNode, setSlotStatusText, setUndoHistory, workspaceStore]);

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

  return { handleUndo, handleRedo };
}
