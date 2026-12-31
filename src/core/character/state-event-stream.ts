import { z } from "zod";
import { NarrativeOrderSchema, StoryTimeKeySchema } from "../storytime/story-time-key";
import type { StoryTimeKey, StoryTimeRelation } from "../storytime/story-time-key";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const InjurySeveritySchema = z.enum([
  "unharmed",
  "bruised",
  "minor",
  "moderate",
  "severe",
  "critical",
]);
export type InjurySeverity = z.infer<typeof InjurySeveritySchema>;

export const InjuryStateSchema = z.object({
  severity: InjurySeveritySchema,
  description: z.string().prefault(""),
  bodyParts: z.array(NonEmptyTextSchema).prefault([]),
});
export type InjuryState = z.infer<typeof InjuryStateSchema>;

export const LifeStateSchema = z.enum(["alive", "dead"]);
export type LifeState = z.infer<typeof LifeStateSchema>;

export const RelationStanceSchema = z.enum([
  "hostile",
  "wary",
  "neutral",
  "friendly",
  "allied",
  "devoted",
]);
export type RelationStance = z.infer<typeof RelationStanceSchema>;

export const RelationStateSchema = z.object({
  targetCharacterId: StableIdSchema,
  publicAttitude: z.string().prefault(""),
  trueAttitude: z.string().prefault(""),
  trustLevel: z.number().int().min(-5).max(5).prefault(0),
  powerDifference: z.number().int().min(-5).max(5).prefault(0),
  stance: RelationStanceSchema.prefault("neutral"),
});
export type RelationState = z.infer<typeof RelationStateSchema>;

export type StateEventType =
  | "injury"
  | "death"
  | "location"
  | "possession"
  | "identity"
  | "faction"
  | "relation"
  | "intel";

export interface InjuryEventPayload {
  kind: "injury";
  state: InjuryState;
}

export interface DeathEventPayload {
  kind: "death";
  state: LifeState;
  cause: string;
}

export interface LocationEventPayload {
  kind: "location";
  locationId: string | null;
  locationName: string;
}

export interface PossessionEventPayload {
  kind: "possession";
  itemId: string;
  itemName: string;
  acquired: boolean;
}

export interface IdentityEventPayload {
  kind: "identity";
  field: string;
  value: string;
}

export interface FactionEventPayload {
  kind: "faction";
  factionId: string | null;
  factionName: string;
}

export interface RelationEventPayload {
  kind: "relation";
  state: RelationState;
}

export type IntelStance = "learned" | "forgotten" | "mistaken" | "corrected";

export interface IntelEventPayload {
  kind: "intel";
  fact: string;
  stance: IntelStance;
}

export type StateEventPayload =
  | InjuryEventPayload
  | DeathEventPayload
  | LocationEventPayload
  | PossessionEventPayload
  | IdentityEventPayload
  | FactionEventPayload
  | RelationEventPayload
  | IntelEventPayload;

export const InjuryEventPayloadSchema = z.object({
  kind: z.literal("injury"),
  state: InjuryStateSchema,
});

export const DeathEventPayloadSchema = z.object({
  kind: z.literal("death"),
  state: LifeStateSchema,
  cause: z.string().prefault(""),
});

export const LocationEventPayloadSchema = z.object({
  kind: z.literal("location"),
  locationId: z.string().nullable().prefault(null),
  locationName: z.string().prefault(""),
});

export const PossessionEventPayloadSchema = z.object({
  kind: z.literal("possession"),
  itemId: z.string().min(1),
  itemName: z.string().prefault(""),
  acquired: z.boolean(),
});

export const IdentityEventPayloadSchema = z.object({
  kind: z.literal("identity"),
  field: z.string().min(1),
  value: z.string(),
});

export const FactionEventPayloadSchema = z.object({
  kind: z.literal("faction"),
  factionId: z.string().nullable().prefault(null),
  factionName: z.string().prefault(""),
});

export const RelationEventPayloadSchema = z.object({
  kind: z.literal("relation"),
  state: RelationStateSchema,
});

export const IntelEventPayloadSchema = z.object({
  kind: z.literal("intel"),
  fact: z.string().min(1),
  stance: z.enum(["learned", "forgotten", "mistaken", "corrected"]),
});

export const StateEventPayloadSchema = z.discriminatedUnion("kind", [
  InjuryEventPayloadSchema,
  DeathEventPayloadSchema,
  LocationEventPayloadSchema,
  PossessionEventPayloadSchema,
  IdentityEventPayloadSchema,
  FactionEventPayloadSchema,
  RelationEventPayloadSchema,
  IntelEventPayloadSchema,
]);

export const StateEventSchema = z.object({
  id: StableIdSchema,
  type: z.enum([
    "injury",
    "death",
    "location",
    "possession",
    "identity",
    "faction",
    "relation",
    "intel",
  ]),
  targetCharacterId: StableIdSchema,
  narrativeOrder: NarrativeOrderSchema,
  storyTimeKey: StoryTimeKeySchema.nullable().optional(),
  payload: StateEventPayloadSchema,
});
export type StateEvent = z.infer<typeof StateEventSchema>;
export type StateEventStream = readonly StateEvent[];

export interface EffectiveState {
  targetCharacterId: string;
  evaluatedAtNarrativeOrder: number;
  evaluatedAtStoryTimeKey: StoryTimeKey | null;
  injuries: Map<string, InjuryState>;
  injurySeverity: InjurySeverity;
  lifeState: LifeState;
  location: { locationId: string | null; locationName: string } | null;
  possessions: Map<string, { itemId: string; itemName: string }>;
  identityFacts: Map<string, string>;
  faction: { factionId: string | null; factionName: string } | null;
  relations: Map<string, RelationState>;
  knownFacts: Set<string>;
  believedFacts: Set<string>;
  mistakenFacts: Set<string>;
  appliedEventIds: string[];
}

const INJURY_RANK: Record<InjurySeverity, number> = {
  unharmed: 0,
  bruised: 1,
  minor: 2,
  moderate: 3,
  severe: 4,
  critical: 5,
};

function createEffectiveState(
  targetCharacterId: string,
  narrativeOrder: number,
  storyTimeKey: StoryTimeKey | null,
): EffectiveState {
  return {
    targetCharacterId,
    evaluatedAtNarrativeOrder: narrativeOrder,
    evaluatedAtStoryTimeKey: storyTimeKey,
    injuries: new Map(),
    injurySeverity: "unharmed",
    lifeState: "alive",
    location: null,
    possessions: new Map(),
    identityFacts: new Map(),
    faction: null,
    relations: new Map(),
    knownFacts: new Set(),
    believedFacts: new Set(),
    mistakenFacts: new Set(),
    appliedEventIds: [],
  };
}

function recomputeInjurySeverity(effectiveState: EffectiveState): void {
  let worstSeverity: InjurySeverity = "unharmed";
  for (const injury of effectiveState.injuries.values()) {
    if (INJURY_RANK[injury.severity] > INJURY_RANK[worstSeverity]) {
      worstSeverity = injury.severity;
    }
  }
  effectiveState.injurySeverity = worstSeverity;
}

function applyEvent(effectiveState: EffectiveState, event: StateEvent): void {
  const payload = event.payload;
  switch (payload.kind) {
    case "injury": {
      if (payload.state.severity === "unharmed") {
        if (payload.state.bodyParts.length === 0) {
          effectiveState.injuries.clear();
        } else {
          for (const [injuryKey, injury] of effectiveState.injuries) {
            if (payload.state.bodyParts.some((bodyPart) => injury.bodyParts.includes(bodyPart))) {
              effectiveState.injuries.delete(injuryKey);
            }
          }
        }
      } else {
        effectiveState.injuries.set(event.id, payload.state);
      }
      recomputeInjurySeverity(effectiveState);
      break;
    }
    case "death": {
      effectiveState.lifeState = payload.state;
      if (payload.state === "dead") {
        effectiveState.injuries.clear();
        recomputeInjurySeverity(effectiveState);
      }
      break;
    }
    case "location": {
      effectiveState.location = {
        locationId: payload.locationId,
        locationName: payload.locationName,
      };
      break;
    }
    case "possession": {
      if (payload.acquired) {
        effectiveState.possessions.set(payload.itemId, {
          itemId: payload.itemId,
          itemName: payload.itemName,
        });
      } else {
        effectiveState.possessions.delete(payload.itemId);
      }
      break;
    }
    case "identity": {
      effectiveState.identityFacts.set(payload.field, payload.value);
      break;
    }
    case "faction": {
      effectiveState.faction = {
        factionId: payload.factionId,
        factionName: payload.factionName,
      };
      break;
    }
    case "relation": {
      effectiveState.relations.set(payload.state.targetCharacterId, payload.state);
      break;
    }
    case "intel": {
      switch (payload.stance) {
        case "learned": {
          effectiveState.knownFacts.add(payload.fact);
          effectiveState.mistakenFacts.delete(payload.fact);
          break;
        }
        case "forgotten": {
          effectiveState.knownFacts.delete(payload.fact);
          break;
        }
        case "mistaken": {
          effectiveState.mistakenFacts.add(payload.fact);
          effectiveState.believedFacts.add(payload.fact);
          break;
        }
        case "corrected": {
          effectiveState.mistakenFacts.delete(payload.fact);
          effectiveState.believedFacts.delete(payload.fact);
          effectiveState.knownFacts.add(payload.fact);
          break;
        }
      }
      break;
    }
  }
  effectiveState.appliedEventIds.push(event.id);
}

function eventPrecedesQuery(
  event: StateEvent,
  narrativeOrder: number,
  storyTimeKey: StoryTimeKey | null,
  resolveRelation: StateTimeRelationResolver | undefined,
): boolean {
  const eventStoryTimeKey = event.storyTimeKey;
  if (storyTimeKey === null || eventStoryTimeKey === undefined || eventStoryTimeKey === null || resolveRelation === undefined) {
    return event.narrativeOrder <= narrativeOrder;
  }
  const relation = resolveRelation(eventStoryTimeKey, storyTimeKey);
  if (relation === "before" || relation === "overlap") {
    return event.narrativeOrder <= narrativeOrder;
  }
  return relation === "unknown" ? event.narrativeOrder <= narrativeOrder : false;
}

export type StateTimeRelationResolver = (
  eventStoryTimeKey: StoryTimeKey,
  queryStoryTimeKey: StoryTimeKey,
) => StoryTimeRelation;

export function evaluateEffectiveState(
  events: StateEventStream,
  narrativeOrder: number,
  storyTimeKey: StoryTimeKey | null = null,
  resolveTimeRelation?: StateTimeRelationResolver,
  targetCharacterId?: string,
): EffectiveState {
  const resolvedTargetCharacterId = targetCharacterId ?? events[0]?.targetCharacterId ?? "";
  const effectiveState = createEffectiveState(
    resolvedTargetCharacterId,
    narrativeOrder,
    storyTimeKey,
  );
  const orderedEvents = [...events]
    .filter((event) => event.targetCharacterId === resolvedTargetCharacterId)
    .sort((left, right) =>
      left.narrativeOrder === right.narrativeOrder
        ? left.id.localeCompare(right.id)
        : left.narrativeOrder - right.narrativeOrder,
    );

  for (const event of orderedEvents) {
    const applies = eventPrecedesQuery(event, narrativeOrder, storyTimeKey, resolveTimeRelation);
    if (applies) {
      applyEvent(effectiveState, event);
    }
  }
  return effectiveState;
}

export type StateContradictionKind =
  | "death_after_action"
  | "resurrection"
  | "conflicting_death"
  | "self_contradictory_event";

export interface StateContradiction {
  kind: StateContradictionKind;
  eventId: string;
  conflictingEventId: string | null;
  reason: string;
}

const ACTION_EVENT_TYPES: ReadonlySet<StateEventType> = new Set([
  "injury",
  "location",
  "possession",
  "identity",
  "faction",
  "relation",
  "intel",
]);

function isEventSelfContradictory(event: StateEvent): string | null {
  const payload = event.payload;
  if (payload.kind === "death" && payload.state === "alive" && payload.cause.trim() !== "") {
    return "复生事件不能带有死亡原因";
  }
  if (payload.kind === "injury" && payload.state.severity === "unharmed" && payload.state.bodyParts.length > 0) {
    return "无伤状态不能指明受伤部位";
  }
  return null;
}

export function detectStateEventContradictions(
  events: StateEventStream,
): StateContradiction[] {
  const contradictions: StateContradiction[] = [];
  const orderedEvents = [...events].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.id.localeCompare(right.id)
      : left.narrativeOrder - right.narrativeOrder,
  );

  for (const event of orderedEvents) {
    const selfReason = isEventSelfContradictory(event);
    if (selfReason !== null) {
      contradictions.push({
        kind: "self_contradictory_event",
        eventId: event.id,
        conflictingEventId: null,
        reason: selfReason,
      });
    }
  }

  const deathByCharacter = new Map<string, StateEvent>();
  for (const event of orderedEvents) {
    const previousDeath = deathByCharacter.get(event.targetCharacterId);
    if (event.type === "death" && event.payload.kind === "death") {
      if (event.payload.state === "dead") {
        if (previousDeath && previousDeath.narrativeOrder < event.narrativeOrder) {
          contradictions.push({
            kind: "conflicting_death",
            eventId: event.id,
            conflictingEventId: previousDeath.id,
            reason: "同一角色存在多次死亡事件",
          });
        }
        deathByCharacter.set(event.targetCharacterId, event);
      } else if (previousDeath && previousDeath.narrativeOrder < event.narrativeOrder) {
        contradictions.push({
          kind: "resurrection",
          eventId: event.id,
          conflictingEventId: previousDeath.id,
          reason: "已故角色出现复生事件",
        });
      }
      continue;
    }

    if (
      previousDeath &&
      ACTION_EVENT_TYPES.has(event.type) &&
      event.narrativeOrder > previousDeath.narrativeOrder
    ) {
      contradictions.push({
        kind: "death_after_action",
        eventId: event.id,
        conflictingEventId: previousDeath.id,
        reason: "已故角色在死亡之后仍有动作或状态变更事件",
      });
    }
  }

  return contradictions;
}
