import type { RelationStance } from '../../core/character/state-event-stream';
import type { StoryTimeKey } from '../../core/storytime/story-time-key';
import { compareStoryTimeKeys, resolveStoryTimeKey } from '../../core/storytime/story-time-key';
import { createDerivationCache } from './derivation-cache';

export const MAX_GRAPH_NODES = 1000;
export const MAX_TIMELINE_ITEMS = 1000;

export type RelationDisplayMode = 'public' | 'true';

export interface CharacterGraphNodeInput {
  characterId: string;
  canonicalName: string;
  importance?: string;
  actId?: string | null;
  sequenceId?: string | null;
  isolated?: boolean;
}

export interface CharacterRelationInput {
  relationId: string;
  sourceCharacterId: string;
  targetCharacterId: string;
  publicAttitude?: string;
  trueAttitude?: string;
  stance?: RelationStance;
  trustLevel: number;
  powerDifference?: number;
  startActId?: string | null;
  startSequenceId?: string | null;
}

export interface GraphNode {
  id: string;
  label: string;
  importance: string;
  isolated: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  trustLevel: number;
  strokeWidth: number;
  color: string;
  displayMode: RelationDisplayMode;
  markedAsCyclic: boolean;
}

export interface RelationshipGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  page: VisualPage;
  truncatedNodes: number;
  truncatedEdges: number;
  cyclicRelationIds: string[];
}

export interface VisualPage {
  pageId: string;
  pageLabel: string;
  actId: string | null;
  sequenceId: string | null;
}

export interface VisualPaginationEntry {
  actId: string | null;
  actLabel: string;
  sequenceId: string | null;
  sequenceLabel: string;
}

export interface VisualPageRange {
  pageId: string;
  pageLabel: string;
  actId: string | null;
  sequenceId: string | null;
}

export interface TimelineEventInput {
  eventId: string;
  title: string;
  narrativeOrder: number;
  storyTimeKey?: StoryTimeKey | null;
  actId?: string | null;
  sequenceId?: string | null;
  category?: string;
  viewpointCharacterId?: string | null;
  wordCount?: number;
  sceneCount?: number;
  tension?: number;
  dialogueWordCount?: number;
}

export interface DualAxisEvent {
  eventId: string;
  title: string;
  narrativeOrder: number;
  storyTick: number | null;
  storyTimeRange: string;
  narrativeMillis: number;
  storyMillis: number | null;
  actId: string | null;
  sequenceId: string | null;
  category: string;
  orderMismatch: boolean;
}

export interface DualAxisTimelineData {
  events: DualAxisEvent[];
  page: VisualPage;
  truncatedEvents: number;
  orderMismatchCount: number;
}

export interface PaginationOptions {
  actId?: string | null;
  sequenceId?: string | null;
  paginationEntries?: readonly VisualPaginationEntry[];
}

export interface GraphAdapterOptions extends PaginationOptions {
  displayMode?: RelationDisplayMode;
  maxNodes?: number;
}

export interface TimelineAdapterOptions extends PaginationOptions {
  maxEvents?: number;
}

const STANCE_BOUNDARIES: ReadonlyArray<{ threshold: number; stance: RelationStance }> = [
  { threshold: 4, stance: 'devoted' },
  { threshold: 2, stance: 'allied' },
  { threshold: 1, stance: 'friendly' },
  { threshold: -1, stance: 'neutral' },
  { threshold: -3, stance: 'wary' },
  { threshold: -6, stance: 'hostile' },
];

const STANCE_COLORS: Record<RelationStance, string> = {
  devoted: '#2563eb',
  allied: '#0891b2',
  friendly: '#16a34a',
  neutral: '#94a3b8',
  wary: '#d97706',
  hostile: '#dc2626',
};

const MILLIS_PER_ORDER = 24 * 60 * 60 * 1000;
const NARRATIVE_EPOCH_MILLIS = Date.UTC(2000, 0, 1);

export function stanceFromTrustLevel(trustLevel: number): RelationStance {
  for (const boundary of STANCE_BOUNDARIES) {
    if (trustLevel >= boundary.threshold) {
      return boundary.stance;
    }
  }
  return 'hostile';
}

export function edgeStyleForTrust(trustLevel: number): { color: string; strokeWidth: number } {
  const clampedTrust = Math.max(-5, Math.min(5, Math.trunc(trustLevel)));
  return {
    color: STANCE_COLORS[stanceFromTrustLevel(clampedTrust)],
    strokeWidth: 1 + Math.abs(clampedTrust) * 0.8,
  };
}

export const buildPaginationEntries = createDerivationCache(
  (
    events: readonly TimelineEventInput[],
    actLabels: ReadonlyMap<string, string> = new Map(),
    sequenceLabels: ReadonlyMap<string, string> = new Map(),
  ): VisualPaginationEntry[] => {
    const actOrder: string[] = [];
    const sequencesByAct = new Map<string, Set<string>>();
    const standaloneSequences = new Set<string>();

    for (const event of events) {
      const actId = event.actId ?? null;
      const sequenceId = event.sequenceId ?? null;
      if (actId === null) {
        if (sequenceId !== null) {
          standaloneSequences.add(sequenceId);
        }
        continue;
      }
      if (!sequencesByAct.has(actId)) {
        sequencesByAct.set(actId, new Set());
        actOrder.push(actId);
      }
      if (sequenceId !== null) {
        sequencesByAct.get(actId)?.add(sequenceId);
      }
    }

    const entries: VisualPaginationEntry[] = [];
    for (const actId of actOrder) {
      entries.push({
        actId,
        actLabel: actLabels.get(actId) ?? `卷/幕 ${actId.slice(0, 8)}`,
        sequenceId: null,
        sequenceLabel: '全卷/幕',
      });
      const sequenceIds = [...(sequencesByAct.get(actId) ?? [])].sort();
      for (const sequenceId of sequenceIds) {
        entries.push({
          actId,
          actLabel: actLabels.get(actId) ?? `卷/幕 ${actId.slice(0, 8)}`,
          sequenceId,
          sequenceLabel: sequenceLabels.get(sequenceId) ?? `章/集/场次 ${sequenceId.slice(0, 8)}`,
        });
      }
    }
    for (const sequenceId of [...standaloneSequences].sort()) {
      entries.push({
        actId: null,
        actLabel: '未分卷/幕',
        sequenceId,
        sequenceLabel: sequenceLabels.get(sequenceId) ?? `章/集/场次 ${sequenceId.slice(0, 8)}`,
      });
    }
    return entries;
  },
);

function matchesPage(
  scope: { actId?: string | null; sequenceId?: string | null },
  options: PaginationOptions,
): boolean {
  if (options.actId !== undefined && (scope.actId ?? null) !== (options.actId ?? null)) {
    return false;
  }
  if (options.sequenceId !== undefined && (scope.sequenceId ?? null) !== (options.sequenceId ?? null)) {
    return false;
  }
  return true;
}

function resolvePage(
  options: PaginationOptions,
  labelPrefix: string,
): VisualPage {
  const entries = options.paginationEntries ?? [];
  const matchingEntry = entries.find(
    (entry) =>
      (options.actId === undefined || (entry.actId ?? null) === (options.actId ?? null)) &&
      (options.sequenceId === undefined || (entry.sequenceId ?? null) === (options.sequenceId ?? null)),
  );
  if (matchingEntry) {
    return {
      pageId: `${matchingEntry.actId ?? 'none'}:${matchingEntry.sequenceId ?? 'all'}`,
      pageLabel: matchingEntry.sequenceId
        ? `${matchingEntry.actLabel} / ${matchingEntry.sequenceLabel}`
        : matchingEntry.actId
          ? matchingEntry.actLabel
          : matchingEntry.sequenceLabel,
      actId: matchingEntry.actId,
      sequenceId: matchingEntry.sequenceId,
    };
  }
  const actId = options.actId ?? null;
  const sequenceId = options.sequenceId ?? null;
  return {
    pageId: `${actId ?? 'none'}:${sequenceId ?? 'all'}`,
    pageLabel: actId
      ? `${labelPrefix} ${actId.slice(0, 8)}${sequenceId ? ` / ${sequenceId.slice(0, 8)}` : ''}`
      : sequenceId
        ? `${labelPrefix} ${sequenceId.slice(0, 8)}`
        : '全部分页',
    actId,
    sequenceId,
  };
}

/**
 * 有向关系成环不代表剧情错误（互相信任、互相敌对都常见），
 * 因此只标记参与环的关系边而不剔除，避免 2 字中文人名互指也被吞掉。
 */
export const detectCyclicRelations = createDerivationCache(
  (relations: readonly CharacterRelationInput[]): string[] => {
    const adjacency = new Map<string, Array<{ targetId: string; relationId: string }>>();
    for (const relation of relations) {
      const outgoing = adjacency.get(relation.sourceCharacterId) ?? [];
      outgoing.push({ targetId: relation.targetCharacterId, relationId: relation.relationId });
      adjacency.set(relation.sourceCharacterId, outgoing);
    }

    const relationIdsInCycles = new Set<string>();
    const visitedStates = new Map<string, 0 | 1 | 2>();

    function visit(characterId: string, pathRelationIds: string[], pathPositions: Map<string, number>): void {
      visitedStates.set(characterId, 1);
      for (const edge of adjacency.get(characterId) ?? []) {
        const existingPosition = pathPositions.get(edge.targetId);
        if (existingPosition !== undefined) {
          for (const relationId of pathRelationIds.slice(existingPosition)) {
            relationIdsInCycles.add(relationId);
          }
          relationIdsInCycles.add(edge.relationId);
          continue;
        }
        if (visitedStates.get(edge.targetId) === 1) {
          continue;
        }
        pathPositions.set(edge.targetId, pathRelationIds.length + 1);
        visit(edge.targetId, [...pathRelationIds, edge.relationId], pathPositions);
      }
      visitedStates.set(characterId, 2);
    }

    for (const characterId of adjacency.keys()) {
      if (visitedStates.get(characterId) !== undefined) {
        continue;
      }
      const pathPositions = new Map<string, number>([[characterId, 0]]);
      visit(characterId, [], pathPositions);
    }
    return [...relationIdsInCycles];
  },
);

function relationLabel(relation: CharacterRelationInput, displayMode: RelationDisplayMode): string {
  const attitude = displayMode === 'public'
    ? (relation.publicAttitude ?? '')
    : (relation.trueAttitude || relation.publicAttitude || '');
  const trustText = `信任 ${relation.trustLevel > 0 ? '+' : ''}${relation.trustLevel}`;
  return attitude.trim() !== '' ? `${attitude.trim()} · ${trustText}` : trustText;
}

export const adaptRelationshipGraph = createDerivationCache(
  (
    characters: readonly CharacterGraphNodeInput[],
    relations: readonly CharacterRelationInput[],
    options: GraphAdapterOptions = {},
  ): RelationshipGraphData => {
    const displayMode = options.displayMode ?? 'true';
    const maxNodes = Math.max(1, Math.floor(options.maxNodes ?? MAX_GRAPH_NODES));
    const page = resolvePage(options, '卷/幕');
    const pagedCharacters = characters.filter((character) => matchesPage(character, options));
    const truncatedNodes = Math.max(0, pagedCharacters.length - maxNodes);
    const visibleCharacters = pagedCharacters.slice(0, maxNodes);
    const visibleCharacterIds = new Set(visibleCharacters.map((character) => character.characterId));

    const pagedRelations = relations.filter(
      (relation) =>
        visibleCharacterIds.has(relation.sourceCharacterId) &&
        visibleCharacterIds.has(relation.targetCharacterId) &&
        (options.actId === undefined ||
          (relation.startActId ?? null) === options.actId) &&
        (options.sequenceId === undefined ||
          (relation.startSequenceId ?? null) === options.sequenceId),
    );
    const cyclicRelationIds = detectCyclicRelations(pagedRelations);
    const cyclicSet = new Set(cyclicRelationIds);
    const edgeByPair = new Map<string, GraphEdge>();
    let truncatedEdges = 0;

    for (const relation of pagedRelations) {
      const pairKey = `${relation.sourceCharacterId}\u0000${relation.targetCharacterId}`;
      if (edgeByPair.has(pairKey)) {
        truncatedEdges += 1;
        continue;
      }
      const style = edgeStyleForTrust(relation.trustLevel);
      edgeByPair.set(pairKey, {
        id: relation.relationId,
        source: relation.sourceCharacterId,
        target: relation.targetCharacterId,
        label: relationLabel(relation, displayMode),
        trustLevel: relation.trustLevel,
        strokeWidth: style.strokeWidth,
        color: style.color,
        displayMode,
        markedAsCyclic: cyclicSet.has(relation.relationId),
      });
    }

    const connectedCharacterIds = new Set<string>();
    for (const edge of edgeByPair.values()) {
      connectedCharacterIds.add(edge.source);
      connectedCharacterIds.add(edge.target);
    }

    return {
      nodes: visibleCharacters.map((character) => ({
        id: character.characterId,
        label: character.canonicalName,
        importance: character.importance ?? 'supporting',
        isolated: character.isolated ?? !connectedCharacterIds.has(character.characterId),
      })),
      edges: [...edgeByPair.values()],
      page,
      truncatedNodes,
      truncatedEdges,
      cyclicRelationIds,
    };
  },
);

function formatStoryTimeRange(storyTimeKey: StoryTimeKey): string {
  const start = `刻度 ${storyTimeKey.startTick}`;
  if (storyTimeKey.startTick === storyTimeKey.endTick) {
    return start;
  }
  return `${start}–${storyTimeKey.endTick}`;
}

function storyTimeSortValue(
  event: TimelineEventInput,
  anchorTicksById: ReadonlyMap<string, { startTick: number; endTick: number }>,
): number | null {
  if (!event.storyTimeKey) {
    return null;
  }
  return resolveStoryTimeKey(event.storyTimeKey, anchorTicksById)?.startTick ?? null;
}

/**
 * 故事时间与叙事顺序各自使用独立轴：故事时间取排序键刻度，叙事顺序按场景序映射，
 * 两者冲突时保留双轴坐标供用户核对，不擅自重排任一轴。
 */
export const adaptDualAxisTimeline = createDerivationCache(
  (
    events: readonly TimelineEventInput[],
    options: TimelineAdapterOptions = {},
  ): DualAxisTimelineData => {
    const maxEvents = Math.max(1, Math.floor(options.maxEvents ?? MAX_TIMELINE_ITEMS));
    const page = resolvePage(options, '卷/幕');
    const pagedEvents = events.filter((event) => matchesPage(event, options));
    const truncatedEvents = Math.max(0, pagedEvents.length - maxEvents);
    const visibleEvents = [...pagedEvents]
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder || left.eventId.localeCompare(right.eventId))
      .slice(0, maxEvents);

    const anchorTicksById = new Map<string, { startTick: number; endTick: number }>();
    for (const event of visibleEvents) {
      if (event.storyTimeKey && event.storyTimeKey.anchor === null && event.storyTimeKey.narrativeOrderFallback === null) {
        anchorTicksById.set(event.eventId, {
          startTick: event.storyTimeKey.startTick,
          endTick: event.storyTimeKey.endTick,
        });
      }
    }

    const dualAxisEvents: DualAxisEvent[] = visibleEvents.map((event) => {
      const storyTick = storyTimeSortValue(event, anchorTicksById);
      return {
        eventId: event.eventId,
        title: event.title,
        narrativeOrder: event.narrativeOrder,
        storyTick,
        storyTimeRange: event.storyTimeKey ? formatStoryTimeRange(event.storyTimeKey) : '未设故事时间',
        narrativeMillis: NARRATIVE_EPOCH_MILLIS + event.narrativeOrder * MILLIS_PER_ORDER,
        storyMillis: storyTick === null ? null : NARRATIVE_EPOCH_MILLIS + storyTick * MILLIS_PER_ORDER,
        actId: event.actId ?? null,
        sequenceId: event.sequenceId ?? null,
        category: event.category ?? '事件',
        orderMismatch: false,
      };
    });

    const datedEvents = dualAxisEvents.filter(
      (event): event is DualAxisEvent & { storyTick: number } => event.storyTick !== null,
    );
    const narrativeSorted = [...datedEvents].sort(
      (left, right) => left.narrativeOrder - right.narrativeOrder || left.eventId.localeCompare(right.eventId),
    );
    const storySorted = [...datedEvents].sort(
      (left, right) => left.storyTick - right.storyTick || left.eventId.localeCompare(right.eventId),
    );
    const storyRankByEventId = new Map<string, number>();
    for (const [index, event] of storySorted.entries()) {
      storyRankByEventId.set(event.eventId, index);
    }
    let orderMismatchCount = 0;
    for (const [index, event] of narrativeSorted.entries()) {
      const storyRank = storyRankByEventId.get(event.eventId);
      if (storyRank !== undefined && storyRank !== index) {
        event.orderMismatch = true;
        orderMismatchCount += 1;
      }
    }

    return {
      events: dualAxisEvents,
      page,
      truncatedEvents,
      orderMismatchCount,
    };
  },
);

export function compareTimelineEventsByStoryTime(
  left: TimelineEventInput,
  right: TimelineEventInput,
  anchorTicksById: ReadonlyMap<string, { startTick: number; endTick: number }> = new Map(),
): 'before' | 'after' | 'overlap' | 'unknown' {
  if (!left.storyTimeKey || !right.storyTimeKey) {
    return 'unknown';
  }
  return compareStoryTimeKeys(left.storyTimeKey, right.storyTimeKey, anchorTicksById);
}

export const pageRangesFromEntries = createDerivationCache(
  (entries: readonly VisualPaginationEntry[]): VisualPageRange[] =>
    entries.map((entry) => ({
      pageId: `${entry.actId ?? 'none'}:${entry.sequenceId ?? 'all'}`,
      pageLabel: entry.sequenceId
        ? `${entry.actLabel} / ${entry.sequenceLabel}`
        : entry.actId
          ? entry.actLabel
          : entry.sequenceLabel,
      actId: entry.actId,
      sequenceId: entry.sequenceId,
    })),
);
