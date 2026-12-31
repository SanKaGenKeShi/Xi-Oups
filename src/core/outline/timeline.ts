import { z } from "zod";
import { StoryTimeKeySchema } from "../storytime/story-time-key";
import type { ResolvedTick, StoryTimeKey, StoryTimeRelation } from "../storytime/story-time-key";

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
