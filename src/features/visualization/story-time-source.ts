import type { StateEvent, StateEventStream, StateEventType } from '../../core/character/state-event-stream';
import type { SceneCard } from '../../core/outline/scene-card';
import type { StoryTimeKey, StoryTimePrecision } from '../../core/storytime/story-time-key';
import type { ResolvedTick } from '../../core/storytime/story-time-key';
import type { StoryTimeReference, StructureNode } from '../../core/workspace/project-model';
import { createDerivationCache } from './derivation-cache';
import {
  adaptDualAxisTimeline,
  buildPaginationEntries,
  type DualAxisTimelineData,
  type TimelineEventInput,
  type VisualPaginationEntry,
} from './graph-data-adapter';
import {
  detectStoryTimeAnchorCycles,
  evaluateStoryTimeKey,
  evaluateStoryTimeReference,
  type StoryTimeEvaluationInput,
} from './story-time-evaluation';

const STATE_EVENT_TYPE_LABELS: Record<StateEventType, string> = {
  injury: "伤情",
  death: "生死",
  location: "位置",
  possession: "持有物",
  identity: "身份",
  faction: "阵营",
  relation: "关系",
  intel: "情报",
};

export interface StoryTimeSourceInput {
  structureNodes: readonly StructureNode[];
  sceneCards?: readonly SceneCard[];
  stateEvents?: StateEventStream;
  /** 故事时间引用（UUIDv7）指向的时间键；与结构树 storyTimeKey 字段共用同一套解析规则。 */
  storyTimeKeysById?: ReadonlyMap<string, StoryTimeKey>;
  /** 锚点事件 ID 到绝对刻度的映射；缺省时从绝对刻度事件推导。 */
  anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
  actLabels?: ReadonlyMap<string, string>;
  sequenceLabels?: ReadonlyMap<string, string>;
}

export interface StoryTimeSourceOptions {
  actId?: string | null;
  sequenceId?: string | null;
  maxEvents?: number;
}

export interface StoryTimeTimelineEvent extends TimelineEventInput {
  storyTimeResolved: ResolvedTick | null;
  sourceKind: "structure_node" | "state_event";
  sourceIds: string[];
}

export interface StoryTimeConflict {
  kind:
    | "scene_card_story_time_conflict"
    | "state_event_story_time_conflict"
    | "anchor_cycle_conflict";
  nodeId: string;
  narrativeOrder: number;
  relatedIds: string[];
  reason: string;
}

export interface StoryTimeTimelineSource {
  events: StoryTimeTimelineEvent[];
  paginationEntries: VisualPaginationEntry[];
  timelineData: DualAxisTimelineData;
  anchorTicksById: ReadonlyMap<string, ResolvedTick>;
  unresolvedReferences: string[];
  conflicts: StoryTimeConflict[];
  anchorCycles: ReturnType<typeof detectStoryTimeAnchorCycles>["cycles"];
  storyTimeEvaluationInput: StoryTimeEvaluationInput;
}

function isAbsoluteStoryTimeKey(key: StoryTimeKey): boolean {
  return key.anchor === null && key.narrativeOrderFallback === null;
}

function sameResolvedTick(left: ResolvedTick | null, right: ResolvedTick | null): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return left.startTick === right.startTick && left.endTick === right.endTick;
}

function absoluteStoryTimeKey(resolved: ResolvedTick, precision: StoryTimePrecision): StoryTimeKey {
  return {
    precision,
    startTick: resolved.startTick,
    endTick: resolved.endTick,
    anchor: null,
    narrativeOrderFallback: null,
  };
}

/**
 * 故事时间引用与状态事件流的锚点共用同一份刻度表；
 * 只有绝对刻度事件能作为锚点目标，避免锚点链循环或借叙事顺序伪造绝对时间。
 */
export function collectStoryTimeAnchorTicks(
  stateEvents: readonly StateEvent[] = [],
  storyTimeKeysById: ReadonlyMap<string, StoryTimeKey> = new Map(),
): ReadonlyMap<string, ResolvedTick> {
  const anchorTicksById = new Map<string, ResolvedTick>();
  for (const [eventId, key] of storyTimeKeysById) {
    if (isAbsoluteStoryTimeKey(key)) {
      anchorTicksById.set(eventId, { startTick: key.startTick, endTick: key.endTick });
    }
  }
  for (const event of stateEvents) {
    if (event.storyTimeKey && isAbsoluteStoryTimeKey(event.storyTimeKey)) {
      anchorTicksById.set(event.id, {
        startTick: event.storyTimeKey.startTick,
        endTick: event.storyTimeKey.endTick,
      });
    }
  }
  return anchorTicksById;
}

export function resolveStoryTimeReference(
  reference: StoryTimeReference | null | undefined,
  storyTimeKeysById: ReadonlyMap<string, StoryTimeKey>,
  anchorTicksById: ReadonlyMap<string, ResolvedTick>,
): { resolved: ResolvedTick | null; precision: StoryTimePrecision } {
  const evaluation = evaluateStoryTimeReference(reference, {
    storyTimeKeysById,
    anchorTicksById,
  });
  return {
    resolved: evaluation.resolved,
    precision: evaluation.precision ?? "day",
  };
}

/** 状态事件流与双轴时间线调用同一求值入口，保证锚点环、模糊区间与叙事顺序回退语义一致。 */
export function resolveStateEventStoryTime(
  event: StateEvent,
  anchorTicksById: ReadonlyMap<string, ResolvedTick>,
): ResolvedTick | null {
  if (!event.storyTimeKey) {
    return null;
  }
  return evaluateStoryTimeKey(event.storyTimeKey, { anchorTicksById }).resolved;
}

function resolveStructureAncestry(
  node: StructureNode,
  nodeById: ReadonlyMap<string, StructureNode>,
): { actId: string | null; sequenceId: string | null } {
  if (node.levelKind === "act") {
    return { actId: node.nodeId, sequenceId: null };
  }
  if (node.levelKind === "sequence") {
    let current: StructureNode | undefined = node;
    const visited = new Set<string>();
    while (current && !visited.has(current.nodeId)) {
      visited.add(current.nodeId);
      if (current.levelKind === "act") {
        return { actId: current.nodeId, sequenceId: node.nodeId };
      }
      current = current.parentNodeId === null ? undefined : nodeById.get(current.parentNodeId);
    }
    return { actId: null, sequenceId: node.nodeId };
  }

  let actId: string | null = null;
  let sequenceId: string | null = null;
  let current: StructureNode | undefined = node.parentNodeId === null ? undefined : nodeById.get(node.parentNodeId);
  const visited = new Set<string>([node.nodeId]);
  while (current && !visited.has(current.nodeId)) {
    visited.add(current.nodeId);
    if (current.levelKind === "act" && actId === null) {
      actId = current.nodeId;
    } else if (current.levelKind === "sequence" && sequenceId === null) {
      sequenceId = current.nodeId;
    }
    current = current.parentNodeId === null ? undefined : nodeById.get(current.parentNodeId);
  }
  return { actId, sequenceId };
}

function collectLevelLabels(
  nodes: readonly StructureNode[],
  levelKind: "act" | "sequence",
  extraLabels: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const labels = new Map(extraLabels);
  for (const node of nodes) {
    if (node.levelKind === levelKind && !labels.has(node.nodeId)) {
      labels.set(node.nodeId, node.displayTitle);
    }
  }
  return labels;
}

function stateEventTitle(event: StateEvent): string {
  return `${STATE_EVENT_TYPE_LABELS[event.type]} · 叙事序 ${event.narrativeOrder}`;
}

/** 结构节点、场景卡与状态事件流共用时间源；冲突只报告，不替用户裁决唯一故事时间。 */
export const buildStoryTimeTimeline = createDerivationCache(
  (
    input: StoryTimeSourceInput,
    options: StoryTimeSourceOptions = {},
  ): StoryTimeTimelineSource => {
  const {
    structureNodes,
    sceneCards = [],
    stateEvents = [],
    storyTimeKeysById = new Map(),
    actLabels: extraActLabels,
    sequenceLabels: extraSequenceLabels,
  } = input;
  const evaluationInput: StoryTimeEvaluationInput = {
    structureNodes,
    sceneCards,
    stateEvents,
    storyTimeKeysById,
    anchorTicksById: input.anchorTicksById,
  };
  const anchorTicksById = input.anchorTicksById
    ?? collectStoryTimeAnchorTicks(stateEvents, storyTimeKeysById);
  evaluationInput.anchorTicksById = anchorTicksById;
  const anchorCycleReport = detectStoryTimeAnchorCycles({
    ...evaluationInput,
    anchorTicksById,
  });
  const nodeById = new Map(structureNodes.map((node) => [node.nodeId, node]));
  const sceneCardByNodeId = new Map(sceneCards.map((card) => [card.nodeId, card]));
  const stateEventsByOrder = new Map<number, StateEvent[]>();
  for (const event of stateEvents) {
    const orderedEvents = stateEventsByOrder.get(event.narrativeOrder) ?? [];
    orderedEvents.push(event);
    stateEventsByOrder.set(event.narrativeOrder, orderedEvents);
  }
  const nodeByOrder = new Map<number, StructureNode>();
  for (const node of structureNodes) {
    if (node.levelKind === "scene") {
      nodeByOrder.set(node.narrativeOrder, node);
    }
  }

  const unresolvedReferences: string[] = [];
  const conflicts: StoryTimeConflict[] = [];
  const events: StoryTimeTimelineEvent[] = [];

  const orderedNodes = [...structureNodes].sort(
    (left, right) =>
      left.narrativeOrder - right.narrativeOrder || left.nodeId.localeCompare(right.nodeId),
  );

  for (const node of orderedNodes) {
    if (node.levelKind !== "scene") {
      continue;
    }
    const ancestry = resolveStructureAncestry(node, nodeById);
    const sceneCard = sceneCardByNodeId.get(node.nodeId);
    const primaryReference = node.storyTimeKey ?? sceneCard?.storyTime ?? null;
    const primaryResolution = evaluateStoryTimeReference(primaryReference, evaluationInput);
    if (typeof primaryReference === "string" && primaryResolution.resolved === null) {
      unresolvedReferences.push(primaryReference);
    }
    const sourceIds = [node.nodeId];

    if (sceneCard?.storyTime !== undefined && sceneCard.storyTime !== null) {
      const cardResolution = evaluateStoryTimeReference(sceneCard.storyTime, evaluationInput);
      sourceIds.push(sceneCard.cardId);
      if (typeof sceneCard.storyTime === "string" && cardResolution.resolved === null) {
        unresolvedReferences.push(sceneCard.storyTime);
      }
      if (
        primaryReference !== null &&
        !sameResolvedTick(primaryResolution.resolved, cardResolution.resolved)
      ) {
        conflicts.push({
          kind: "scene_card_story_time_conflict",
          nodeId: node.nodeId,
          narrativeOrder: node.narrativeOrder,
          relatedIds: [sceneCard.cardId],
          reason: "结构单元与场景卡的故事时间解析结果不一致",
        });
      }
    }

    const orderStateEvents = stateEventsByOrder.get(node.narrativeOrder) ?? [];
    const stateEventResolutions = orderStateEvents.map((event) => ({
      eventId: event.id,
      resolved: evaluateStoryTimeKey(event.storyTimeKey, evaluationInput).resolved,
    }));
    for (const entry of stateEventResolutions) {
      sourceIds.push(entry.eventId);
      if (
        primaryResolution.resolved !== null &&
        !sameResolvedTick(primaryResolution.resolved, entry.resolved)
      ) {
        conflicts.push({
          kind: "state_event_story_time_conflict",
          nodeId: node.nodeId,
          narrativeOrder: node.narrativeOrder,
          relatedIds: [entry.eventId],
          reason: "结构单元与同叙事顺序的状态事件故事时间解析结果不一致",
        });
      }
    }

    let finalResolved = primaryResolution.resolved;
    if (finalResolved === null && primaryReference === null && stateEventResolutions.length > 0) {
      const firstResolved = stateEventResolutions[0].resolved;
      if (firstResolved !== null && stateEventResolutions.every((entry) => sameResolvedTick(entry.resolved, firstResolved))) {
        finalResolved = firstResolved;
      }
    }

    events.push({
      eventId: node.nodeId,
      title: node.displayTitle,
      narrativeOrder: node.narrativeOrder,
      storyTimeKey: finalResolved === null
        ? null
        : absoluteStoryTimeKey(finalResolved, primaryResolution.precision ?? "day"),
      storyTimeResolved: finalResolved,
      actId: ancestry.actId,
      sequenceId: ancestry.sequenceId,
      category: node.levelKind,
      viewpointCharacterId: sceneCard?.viewpointCharacterId ?? null,
      wordCount: node.wordCount,
      sceneCount: 1,
      tension: sceneCard?.tension,
      dialogueWordCount: undefined,
      sourceKind: "structure_node",
      sourceIds,
    });
  }

  const coveredOrders = new Set<number>();
  for (const event of events) {
    coveredOrders.add(event.narrativeOrder);
  }
  const unmatchedStateEvents = stateEvents.filter(
    (event) =>
      event.storyTimeKey !== undefined &&
      event.storyTimeKey !== null &&
      !coveredOrders.has(event.narrativeOrder),
  );
  const emittedSourceIds = new Set<string>();
  for (const event of events) {
    for (const sourceId of event.sourceIds) {
      emittedSourceIds.add(sourceId);
    }
  }
  for (const event of unmatchedStateEvents) {
    if (emittedSourceIds.has(event.id)) {
      continue;
    }
    const resolved = evaluateStoryTimeKey(event.storyTimeKey, evaluationInput).resolved;
    const anchoringNode = nodeByOrder.get(event.narrativeOrder);
    const ancestry = anchoringNode ? resolveStructureAncestry(anchoringNode, nodeById) : null;
    events.push({
      eventId: event.id,
      title: stateEventTitle(event),
      narrativeOrder: event.narrativeOrder,
      storyTimeKey: resolved === null
        ? null
        : absoluteStoryTimeKey(resolved, event.storyTimeKey?.precision ?? "day"),
      storyTimeResolved: resolved,
      actId: ancestry?.actId ?? null,
      sequenceId: ancestry?.sequenceId ?? null,
      category: "状态事件",
      viewpointCharacterId: event.targetCharacterId,
      sourceKind: "state_event",
      sourceIds: [event.id],
    });
  }

  const actLabels = collectLevelLabels(structureNodes, "act", extraActLabels);
  const sequenceLabels = collectLevelLabels(structureNodes, "sequence", extraSequenceLabels);
  const paginationEntries = buildPaginationEntries(events, actLabels, sequenceLabels);
  const timelineData = adaptDualAxisTimeline(events, options);

  return {
    events,
    paginationEntries,
    timelineData,
    anchorTicksById,
    unresolvedReferences,
    conflicts,
    anchorCycles: anchorCycleReport.cycles,
    storyTimeEvaluationInput: evaluationInput,
  };
  },
);
