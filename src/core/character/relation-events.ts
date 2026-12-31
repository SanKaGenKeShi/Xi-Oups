import { z } from "zod";
import { NarrativeOrderSchema } from "../storytime/story-time-key";
import { PowerDifferenceSchema, TrustLevelSchema } from "./character-card";

const StableIdSchema = z.uuidv7();

export const RelationshipChangeEventSchema = z.object({
  eventId: StableIdSchema,
  relationEntryId: StableIdSchema,
  ownerCharacterId: StableIdSchema,
  targetCharacterId: StableIdSchema,
  startSceneId: StableIdSchema,
  narrativeOrder: NarrativeOrderSchema,
  publicAttitude: z.string().prefault(""),
  trueAttitude: z.string().prefault(""),
  trustDelta: z.number().int(),
  powerDifferenceDelta: z.number().int(),
});
export type RelationshipChangeEvent = z.infer<typeof RelationshipChangeEventSchema>;

export const RelationshipBaselineSchema = z.object({
  relationEntryId: StableIdSchema,
  ownerCharacterId: StableIdSchema,
  targetCharacterId: StableIdSchema,
  publicAttitude: z.string().prefault(""),
  trueAttitude: z.string().prefault(""),
  trustLevel: TrustLevelSchema,
  powerDifference: PowerDifferenceSchema,
});
export type RelationshipBaseline = z.infer<typeof RelationshipBaselineSchema>;

export const EffectiveRelationshipStateSchema = z.object({
  relationEntryId: StableIdSchema,
  ownerCharacterId: StableIdSchema,
  targetCharacterId: StableIdSchema,
  publicAttitude: z.string(),
  trueAttitude: z.string(),
  trustLevel: TrustLevelSchema,
  powerDifference: PowerDifferenceSchema,
  appliedEventIds: z.array(StableIdSchema),
});
export type EffectiveRelationshipState = z.infer<typeof EffectiveRelationshipStateSchema>;

export type RelationshipConflictKind =
  | "trust-out-of-range"
  | "power-difference-out-of-range"
  | "duplicate-event-order"
  | "mismatched-relation-entry";

export interface RelationshipConflict {
  kind: RelationshipConflictKind;
  eventId: string;
  reason: string;
}

function clampToScale(value: number): number {
  return Math.max(-5, Math.min(5, value));
}

function hasBaselineMismatch(
  event: RelationshipChangeEvent,
  baseline: RelationshipBaseline,
): boolean {
  return (
    event.relationEntryId !== baseline.relationEntryId ||
    event.ownerCharacterId !== baseline.ownerCharacterId ||
    event.targetCharacterId !== baseline.targetCharacterId
  );
}

/**
 * 信任度与权力差按叙事顺序累加并钳制在 -5~5；同一关系条目在同一叙事位置
 * 出现多条事件时按事件 ID 稳定排序，保证求值可重现。
 */
export function evaluateRelationshipState(
  baseline: RelationshipBaseline,
  events: readonly RelationshipChangeEvent[],
  narrativeOrder: number,
): EffectiveRelationshipState {
  const validatedBaseline = RelationshipBaselineSchema.parse(baseline);
  const orderedEvents = events
    .filter(
      (event) =>
        event.relationEntryId === validatedBaseline.relationEntryId &&
        event.narrativeOrder <= narrativeOrder,
    )
    .sort((left, right) =>
      left.narrativeOrder === right.narrativeOrder
        ? left.eventId.localeCompare(right.eventId)
        : left.narrativeOrder - right.narrativeOrder,
    );

  let publicAttitude = validatedBaseline.publicAttitude;
  let trueAttitude = validatedBaseline.trueAttitude;
  let trustLevel = validatedBaseline.trustLevel;
  let powerDifference = validatedBaseline.powerDifference;
  const appliedEventIds: string[] = [];

  for (const event of orderedEvents) {
    if (event.publicAttitude.trim() !== "") {
      publicAttitude = event.publicAttitude;
    }
    if (event.trueAttitude.trim() !== "") {
      trueAttitude = event.trueAttitude;
    }
    trustLevel = clampToScale(trustLevel + event.trustDelta);
    powerDifference = clampToScale(powerDifference + event.powerDifferenceDelta);
    appliedEventIds.push(event.eventId);
  }

  return EffectiveRelationshipStateSchema.parse({
    relationEntryId: validatedBaseline.relationEntryId,
    ownerCharacterId: validatedBaseline.ownerCharacterId,
    targetCharacterId: validatedBaseline.targetCharacterId,
    publicAttitude,
    trueAttitude,
    trustLevel,
    powerDifference,
    appliedEventIds,
  });
}

/**
 * 只报告事件之间可证明的冲突：越界增量、同一关系条目重复占用叙事位置、
 * 事件关系双方与基线不一致；态度变化本身不构成矛盾。
 */
export function detectRelationshipConflicts(
  baseline: RelationshipBaseline,
  events: readonly RelationshipChangeEvent[],
): RelationshipConflict[] {
  const validatedBaseline = RelationshipBaselineSchema.parse(baseline);
  const conflicts: RelationshipConflict[] = [];
  const seenOrder = new Map<number, string>();

  for (const event of events) {
    const validated = RelationshipChangeEventSchema.parse(event);
    if (hasBaselineMismatch(validated, validatedBaseline)) {
      conflicts.push({
        kind: "mismatched-relation-entry",
        eventId: validated.eventId,
        reason: "关系变化事件的关系条目或角色双方与卡面基线不一致",
      });
    }
    if (validated.trustDelta < -5 || validated.trustDelta > 5) {
      conflicts.push({
        kind: "trust-out-of-range",
        eventId: validated.eventId,
        reason: "信任度增量超出 -5~5",
      });
    }
    if (validated.powerDifferenceDelta < -5 || validated.powerDifferenceDelta > 5) {
      conflicts.push({
        kind: "power-difference-out-of-range",
        eventId: validated.eventId,
        reason: "权力差变化超出 -5~5",
      });
    }
    const previousEventId = seenOrder.get(validated.narrativeOrder);
    if (previousEventId !== undefined && previousEventId !== validated.eventId) {
      conflicts.push({
        kind: "duplicate-event-order",
        eventId: validated.eventId,
        reason: "同一关系条目在同一叙事位置存在多条变化事件",
      });
    } else {
      seenOrder.set(validated.narrativeOrder, validated.eventId);
    }
  }

  return conflicts;
}
