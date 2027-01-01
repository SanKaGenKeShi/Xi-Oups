import { z } from "zod";
import {
  CharacterCardSchema,
  type CharacterCard,
} from "./character-card";
import { RelationshipChangeEventSchema } from "./relation-events";
import { StateEventSchema, type StateEvent } from "./state-event-stream";

export const RelationConflictCodeSchema = z.enum([
  "attitude-contradiction",
  "timeline-conflict",
  "bidirectional-inconsistency",
]);
export type RelationConflictCode = z.infer<typeof RelationConflictCodeSchema>;

export const RelationConflictSeveritySchema = z.enum(["warning", "info"]);
export type RelationConflictSeverity = z.infer<typeof RelationConflictSeveritySchema>;

export const RelationConflictEvidenceSchema = z.strictObject({
  ownerCharacterId: z.string().min(1),
  targetCharacterId: z.string().min(1),
  relationEntryId: z.string().min(1).nullable(),
  eventIds: z.array(z.string().min(1)),
  narrativeOrder: z.number().int().nonnegative().nullable(),
  sceneId: z.string().min(1).nullable(),
  utf16StartOffset: z.number().int().nonnegative().nullable(),
  utf16EndOffset: z.number().int().nonnegative().nullable(),
  anchorText: z.string().nullable(),
});
export type RelationConflictEvidence = z.infer<typeof RelationConflictEvidenceSchema>;

export const RelationConflictSchema = z.strictObject({
  conflictId: z.string().min(1),
  code: RelationConflictCodeSchema,
  severity: RelationConflictSeveritySchema,
  message: z.string().min(1),
  evidence: RelationConflictEvidenceSchema,
});
export type RelationConflict = z.infer<typeof RelationConflictSchema>;

export const RelationConflictInputSchema = z.strictObject({
  cards: z.array(CharacterCardSchema).default([]),
  stateEvents: z.array(StateEventSchema).default([]),
  relationshipEvents: z.array(RelationshipChangeEventSchema).default([]),
  sceneTextByNode: z.record(z.string(), z.string()).default({}),
});
export type RelationConflictInput = z.input<typeof RelationConflictInputSchema>;

function makeEvidence(
  ownerCharacterId: string,
  targetCharacterId: string,
  relationEntryId: string | null = null,
  eventIds: readonly string[] = [],
  narrativeOrder: number | null = null,
  sceneId: string | null = null,
): RelationConflictEvidence {
  return RelationConflictEvidenceSchema.parse({
    ownerCharacterId,
    targetCharacterId,
    relationEntryId,
    eventIds: [...eventIds],
    narrativeOrder,
    sceneId,
    utf16StartOffset: null,
    utf16EndOffset: null,
    anchorText: null,
  });
}

function makeConflict(
  code: RelationConflictCode,
  severity: RelationConflictSeverity,
  message: string,
  evidence: RelationConflictEvidence,
): RelationConflict {
  return RelationConflictSchema.parse({
    conflictId: `${code}:${evidence.ownerCharacterId}:${evidence.targetCharacterId}:${evidence.eventIds.join(",") || (evidence.relationEntryId ?? "card")}:${evidence.narrativeOrder ?? "card"}`,
    code,
    severity,
    message,
    evidence,
  });
}

/** 返回 UTF-16 码元区间；中文与 emoji 混排时不会切在代理对中间。 */
export function findRelationAnchorOffsets(
  sceneText: string,
  subjectName: string,
): { readonly start: number; readonly end: number } | null {
  if (subjectName.length === 0) {
    return null;
  }
  const start = sceneText.indexOf(subjectName);
  if (start < 0) {
    return null;
  }
  return { start, end: start + subjectName.length };
}

function relationStateEvents(
  stateEvents: readonly StateEvent[],
  ownerCharacterId: string,
): StateEvent[] {
  return stateEvents
    .filter((event) => event.type === "relation" && event.targetCharacterId === ownerCharacterId)
    .sort((left, right) => left.narrativeOrder - right.narrativeOrder || left.id.localeCompare(right.id));
}

function isOppositeAttitude(left: string, right: string): boolean {
  const hostile = /敌对|敌视|仇恨|决裂|厌恶|防备|猜忌|不信任/;
  const friendly = /信任|友好|亲近|同盟|盟友|敬重|信赖|支持/;
  return (
    (hostile.test(left) && friendly.test(right)) ||
    (friendly.test(left) && hostile.test(right))
  );
}

function attitudeFromStateEvent(event: StateEvent): string {
  if (event.payload.kind !== "relation") {
    return "";
  }
  return [event.payload.state.publicAttitude, event.payload.state.trueAttitude]
    .filter((text) => text.trim().length > 0)
    .join(" / ");
}

function attachSceneOffsets(
  evidence: RelationConflictEvidence,
  sceneTextByNode: Readonly<Record<string, string>>,
  cardNames: ReadonlyMap<string, string>,
): RelationConflictEvidence {
  if (evidence.sceneId === null) {
    return evidence;
  }
  const text = sceneTextByNode[evidence.sceneId];
  if (text === undefined) {
    return evidence;
  }
  const ownerName = cardNames.get(evidence.ownerCharacterId) ?? evidence.ownerCharacterId;
  const targetName = cardNames.get(evidence.targetCharacterId) ?? evidence.targetCharacterId;
  const first = findRelationAnchorOffsets(text, ownerName) ?? findRelationAnchorOffsets(text, targetName);
  if (first === null) {
    return evidence;
  }
  const second = findRelationAnchorOffsets(text.slice(first.end), targetName);
  const end = second === null ? first.end : first.end + second.end;
  return {
    ...evidence,
    utf16StartOffset: first.start,
    utf16EndOffset: end,
    anchorText: text.slice(first.start, end),
  };
}

/**
 * 冲突检测只读求值：态度矛盾、时间线倒错、双向不一致各自独立上报，
 * 不合并成覆盖状态，也不改写角色卡或状态事件流。
 */
export function detectRelationConflicts(
  input: RelationConflictInput,
): RelationConflict[] {
  const parsed = RelationConflictInputSchema.parse(input);
  const cards = parsed.cards as readonly CharacterCard[];
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const cardNames = new Map(cards.map((card) => [card.id, card.canonicalName]));
  const conflicts: RelationConflict[] = [];

  for (const card of cards) {
    for (const relation of card.relationLayer) {
      const ownerName = card.canonicalName;
      const targetName = cardById.get(relation.targetCharacterId)?.canonicalName ?? relation.targetCharacterId;
      const baseEvidence = makeEvidence(
        card.id,
        relation.targetCharacterId,
        relation.id,
        [],
        null,
        relation.startSceneId,
      );

      // 1. 卡面公开态度与真实态度矛盾。
      if (
        relation.publicAttitude.trim() !== "" &&
        relation.trueAttitude.trim() !== "" &&
        isOppositeAttitude(relation.publicAttitude, relation.trueAttitude)
      ) {
        conflicts.push(
          makeConflict(
            "attitude-contradiction",
            "warning",
            `${ownerName} 对 ${targetName} 的公开态度「${relation.publicAttitude}」与真实态度「${relation.trueAttitude}」矛盾`,
            baseEvidence,
          ),
        );
      }

      const stateEvents = relationStateEvents(parsed.stateEvents, card.id);
      const startOrder =
        relation.startSceneId === null
          ? null
          : parsed.stateEvents.find((event) => event.id === relation.startSceneId)
              ?.narrativeOrder ?? null;
      const changeEvents = parsed.relationshipEvents.filter(
        (event) =>
          event.relationEntryId === relation.id &&
          event.ownerCharacterId === card.id &&
          event.targetCharacterId === relation.targetCharacterId,
      );

      // 2. 状态事件流的态度变化与卡面公开/真实态度矛盾，或事件顺序早于关系起始场景。
      for (const event of stateEvents) {
        const eventAttitude = attitudeFromStateEvent(event);
        if (
          eventAttitude !== "" &&
          event.payload.kind === "relation" &&
          isOppositeAttitude(eventAttitude, relation.publicAttitude || relation.trueAttitude) &&
          isOppositeAttitude(eventAttitude, relation.publicAttitude)
        ) {
          const evidence = attachSceneOffsets(
            makeEvidence(
              card.id,
              relation.targetCharacterId,
              relation.id,
              [event.id],
              event.narrativeOrder,
              relation.startSceneId,
            ),
            parsed.sceneTextByNode,
            cardNames,
          );
          conflicts.push(
            makeConflict(
              "attitude-contradiction",
              "warning",
              `叙事顺序 ${event.narrativeOrder} 的关系状态「${eventAttitude}」与 ${ownerName} 对 ${targetName} 的公开态度「${relation.publicAttitude}」矛盾`,
              evidence,
            ),
          );
        }
      }

      const orderedChanges = [...changeEvents].sort(
        (left, right) =>
          left.narrativeOrder - right.narrativeOrder || left.eventId.localeCompare(right.eventId),
      );
      for (let index = 1; index < orderedChanges.length; index += 1) {
        const previous = orderedChanges[index - 1];
        const current = orderedChanges[index];
        if (current.narrativeOrder < previous.narrativeOrder) {
          continue;
        }
        const previousAttitude = previous.trueAttitude || previous.publicAttitude;
        const currentAttitude = current.trueAttitude || current.publicAttitude;
        if (previousAttitude !== "" && currentAttitude !== "" && isOppositeAttitude(previousAttitude, currentAttitude)) {
          const evidence = attachSceneOffsets(
            makeEvidence(
              card.id,
              relation.targetCharacterId,
              relation.id,
              [previous.eventId, current.eventId],
              current.narrativeOrder,
              current.startSceneId,
            ),
            parsed.sceneTextByNode,
            cardNames,
          );
          conflicts.push(
            makeConflict(
              "attitude-contradiction",
              "warning",
              `${ownerName} 对 ${targetName} 的态度在叙事顺序 ${previous.narrativeOrder} 与 ${current.narrativeOrder} 由「${previousAttitude}」变为相反的「${currentAttitude}」`,
              evidence,
            ),
          );
        }
      }

      const earlierChange = orderedChanges.find(
        (event) => startOrder !== null && event.narrativeOrder < startOrder,
      );
      if (earlierChange !== undefined) {
        const evidence = attachSceneOffsets(
          makeEvidence(
            card.id,
            relation.targetCharacterId,
            relation.id,
            [earlierChange.eventId],
            earlierChange.narrativeOrder,
            relation.startSceneId,
          ),
          parsed.sceneTextByNode,
          cardNames,
        );
        conflicts.push(
          makeConflict(
            "timeline-conflict",
            "warning",
            `关系变化事件位于叙事顺序 ${earlierChange.narrativeOrder}，早于 ${ownerName} 与 ${targetName} 的关系起始场景 ${relation.startSceneId}`,
            evidence,
          ),
        );
      }

      const earlierStateEvent = stateEvents.find(
        (event) => startOrder !== null && event.narrativeOrder < startOrder,
      );
      if (earlierStateEvent !== undefined) {
        const evidence = attachSceneOffsets(
          makeEvidence(
            card.id,
            relation.targetCharacterId,
            relation.id,
            [earlierStateEvent.id],
            earlierStateEvent.narrativeOrder,
            relation.startSceneId,
          ),
          parsed.sceneTextByNode,
          cardNames,
        );
        conflicts.push(
          makeConflict(
            "timeline-conflict",
            "warning",
            `关系状态事件位于叙事顺序 ${earlierStateEvent.narrativeOrder}，早于 ${ownerName} 与 ${targetName} 的关系起始场景 ${relation.startSceneId}`,
            evidence,
          ),
        );
      }
    }
  }

  // 3. 双向关系不一致：信任度、权力差或态度符号不对称。
  const seenPairs = new Set<string>();
  for (const card of cards) {
    for (const relation of card.relationLayer) {
      const target = cardById.get(relation.targetCharacterId);
      if (target === undefined) {
        continue;
      }
      const pairKey = [card.id, target.id].sort().join("\u0000");
      if (seenPairs.has(pairKey)) {
        continue;
      }
      seenPairs.add(pairKey);
      const reverse = target.relationLayer.find(
        (entry) => entry.targetCharacterId === card.id,
      );
      if (reverse === null || reverse === undefined) {
        continue;
      }
      const trustMismatch = relation.trustLevel * reverse.trustLevel < 0;
      const powerMismatch = relation.powerDifference * reverse.powerDifference < 0;
      const attitudeMismatch = isOppositeAttitude(
        relation.publicAttitude || relation.trueAttitude,
        reverse.publicAttitude || reverse.trueAttitude,
      );
      if (!trustMismatch && !powerMismatch && !attitudeMismatch) {
        continue;
      }
      const details: string[] = [];
      if (trustMismatch) {
        details.push(`信任度 ${relation.trustLevel} 与 ${reverse.trustLevel} 符号相反`);
      }
      if (powerMismatch) {
        details.push(`权力差 ${relation.powerDifference} 与 ${reverse.powerDifference} 符号相反`);
      }
      if (attitudeMismatch) {
        details.push("公开或真实态度方向相反");
      }
      conflicts.push(
        makeConflict(
          "bidirectional-inconsistency",
          "info",
          `${card.canonicalName} 与 ${target.canonicalName} 的双向关系不一致：${details.join("；")}`,
          makeEvidence(
            card.id,
            target.id,
            relation.id,
            [relation.id, reverse.id],
            null,
            relation.startSceneId ?? reverse.startSceneId,
          ),
        ),
      );
    }
  }

  const unique = new Map<string, RelationConflict>();
  for (const conflict of conflicts) {
    unique.set(conflict.conflictId, conflict);
  }
  return [...unique.values()].sort(
    (left, right) =>
      (left.evidence.narrativeOrder ?? Number.MAX_SAFE_INTEGER) -
        (right.evidence.narrativeOrder ?? Number.MAX_SAFE_INTEGER) ||
      (left.conflictId < right.conflictId ? -1 : left.conflictId > right.conflictId ? 1 : 0),
  );
}
