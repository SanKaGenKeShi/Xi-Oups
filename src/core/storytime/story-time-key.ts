import { z } from "zod";

export const StoryTickSchema = z.number().int();
export type StoryTick = z.infer<typeof StoryTickSchema>;

export const NarrativeOrderSchema = z.number().int().nonnegative();
export type NarrativeOrder = z.infer<typeof NarrativeOrderSchema>;

export const StoryTimePrecisionSchema = z.enum(["year", "season", "month", "day"]);
export type StoryTimePrecision = z.infer<typeof StoryTimePrecisionSchema>;

export const StoryTimeAnchorSchema = z.object({
  anchorEventId: z.uuidv7(),
  signedOffset: StoryTickSchema,
});
export type StoryTimeAnchor = z.infer<typeof StoryTimeAnchorSchema>;

export const StoryTimeKeySchema = z
  .object({
    precision: StoryTimePrecisionSchema,
    startTick: StoryTickSchema,
    endTick: StoryTickSchema,
    anchor: StoryTimeAnchorSchema.nullable().prefault(null),
    narrativeOrderFallback: NarrativeOrderSchema.nullable().prefault(null),
  })
  .refine((key) => key.startTick <= key.endTick, {
    message: "startTick 不能大于 endTick",
    path: ["endTick"],
  })
  .refine((key) => !(key.anchor !== null && key.narrativeOrderFallback !== null), {
    message: "相对锚点与叙事顺序回退不能同时存在",
    path: ["anchor"],
  });
export type StoryTimeKey = z.infer<typeof StoryTimeKeySchema>;

export type StoryTimeRelation = "before" | "after" | "overlap" | "unknown";

export interface StoryTimeAnchorNode {
  eventId: string;
  anchor: StoryTimeAnchor | null;
}

export interface ResolvedTick {
  startTick: StoryTick;
  endTick: StoryTick;
}

function hasAbsoluteTicks(key: StoryTimeKey): boolean {
  return key.anchor === null && key.narrativeOrderFallback === null;
}

export function resolveStoryTimeKey(
  key: StoryTimeKey,
  anchorTicksById: ReadonlyMap<string, ResolvedTick>,
): ResolvedTick | null {
  if (hasAbsoluteTicks(key)) {
    return { startTick: key.startTick, endTick: key.endTick };
  }
  if (!key.anchor) {
    return null;
  }
  const target = anchorTicksById.get(key.anchor.anchorEventId);
  if (!target) {
    return null;
  }
  return {
    startTick: target.startTick + key.anchor.signedOffset,
    endTick: target.endTick + key.anchor.signedOffset,
  };
}

function compareResolvedTicks(left: ResolvedTick, right: ResolvedTick): StoryTimeRelation {
  if (left.endTick < right.startTick) {
    return "before";
  }
  if (left.startTick > right.endTick) {
    return "after";
  }
  return "overlap";
}

export function compareNarrativeOrderFallback(
  left: StoryTimeKey,
  right: StoryTimeKey,
): StoryTimeRelation {
  const leftOrder = left.narrativeOrderFallback;
  const rightOrder = right.narrativeOrderFallback;
  if (leftOrder === null || rightOrder === null) {
    return "unknown";
  }
  if (leftOrder < rightOrder) return "before";
  if (leftOrder > rightOrder) return "after";
  return "overlap";
}

export function compareStoryTimeKeys(
  left: StoryTimeKey,
  right: StoryTimeKey,
  anchorTicksById: ReadonlyMap<string, ResolvedTick> = new Map(),
): StoryTimeRelation {
  const leftTick = resolveStoryTimeKey(left, anchorTicksById);
  const rightTick = resolveStoryTimeKey(right, anchorTicksById);
  if (leftTick && rightTick) {
    return compareResolvedTicks(leftTick, rightTick);
  }
  return compareNarrativeOrderFallback(left, right);
}

export interface AnchorCycle {
  eventIds: string[];
}

export function detectAnchorCycles(nodes: readonly StoryTimeAnchorNode[]): AnchorCycle[] {
  const byEventId = new Map<string, StoryTimeAnchorNode>();
  for (const node of nodes) {
    byEventId.set(node.eventId, node);
  }

  const cycles: AnchorCycle[] = [];
  const seenCycleKeys = new Set<string>();
  const stateByEventId = new Map<string, "visiting" | "visited">();

  for (const node of nodes) {
    const path: string[] = [];
    const pathIndexByEventId = new Map<string, number>();
    let currentEventId: string | null = node.eventId;

    while (currentEventId !== null && stateByEventId.get(currentEventId) !== "visited") {
      const existingIndex = pathIndexByEventId.get(currentEventId);
      if (existingIndex !== undefined) {
        const cycleEventIds = path.slice(existingIndex);
        const rotationStart = cycleEventIds.indexOf(
          cycleEventIds.reduce((smallest, candidate) =>
            candidate < smallest ? candidate : smallest,
          ),
        );
        const normalized = [
          ...cycleEventIds.slice(rotationStart),
          ...cycleEventIds.slice(0, rotationStart),
        ];
        const cycleKey = normalized.join("\u0000");
        if (!seenCycleKeys.has(cycleKey)) {
          seenCycleKeys.add(cycleKey);
          cycles.push({ eventIds: [...cycleEventIds, currentEventId] });
        }
        break;
      }

      const currentNode = byEventId.get(currentEventId);
      if (!currentNode) {
        break;
      }
      pathIndexByEventId.set(currentEventId, path.length);
      path.push(currentEventId);
      currentEventId = currentNode.anchor?.anchorEventId ?? null;
    }

    for (const visitedEventId of path) {
      stateByEventId.set(visitedEventId, "visited");
    }
  }

  return cycles;
}
