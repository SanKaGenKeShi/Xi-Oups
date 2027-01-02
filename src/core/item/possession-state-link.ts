import { z } from "zod";
import { compareStoryTimeKeys, type ResolvedTick, type StoryTimeKey } from "../storytime";
import { PossessionEventSchema } from "./possession-stream";
import type { PossessionEvent } from "./possession-stream";
import {
  evaluateEffectiveState,
  StateEventSchema,
  type StateEvent,
} from "../character/state-event-stream";

export const PossessionStateLinkInputSchema = z.object({
  possessionEvents: z.array(PossessionEventSchema),
  stateEvents: z.array(StateEventSchema),
  anchorTicksById: z.map(z.uuidv7(), z.object({ startTick: z.number().int(), endTick: z.number().int() })).optional(),
});
export type PossessionStateLinkInput = z.infer<typeof PossessionStateLinkInputSchema>;

export const PossessionStateConflictSchema = z.object({
  kind: z.enum(["missing_character_acquisition", "unexpected_character_acquisition", "missing_character_loss"]),
  itemId: z.string().min(1),
  characterId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  possessionEventId: z.string().min(1),
  stateEventId: z.string().nullable(),
  reason: z.string(),
  suppressionKey: z.string(),
});
export type PossessionStateConflict = z.infer<typeof PossessionStateConflictSchema>;

export interface PossessionStateLinkEvaluation {
  readonly conflicts: PossessionStateConflict[];
  readonly acquisitionTimeline: readonly {
    readonly itemId: string;
    readonly characterId: string;
    readonly narrativeOrder: number;
    readonly possessionEventId: string;
    readonly stateEventId: string | null;
  }[];
}

function resolveStoryTimeRelation(
  eventStoryTimeKey: StoryTimeKey,
  queryStoryTimeKey: StoryTimeKey,
  anchorTicksById: ReadonlyMap<string, ResolvedTick>,
) {
  return compareStoryTimeKeys(eventStoryTimeKey, queryStoryTimeKey, anchorTicksById);
}

function possessionEventKey(event: PossessionEvent): string {
  return `${event.itemId}\u0000${event.holderId ?? ""}`;
}

function stateEventKey(event: StateEvent): string {
  if (event.payload.kind !== "possession") {
    return "";
  }
  return `${event.payload.itemId}\u0000${event.targetCharacterId}`;
}

function makeConflict(
  kind: PossessionStateConflict["kind"],
  possessionEvent: PossessionEvent,
  stateEvent: StateEvent | null,
  reason: string,
): PossessionStateConflict {
  return {
    kind,
    itemId: possessionEvent.itemId,
    characterId: possessionEvent.holderId ?? "",
    narrativeOrder: possessionEvent.narrativeOrder,
    possessionEventId: possessionEvent.eventId,
    stateEventId: stateEvent?.id ?? null,
    reason,
    suppressionKey: `possession-state:${kind}:${possessionEvent.eventId}:${stateEvent?.id ?? "none"}`,
  };
}

const CHARACTER_ACQUISITION_ACTIONS = new Set(["acquired", "transferred"]);

/**
 * 物品持有者流转与角色 possession 状态事件共用叙事位置与故事时间求值入口；
 * 冲突只产出待人工确认的问题，不自动改写任一事件流或正文真源。
 */
export function evaluatePossessionStateLink(
  input: PossessionStateLinkInput,
): PossessionStateLinkEvaluation {
  const anchorTicksById = input.anchorTicksById ?? new Map<string, ResolvedTick>();
  const characterPossessionEvents = input.possessionEvents.filter(
    (event) => event.holderKind === "character" && event.holderId !== null,
  );
  const characterStatePossessionEvents = input.stateEvents.filter(
    (event) => event.type === "possession" && event.payload.kind === "possession",
  );

  const stateEventsByKey = new Map<string, StateEvent[]>();
  const stateEventsByCharacter = new Map<string, StateEvent[]>();
  for (const event of characterStatePossessionEvents) {
    const key = stateEventKey(event);
    const sameKey = stateEventsByKey.get(key) ?? [];
    sameKey.push(event);
    stateEventsByKey.set(key, sameKey);
    const sameCharacter = stateEventsByCharacter.get(event.targetCharacterId) ?? [];
    sameCharacter.push(event);
    stateEventsByCharacter.set(event.targetCharacterId, sameCharacter);
  }

  const conflicts: PossessionStateConflict[] = [];
  const acquisitionTimeline: PossessionStateLinkEvaluation["acquisitionTimeline"][number][] = [];

  for (const possessionEvent of characterPossessionEvents) {
    const holderId = possessionEvent.holderId!;
    const storyTimeKey = possessionEvent.storyTimeKey ?? null;
    const effectiveState = evaluateEffectiveState(
      stateEventsByCharacter.get(holderId) ?? [],
      possessionEvent.narrativeOrder,
      storyTimeKey,
      (eventKey, queryKey) => resolveStoryTimeRelation(eventKey, queryKey, anchorTicksById),
      holderId,
    );
    const holdsItem = effectiveState.possessions.has(possessionEvent.itemId);
    const keyCandidates = stateEventsByKey.get(possessionEventKey(possessionEvent)) ?? [];
    const matchingStateEvent = keyCandidates.find(
      (candidate) =>
        (candidate.payload.kind === "possession" &&
          candidate.payload.acquired === CHARACTER_ACQUISITION_ACTIONS.has(possessionEvent.action)) &&
        (storyTimeKey === null ||
          candidate.storyTimeKey === null ||
          candidate.storyTimeKey === undefined ||
          resolveStoryTimeRelation(candidate.storyTimeKey, storyTimeKey, anchorTicksById) !== "after"),
    ) ?? null;

    if (CHARACTER_ACQUISITION_ACTIONS.has(possessionEvent.action)) {
      acquisitionTimeline.push({
        itemId: possessionEvent.itemId,
        characterId: holderId,
        narrativeOrder: possessionEvent.narrativeOrder,
        possessionEventId: possessionEvent.eventId,
        stateEventId: matchingStateEvent?.id ?? null,
      });
      if (!holdsItem) {
        conflicts.push(
          makeConflict(
            "missing_character_acquisition",
            possessionEvent,
            matchingStateEvent,
            `叙事顺序 ${possessionEvent.narrativeOrder} 物品 ${possessionEvent.itemId} 记为角色 ${holderId} 持有，但角色状态事件流未记录获得`,
          ),
        );
      }
      continue;
    }

    if (possessionEvent.action === "lost" && holdsItem) {
      conflicts.push(
        makeConflict(
          "missing_character_loss",
          possessionEvent,
          matchingStateEvent,
          `叙事顺序 ${possessionEvent.narrativeOrder} 物品 ${possessionEvent.itemId} 记为遗失，但角色状态事件流仍显示持有`,
        ),
      );
    }
  }

  const possessionKeys = new Set(characterPossessionEvents.map(possessionEventKey));
  for (const stateEvent of characterStatePossessionEvents) {
    const payload = stateEvent.payload;
    if (payload.kind !== "possession" || !payload.acquired) {
      continue;
    }
    const key = stateEventKey(stateEvent);
    if (possessionKeys.has(key)) {
      continue;
    }
    const effectiveState = evaluateEffectiveState(
      stateEventsByCharacter.get(stateEvent.targetCharacterId) ?? [],
      stateEvent.narrativeOrder,
      stateEvent.storyTimeKey ?? null,
      (eventKey, queryKey) => resolveStoryTimeRelation(eventKey, queryKey, anchorTicksById),
      stateEvent.targetCharacterId,
    );
    if (!effectiveState.possessions.has(payload.itemId)) {
      continue;
    }
    const syntheticPossession: PossessionEvent = {
      eventId: stateEvent.id,
      itemId: payload.itemId,
      holderKind: "character",
      holderId: stateEvent.targetCharacterId,
      narrativeOrder: stateEvent.narrativeOrder,
      storyTimeKey: stateEvent.storyTimeKey ?? null,
      action: "acquired",
      sourceSceneId: null,
      note: "",
    };
    conflicts.push(
      makeConflict(
        "unexpected_character_acquisition",
        syntheticPossession,
        stateEvent,
        `叙事顺序 ${stateEvent.narrativeOrder} 角色 ${stateEvent.targetCharacterId} 状态事件记录获得物品 ${payload.itemId}，但物品持有者流转事件流无对应记录`,
      ),
    );
  }

  return { conflicts, acquisitionTimeline };
}
