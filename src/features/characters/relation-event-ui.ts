import { v7 as uuidv7 } from "uuid";
import {
  detectRelationshipConflicts,
  evaluateRelationshipState,
  RelationshipChangeEventSchema,
  RelationshipBaselineSchema,
  type EffectiveRelationshipState,
  type RelationshipBaseline,
  type RelationshipChangeEvent,
  type RelationshipConflict,
} from "../../core/character/relation-events";

export interface RelationEventDraft {
  readonly narrativeOrderText: string;
  readonly publicAttitude: string;
  readonly trueAttitude: string;
  readonly trustDeltaText: string;
  readonly powerDifferenceDeltaText: string;
  readonly startSceneId: string;
}

export const EMPTY_RELATION_EVENT_DRAFT: RelationEventDraft = {
  narrativeOrderText: "0",
  publicAttitude: "",
  trueAttitude: "",
  trustDeltaText: "0",
  powerDifferenceDeltaText: "0",
  startSceneId: "",
};

export interface RelationEventViewItem {
  readonly event: RelationshipChangeEvent;
  readonly conflicts: readonly RelationshipConflict[];
  readonly evaluatedState: EffectiveRelationshipState;
}

export interface RelationEventEditorState {
  readonly baseline: RelationshipBaseline;
  readonly items: readonly RelationEventViewItem[];
  readonly conflicts: readonly RelationshipConflict[];
  readonly effectiveState: EffectiveRelationshipState;
}

export function buildRelationEventEditorState(
  baseline: RelationshipBaseline,
  events: readonly RelationshipChangeEvent[],
  currentNarrativeOrder: number,
): RelationEventEditorState {
  const validatedBaseline = RelationshipBaselineSchema.parse(baseline);
  const conflicts = detectRelationshipConflicts(validatedBaseline, events);
  const conflictsByEventId = new Map<string, RelationshipConflict[]>();
  for (const conflict of conflicts) {
    const related = conflictsByEventId.get(conflict.eventId) ?? [];
    related.push(conflict);
    conflictsByEventId.set(conflict.eventId, related);
  }
  const relevantEvents = events.filter(
    (event) => event.relationEntryId === validatedBaseline.relationEntryId,
  );
  const orderedEvents = [...relevantEvents].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.eventId.localeCompare(right.eventId)
      : left.narrativeOrder - right.narrativeOrder,
  );
  const items = orderedEvents.map((event) => ({
    event,
    conflicts: conflictsByEventId.get(event.eventId) ?? [],
    evaluatedState: evaluateRelationshipState(validatedBaseline, [event], event.narrativeOrder),
  }));

  return {
    baseline: validatedBaseline,
    items,
    conflicts,
    effectiveState: evaluateRelationshipState(validatedBaseline, relevantEvents, currentNarrativeOrder),
  };
}

/** 表单只装配事件草案，稳定 ID 由 UUIDv7 生成；增量越界交由 core 冲突检测报告。 */
export function buildRelationEventDraft(
  baseline: RelationshipBaseline,
  draft: RelationEventDraft,
  eventId: string = uuidv7(),
): RelationshipChangeEvent | null {
  const narrativeOrder = Number(draft.narrativeOrderText.trim());
  const trustDelta = Number(draft.trustDeltaText.trim());
  const powerDifferenceDelta = Number(draft.powerDifferenceDeltaText.trim());
  if (
    !Number.isInteger(narrativeOrder) ||
    narrativeOrder < 0 ||
    !Number.isInteger(trustDelta) ||
    !Number.isInteger(powerDifferenceDelta)
  ) {
    return null;
  }
  const startSceneId = draft.startSceneId.trim();
  if (!/^[0-9a-fA-F-]{36}$/.test(startSceneId)) {
    return null;
  }
  return RelationshipChangeEventSchema.parse({
    eventId,
    relationEntryId: baseline.relationEntryId,
    ownerCharacterId: baseline.ownerCharacterId,
    targetCharacterId: baseline.targetCharacterId,
    startSceneId,
    narrativeOrder,
    publicAttitude: draft.publicAttitude.trim(),
    trueAttitude: draft.trueAttitude.trim(),
    trustDelta,
    powerDifferenceDelta,
  });
}

export function formatRelationDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}
