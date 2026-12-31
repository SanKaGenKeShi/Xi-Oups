import { detectOverdueForeshadows, listUnresolvedForeshadows, type ForeshadowEntry } from '../../core/outline/foreshadow-tracker';
import type { SceneCard } from '../../core/outline/scene-card';
import type { StoryTimePrecision } from '../../core/storytime/story-time-key';
import type { StructureNode } from '../../core/workspace/project-model';

export const FORESHADOW_TYPE_LABELS: Readonly<Record<ForeshadowEntry['type'], string>> = {
  key: '关键伏笔',
  misdirection: '误导',
  red_herring: '红鲱鱼',
  chekhov_gun: '契诃夫之枪',
  callback: '回响',
};

export const FORESHADOW_STATUS_LABELS: Readonly<Record<ForeshadowEntry['status'], string>> = {
  planted: '已埋设',
  recovered: '已回收',
  abandoned: '已废弃',
};

export type ForeshadowSortMode = 'planted' | 'recovery';

export interface ForeshadowBoardItem {
  readonly entry: ForeshadowEntry;
  readonly isOverdue: boolean;
  readonly overdueByNarrativePositions: number;
  readonly elapsedNarrativePositions: number;
}

export function buildForeshadowBoardItems(
  entries: readonly ForeshadowEntry[],
  currentNarrativeOrder: number,
  maxNarrativePositions: number,
  sortMode: ForeshadowSortMode,
  statusFilter: ForeshadowEntry['status'] | 'all',
): ForeshadowBoardItem[] {
  const unresolved = listUnresolvedForeshadows(entries, currentNarrativeOrder);
  const elapsedByForeshadowId = new Map(
    unresolved.map((item) => [item.entry.foreshadowId, item.elapsedNarrativePositions]),
  );
  const overdueByForeshadowId = new Map(
    detectOverdueForeshadows(entries, currentNarrativeOrder, maxNarrativePositions).map(
      (item) => [item.entry.foreshadowId, item.overdueByNarrativePositions],
    ),
  );

  return entries
    .filter((entry) => statusFilter === 'all' || entry.status === statusFilter)
    .map((entry) => ({
      entry,
      isOverdue: overdueByForeshadowId.has(entry.foreshadowId),
      overdueByNarrativePositions: overdueByForeshadowId.get(entry.foreshadowId) ?? 0,
      elapsedNarrativePositions: elapsedByForeshadowId.get(entry.foreshadowId) ?? 0,
    }))
    .sort((left, right) => {
      const leftAnchor =
        sortMode === 'planted'
          ? left.entry.plantedAt.narrativeOrder
          : (left.entry.actualRecoveryAt?.narrativeOrder ??
            left.entry.expectedRecoveryAt?.narrativeOrder ??
            Number.MAX_SAFE_INTEGER);
      const rightAnchor =
        sortMode === 'planted'
          ? right.entry.plantedAt.narrativeOrder
          : (right.entry.actualRecoveryAt?.narrativeOrder ??
            right.entry.expectedRecoveryAt?.narrativeOrder ??
            Number.MAX_SAFE_INTEGER);
      return leftAnchor - rightAnchor || left.entry.foreshadowId.localeCompare(right.entry.foreshadowId);
    });
}

export function formatStoryTimeLabel(storyTime: SceneCard['storyTime']): string {
  if (storyTime === null) {
    return '未设定';
  }
  if (typeof storyTime === 'string') {
    return storyTime;
  }
  const precisionLabels: Readonly<Record<StoryTimePrecision, string>> = {
    year: '年',
    season: '季',
    month: '月',
    day: '日',
  };
  return `刻度 ${storyTime.startTick}–${storyTime.endTick}（${precisionLabels[storyTime.precision]}）`;
}

export function findNodeTitleById(
  nodes: readonly StructureNode[],
  nodeId: string | null,
): string {
  if (nodeId === null) {
    return '未指定';
  }
  return nodes.find((node) => node.nodeId === nodeId)?.displayTitle ?? nodeId;
}
