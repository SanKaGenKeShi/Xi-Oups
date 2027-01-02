import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { DecorationSet } from '@codemirror/view';
import { createSearchRangeDecorations } from '../features/editor-infra';
import { formatReplaceUndoStatus, resolveSearchNarrativeRange } from '../features/editor/editor-ui';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { StructureNode } from '../core/workspace/project-model';
import { platformClient } from '../platform';
import type { SearchScope } from '../platform/commands';
import { MAX_SEARCH_HITS, type SearchState, type UndoEntry, type WorkspaceProject } from './shared';

interface SearchReplaceDeps {
  readonly project: WorkspaceProject | null;
  readonly nodes: readonly StructureNode[];
  readonly searchState: SearchState;
  readonly searchScopes: readonly SearchScope[];
  readonly activeSceneIdRef: MutableRefObject<string | null>;
  readonly activeSceneTextRef: MutableRefObject<string>;
  readonly setSearchState: Dispatch<SetStateAction<SearchState>>;
  readonly setActiveSearchDecorations: Dispatch<SetStateAction<DecorationSet | undefined>>;
  readonly setUndoHistory: Dispatch<SetStateAction<readonly UndoEntry[]>>;
  readonly setRedoHistory: Dispatch<SetStateAction<readonly UndoEntry[]>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setSaveErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setSnapshotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly flushPendingSaveRefCallback: () => void;
  readonly workspaceStore: WorkspaceStore;
  readonly sceneRelativePathForNode: (node: StructureNode | null, nodeId: string) => string;
}

export function useSearchReplace(deps: SearchReplaceDeps) {
  const {
    project, nodes, searchState, searchScopes, activeSceneIdRef, activeSceneTextRef,
    setSearchState, setActiveSearchDecorations, setUndoHistory, setRedoHistory,
    setSceneTextByNode, setSaveErrorText, setSnapshotStatusText,
    flushPendingSaveRefCallback, workspaceStore, sceneRelativePathForNode,
  } = deps;

  const handleRunSearch = useCallback(() => {
    if (project === null || searchState.query.trim().length === 0) {
      setSearchState((previous) => ({ ...previous, statusText: '请输入检索词后再搜索' }));
      return;
    }
    const range = resolveSearchNarrativeRange(searchState.fromNarrativeOrder, searchState.toNarrativeOrder);
    if (range !== undefined
      && range.fromNarrativeOrder !== undefined
      && range.toNarrativeOrder !== undefined
      && range.fromNarrativeOrder > range.toNarrativeOrder) {
      setSearchState((previous) => ({ ...previous, statusText: '起始叙事顺序不得大于结束叙事顺序' }));
      return;
    }
    setSearchState((previous) => ({ ...previous, statusText: '检索中…' }));
    void platformClient.searchManuscript({
      projectId: project.projectId,
      query: searchState.query,
      useRegex: searchState.useRegex,
      matchWholeWord: searchState.matchWholeWord,
      scopes: [...searchScopes],
      range,
      limit: MAX_SEARCH_HITS,
      replacementPreview: searchState.replacementText.length > 0 ? searchState.replacementText : undefined,
    }).then((result) => {
      setSearchState((previous) => ({
        ...previous,
        hits: result.hits,
        selectedHitIds: result.hits.map((hit) => hit.hitId),
        totalCount: result.totalCount,
        statusText: `命中 ${result.totalCount} 处（显示前 ${result.hits.length} 处）`,
      }));
      const currentSceneId = activeSceneIdRef.current;
      if (currentSceneId !== null) {
        const visibleRanges = result.hits
          .filter((hit) => hit.sceneId === currentSceneId)
          .map((hit) => ({ from: hit.startUtf16Offset, to: hit.endUtf16Offset }));
        setActiveSearchDecorations(
          createSearchRangeDecorations(visibleRanges, activeSceneTextRef.current, 'xiopus-search-hit'),
        );
      }
    }).catch((error: unknown) => {
      setSearchState((previous) => ({ ...previous, statusText: `检索失败：${String(error)}` }));
    });
  }, [activeSceneIdRef, activeSceneTextRef, project, searchScopes, searchState]);

  const handleReplaceHits = useCallback(() => {
    if (project === null) {
      setSearchState((previous) => ({ ...previous, statusText: '作品尚未创建，无法替换' }));
      return;
    }
    if (searchState.selectedHitIds.length === 0) {
      setSearchState((previous) => ({ ...previous, statusText: '请先选择要替换的命中项' }));
      return;
    }
    flushPendingSaveRefCallback();
    void platformClient.replaceManuscript({
      projectId: project.projectId,
      hitIds: [...searchState.selectedHitIds],
      replacementText: searchState.replacementText,
    }).then((result) => {
      setUndoHistory([]);
      setRedoHistory([]);
      setActiveSearchDecorations(undefined);
      const affectedSet = new Set(result.affectedSceneIds);
      void Promise.all(result.affectedSceneIds.map((sceneId) => {
        const node = nodes.find((candidate) => candidate.nodeId === sceneId) ?? null;
        return platformClient.loadSceneText({
          projectDirectory: project.projectDirectory,
          sceneRelativePath: sceneRelativePathForNode(node, sceneId),
        }).then((refreshedText) => ({ sceneId, refreshedText }));
      })).then((refreshed) => {
        setSceneTextByNode((previous) => {
          const updated = { ...previous };
          for (const item of refreshed) {
            updated[item.sceneId] = item.refreshedText;
          }
          return updated;
        });
      }).catch((error: unknown) => {
        setSaveErrorText(`替换后重读正文失败：${String(error)}`);
      });
      setSearchState((previous) => ({
        ...previous,
        hits: previous.hits.filter((hit) => !affectedSet.has(hit.sceneId)),
        selectedHitIds: [],
        undoSnapshotId: result.undoSnapshotId,
        statusText: formatReplaceUndoStatus(result.undoSnapshotId, result.replacedCount),
      }));
      setSnapshotStatusText(`批量替换已留撤销快照 ${result.undoSnapshotId}`);
      workspaceStore.setSaveStatus('saved');
    }).catch((error: unknown) => {
      setSearchState((previous) => ({ ...previous, statusText: `替换失败：${String(error)}` }));
    });
  }, [flushPendingSaveRefCallback, nodes, project, sceneRelativePathForNode, searchState, workspaceStore]);

  return {
    handleRunSearch,
    handleReplaceHits,
  };
}
