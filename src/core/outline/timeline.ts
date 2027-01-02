import { z } from "zod";
import { StoryTimeKeySchema } from "../storytime";
import type { ResolvedTick, StoryTimeKey, StoryTimeRelation } from "../storytime";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const TimelineEventKindSchema = z.enum([
  "scene",
  "state_change",
  "foreshadow_plant",
  "foreshadow_recovery",
  "plot_node",
]);
export type TimelineEventKind = z.infer<typeof TimelineEventKindSchema>;

export const TimelineEventSchema = z.object({
  eventId: StableIdSchema,
  title: NonEmptyTextSchema,
  kind: TimelineEventKindSchema,
  narrativeOrder: z.number().int().nonnegative(),
  storyTimeKey: StoryTimeKeySchema.nullable().prefault(null),
  nodeId: StableIdSchema.nullable().prefault(null),
  characterId: StableIdSchema.nullable().prefault(null),
  summary: z.string().prefault(""),
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export interface TimelineAxisContext {
  anchorTicksById: ReadonlyMap<string, ResolvedTick>;
}

export type TimelineOrderRelation = StoryTimeRelation | "undated";

export interface DualAxisEntry {
  event: TimelineEvent;
  narrativeRank: number;
  storyTimeRank: number | null;
  isFlashback: boolean | null;
  axisRelation: TimelineOrderRelation;
}

export interface DualAxisComparison {
  entries: DualAxisEntry[];
  narrativeOrderIds: string[];
  storyTimeOrderIds: string[];
  flashbackEventIds: string[];
}

function resolveEventTick(
  key: StoryTimeKey,
  context: TimelineAxisContext,
): ResolvedTick | null {
  if (key.anchor === null && key.narrativeOrderFallback === null) {
    return { startTick: key.startTick, endTick: key.endTick };
  }
  if (key.anchor === null) {
    return null;
  }
  const target = context.anchorTicksById.get(key.anchor.anchorEventId);
  if (!target) {
    return null;
  }
  return {
    startTick: target.startTick + key.anchor.signedOffset,
    endTick: target.endTick + key.anchor.signedOffset,
  };
}

function compareTicks(left: ResolvedTick, right: ResolvedTick): TimelineOrderRelation {
  if (left.endTick < right.startTick) {
    return "before";
  }
  if (left.startTick > right.endTick) {
    return "after";
  }
  return "overlap";
}

/**
 * 双轴对照保持叙事顺序为主序列，同时计算故事时间排名与倒叙标记；
 * 模糊区间相交时不伪造全序，未标注故事时间的事件只出现在叙事轴上。
 */
export function compareTimelineAxes(
  events: readonly TimelineEvent[],
  context: TimelineAxisContext,
): DualAxisComparison {
  const byNarrative = [...events].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.eventId.localeCompare(right.eventId)
      : left.narrativeOrder - right.narrativeOrder,
  );

  const tickByEventId = new Map<string, ResolvedTick | null>();
  for (const event of byNarrative) {
    tickByEventId.set(
      event.eventId,
      event.storyTimeKey === null ? null : resolveEventTick(event.storyTimeKey, context),
    );
  }

  const rankedTicks: ResolvedTick[] = [];
  for (const tick of tickByEventId.values()) {
    if (tick === null) {
      continue;
    }
    const alreadyRanked = rankedTicks.some(
      (ranked) => compareTicks(ranked, tick) === "overlap",
    );
    if (!alreadyRanked) {
      rankedTicks.push(tick);
    }
  }
  rankedTicks.sort((left, right) =>
    left.startTick === right.startTick ? left.endTick - right.endTick : left.startTick - right.startTick,
  );

  const rankByTick = new Map<string, number>();
  for (const [index, tick] of rankedTicks.entries()) {
    rankByTick.set(`${tick.startTick}\u0000${tick.endTick}`, index + 1);
  }

  const entries: DualAxisEntry[] = [];
  let previousTick: ResolvedTick | null = null;
  for (const [index, event] of byNarrative.entries()) {
    const tick = tickByEventId.get(event.eventId) ?? null;
    let relation: TimelineOrderRelation = "undated";
    if (tick !== null && previousTick !== null) {
      relation = compareTicks(tick, previousTick);
    }
    const isFlashback =
      relation === "before" ? true : relation === "after" || relation === "overlap" ? false : null;
    entries.push({
      event,
      narrativeRank: index + 1,
      storyTimeRank:
        tick === null ? null : (rankByTick.get(`${tick.startTick}\u0000${tick.endTick}`) ?? null),
      isFlashback,
      axisRelation: relation,
    });
    if (tick !== null) {
      previousTick = tick;
    }
  }

  const byStoryTime = entries
    .filter((entry) => entry.storyTimeRank !== null)
    .sort((left, right) =>
      left.storyTimeRank === right.storyTimeRank
        ? left.narrativeRank - right.narrativeRank
        : left.storyTimeRank! - right.storyTimeRank!,
    );

  return {
    entries,
    narrativeOrderIds: entries.map((entry) => entry.event.eventId),
    storyTimeOrderIds: byStoryTime.map((entry) => entry.event.eventId),
    flashbackEventIds: entries
      .filter((entry) => entry.isFlashback === true)
      .map((entry) => entry.event.eventId),
  };
}

export interface SharedTimelineSourceNode {
  readonly nodeId: string;
  readonly parentNodeId: string | null;
  readonly levelKind: 'act' | 'sequence' | 'scene' | 'branch';
  readonly displayTitle: string;
  readonly narrativeOrder: number;
  readonly storyTimeKey: StoryTimeKey | null;
}

export interface SharedTimelineSourceStateEvent {
  readonly eventId: string;
  readonly characterId: string;
  readonly sceneId: string | null;
  readonly eventKind: string;
  readonly storyTimeKey: StoryTimeKey | null;
  readonly occurredAt: string;
  readonly summary: string;
}

export interface SharedTimelineSourceInput {
  readonly nodes: readonly SharedTimelineSourceNode[];
  readonly stateEvents: readonly SharedTimelineSourceStateEvent[];
  readonly anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
}

export interface SharedTimelineSource {
  readonly events: TimelineEvent[];
  readonly storyTimeOrderIds: string[];
  readonly narrativeOrderIds: string[];
  readonly flashbackEventIds: string[];
  readonly entries: DualAxisEntry[];
}

/**
 * 结构节点与状态事件流共用一套故事时间键与排序键：
 * 先用叙事顺序建立稳定主键，再把可解析的故事时间映射到同一 rank 序列，
 * 未标故事时间的事件只留在叙事轴，避免用 occurredAt 伪造故事内时间。
 */
export function buildSharedTimelineSource(
  input: SharedTimelineSourceInput,
): SharedTimelineSource {
  const orderByNodeId = new Map<string, number>();
  for (const node of input.nodes) {
    orderByNodeId.set(node.nodeId, node.narrativeOrder);
  }
  const events: TimelineEvent[] = [];
  for (const node of input.nodes) {
    events.push(
      TimelineEventSchema.parse({
        eventId: node.nodeId,
        title: node.displayTitle,
        kind: 'scene',
        narrativeOrder: node.narrativeOrder,
        storyTimeKey: node.storyTimeKey,
        nodeId: node.nodeId,
        characterId: null,
      }),
    );
  }
  const sceneCount = input.nodes.filter((node) => node.levelKind === 'scene').length;
  for (const stateEvent of input.stateEvents) {
    const parentOrder = stateEvent.sceneId === null
      ? null
      : (orderByNodeId.get(stateEvent.sceneId) ?? null);
    events.push(
      TimelineEventSchema.parse({
        eventId: stateEvent.eventId,
        title: stateEvent.summary.trim() || stateEvent.eventKind,
        kind: 'state_change',
        narrativeOrder: parentOrder ?? sceneCount,
        storyTimeKey: stateEvent.storyTimeKey,
        nodeId: stateEvent.sceneId,
        characterId: stateEvent.characterId,
        summary: stateEvent.summary,
      }),
    );
  }
  const comparison = compareTimelineAxes(events, {
    anchorTicksById: input.anchorTicksById ?? new Map<string, ResolvedTick>(),
  });
  return {
    events,
    storyTimeOrderIds: comparison.storyTimeOrderIds,
    narrativeOrderIds: comparison.narrativeOrderIds,
    flashbackEventIds: comparison.flashbackEventIds,
    entries: comparison.entries,
  };
}
