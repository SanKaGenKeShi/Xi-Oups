import { z } from "zod";
import {
  compareStoryTimeKeys,
  detectAnchorCycles,
  resolveStoryTimeKey,
  type ResolvedTick,
  type StoryTimeAnchorNode,
  type StoryTimeKey,
  type StoryTimeRelation,
  StoryTimeKeySchema,
} from "./story-time-key";

export const DualAxisEventInputSchema = z.object({
  eventId: z.string().min(1),
  title: z.string(),
  narrativeOrder: z.number().int().nonnegative(),
  storyTimeKey: StoryTimeKeySchema.nullable().prefault(null),
});
export type DualAxisEventInput = z.infer<typeof DualAxisEventInputSchema>;

export const DualAxisEventEvaluationSchema = z.object({
  eventId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  storyTick: z.number().int().nullable(),
  resolvedTick: z.object({
    startTick: z.number().int(),
    endTick: z.number().int(),
  }).nullable(),
  narrativeRank: z.number().int().nullable(),
  storyRank: z.number().int().nullable(),
  orderMismatch: z.boolean(),
  anchorCycleEventIds: z.array(z.string()),
  unresolvedAnchorId: z.string().nullable(),
});
export type DualAxisEventEvaluation = z.infer<typeof DualAxisEventEvaluationSchema>;

export const DualAxisTimelineEvaluationSchema = z.object({
  events: z.array(DualAxisEventEvaluationSchema),
  anchorTicksById: z.record(z.string(), z.object({
    startTick: z.number().int(),
    endTick: z.number().int(),
  })),
  cyclicEventIds: z.array(z.string()),
  orderMismatchCount: z.number().int().nonnegative(),
  comparableCount: z.number().int().nonnegative(),
});
export type DualAxisTimelineEvaluation = z.infer<typeof DualAxisTimelineEvaluationSchema>;

export interface DualAxisTimelineSourceInput {
  readonly events: readonly DualAxisEventInput[];
  readonly storyTimeKeysById?: ReadonlyMap<string, StoryTimeKey>;
  readonly anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
  readonly anchorNodes?: readonly StoryTimeAnchorNode[];
}

const EMPTY_ANCHOR_TICKS: ReadonlyMap<string, ResolvedTick> = new Map();

function collectAnchorNodes(input: DualAxisTimelineSourceInput): StoryTimeAnchorNode[] {
  if (input.anchorNodes !== undefined) {
    return [...input.anchorNodes];
  }
  const nodes = new Map<string, StoryTimeAnchorNode>();
  for (const [eventId, key] of input.storyTimeKeysById ?? []) {
    nodes.set(eventId, { eventId, anchor: key.anchor });
  }
  for (const event of input.events) {
    if (event.storyTimeKey !== null) {
      nodes.set(event.eventId, { eventId: event.eventId, anchor: event.storyTimeKey.anchor });
    }
  }
  return [...nodes.values()];
}

function collectAbsoluteAnchorTicks(
  input: DualAxisTimelineSourceInput,
): Map<string, ResolvedTick> {
  const anchorTicksById = new Map<string, ResolvedTick>(input.anchorTicksById ?? EMPTY_ANCHOR_TICKS);
  for (const [eventId, key] of input.storyTimeKeysById ?? []) {
    if (key.anchor === null && key.narrativeOrderFallback === null && !anchorTicksById.has(eventId)) {
      anchorTicksById.set(eventId, { startTick: key.startTick, endTick: key.endTick });
    }
  }
  for (const event of input.events) {
    const key = event.storyTimeKey;
    if (
      key !== null &&
      key.anchor === null &&
      key.narrativeOrderFallback === null &&
      !anchorTicksById.has(event.eventId)
    ) {
      anchorTicksById.set(event.eventId, { startTick: key.startTick, endTick: key.endTick });
    }
  }
  return anchorTicksById;
}

function sortEventsByNarrativeOrder(events: readonly DualAxisEventInput[]): DualAxisEventInput[] {
  return [...events].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.eventId.localeCompare(right.eventId)
      : left.narrativeOrder - right.narrativeOrder,
  );
}

/** 双轴求值始终从同一锚点刻度表与环集合出发，不把叙事顺序回退伪装成绝对故事时间。 */
export function evaluateDualAxisTimeline(
  input: DualAxisTimelineSourceInput,
): DualAxisTimelineEvaluation {
  const anchorTicksById = collectAbsoluteAnchorTicks(input);
  const cycles = detectAnchorCycles(collectAnchorNodes(input));
  const cyclicEventIds = new Set<string>();
  for (const cycle of cycles) {
    for (const eventId of cycle.eventIds) {
      cyclicEventIds.add(eventId);
    }
  }
  const orderedEvents = sortEventsByNarrativeOrder(input.events);
  const narrativeRankByEventId = new Map<string, number>();
  for (const [index, event] of orderedEvents.entries()) {
    narrativeRankByEventId.set(event.eventId, index);
  }

  const evaluatedEvents: DualAxisEventEvaluation[] = orderedEvents.map((event) => {
    const key = event.storyTimeKey;
    const resolvedTick = key === null ? null : resolveStoryTimeKey(key, anchorTicksById);
    const anchorCycleEventIds = key?.anchor !== null && key?.anchor !== undefined && cyclicEventIds.has(key.anchor.anchorEventId)
      ? [...cyclicEventIds].sort()
      : [];
    return {
      eventId: event.eventId,
      narrativeOrder: event.narrativeOrder,
      storyTick: resolvedTick?.startTick ?? null,
      resolvedTick,
      narrativeRank: narrativeRankByEventId.get(event.eventId) ?? null,
      storyRank: null,
      orderMismatch: false,
      anchorCycleEventIds,
      unresolvedAnchorId: key?.anchor !== null && key?.anchor !== undefined && resolvedTick === null
        ? key.anchor.anchorEventId
        : null,
    };
  });

  const storySorted = evaluatedEvents
    .filter((event) => event.resolvedTick !== null)
    .sort((left, right) =>
      left.resolvedTick!.startTick === right.resolvedTick!.startTick
        ? left.eventId.localeCompare(right.eventId)
        : left.resolvedTick!.startTick - right.resolvedTick!.startTick,
    );
  for (const [index, event] of storySorted.entries()) {
    event.storyRank = index;
  }
  let orderMismatchCount = 0;
  for (const event of evaluatedEvents) {
    if (event.storyRank !== null && event.narrativeRank !== null && event.storyRank !== event.narrativeRank) {
      event.orderMismatch = true;
      orderMismatchCount += 1;
    }
  }

  return {
    events: evaluatedEvents,
    anchorTicksById: Object.fromEntries(anchorTicksById),
    cyclicEventIds: [...cyclicEventIds].sort(),
    orderMismatchCount,
    comparableCount: storySorted.length,
  };
}

export function compareDualAxisEvents(
  left: DualAxisEventInput,
  right: DualAxisEventInput,
  anchorTicksById: ReadonlyMap<string, ResolvedTick> = EMPTY_ANCHOR_TICKS,
): StoryTimeRelation {
  if (left.storyTimeKey === null || right.storyTimeKey === null) {
    return "unknown";
  }
  return compareStoryTimeKeys(left.storyTimeKey, right.storyTimeKey, anchorTicksById);
}
