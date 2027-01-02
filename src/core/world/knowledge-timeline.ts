import { z } from "zod";
import {
  compareStoryTimeKeys,
  detectAnchorCycles,
  resolveStoryTimeKey,
  StoryTimeKeySchema,
  type ResolvedTick,
  type StoryTimeAnchorNode,
  type StoryTimeKey,
  type StoryTimeRelation,
} from "../storytime";

export const KnowledgeSubjectKindSchema = z.enum(["event", "location", "character", "item", "faction", "worldRule"]);
export type KnowledgeSubjectKind = z.infer<typeof KnowledgeSubjectKindSchema>;

export const KnowledgeAcquisitionEventSchema = z.object({
  eventId: z.string().min(1),
  characterId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  storyTimeKey: StoryTimeKeySchema.nullable().prefault(null),
  subjectKind: KnowledgeSubjectKindSchema,
  subjectId: z.string().min(1),
  stance: z.enum(["learned", "forgotten", "mistaken", "corrected"]).prefault("learned"),
});
export type KnowledgeAcquisitionEvent = z.infer<typeof KnowledgeAcquisitionEventSchema>;

export const KnowledgeMentionEventSchema = z.object({
  mentionId: z.string().min(1),
  sceneId: z.string().min(1),
  characterId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  storyTimeKey: StoryTimeKeySchema.nullable().prefault(null),
  subjectKind: KnowledgeSubjectKindSchema,
  subjectId: z.string().min(1),
  surfaceForm: z.string().min(1),
});
export type KnowledgeMentionEvent = z.infer<typeof KnowledgeMentionEventSchema>;

export const KnowledgeBoundaryIssueSchema = z.object({
  kind: z.enum(["knowledge_before_acquisition", "unresolved_anchor", "anchor_cycle"]),
  mentionId: z.string().min(1),
  sceneId: z.string().min(1),
  characterId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  subjectKind: KnowledgeSubjectKindSchema,
  subjectId: z.string().min(1),
  surfaceForm: z.string().min(1),
  relatedEventId: z.string().nullable(),
  reason: z.string(),
  suppressionKey: z.string(),
});
export type KnowledgeBoundaryIssue = z.infer<typeof KnowledgeBoundaryIssueSchema>;

export interface KnowledgeTimelineSourceInput {
  readonly acquisitions: readonly KnowledgeAcquisitionEvent[];
  readonly mentions: readonly KnowledgeMentionEvent[];
  readonly anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
  readonly anchorNodes?: readonly StoryTimeAnchorNode[];
}

export interface KnowledgeTimelineEvaluation {
  readonly issues: KnowledgeBoundaryIssue[];
  readonly knownSubjectsAt: (characterId: string, narrativeOrder: number, storyTimeKey?: StoryTimeKey | null) => ReadonlySet<string>;
  readonly anchorTicksById: ReadonlyMap<string, ResolvedTick>;
  readonly cyclicEventIds: ReadonlySet<string>;
}

export interface KnowledgeTimelineQuery {
  readonly characterId: string;
  readonly narrativeOrder: number;
  readonly storyTimeKey?: StoryTimeKey | null;
}

function subjectKey(subjectKind: KnowledgeSubjectKind, subjectId: string): string {
  return `${subjectKind}\u0000${subjectId}`;
}

function compareStoryPositions(
  eventOrder: number,
  eventKey: StoryTimeKey | null,
  queryOrder: number,
  queryKey: StoryTimeKey | null,
  anchorTicksById: ReadonlyMap<string, ResolvedTick>,
): StoryTimeRelation {
  if (eventKey === null || queryKey === null) {
    return eventOrder <= queryOrder ? "before" : "after";
  }
  const timeRelation = compareStoryTimeKeys(eventKey, queryKey, anchorTicksById);
  if (timeRelation !== "unknown") {
    return timeRelation;
  }
  return eventOrder <= queryOrder ? "before" : "after";
}

function collectAnchorNodes(input: KnowledgeTimelineSourceInput): StoryTimeAnchorNode[] {
  if (input.anchorNodes !== undefined) {
    return [...input.anchorNodes];
  }
  const nodes = new Map<string, StoryTimeAnchorNode>();
  for (const event of input.acquisitions) {
    if (event.storyTimeKey?.anchor) {
      nodes.set(event.eventId, { eventId: event.eventId, anchor: event.storyTimeKey.anchor });
    }
  }
  for (const mention of input.mentions) {
    if (mention.storyTimeKey?.anchor) {
      nodes.set(mention.mentionId, { eventId: mention.mentionId, anchor: mention.storyTimeKey.anchor });
    }
  }
  return [...nodes.values()];
}

/**
 * 知识边界与双轴时间线共用同一锚点刻度与环集合；时间只决定先后，回退仍按叙事顺序，
 * 冲突仅输出待确认问题，不修改任何事件流或正文真源。
 */
export function evaluateKnowledgeTimeline(
  input: KnowledgeTimelineSourceInput,
): KnowledgeTimelineEvaluation {
  const cycles = detectAnchorCycles(collectAnchorNodes(input));
  const cyclicEventIds = new Set<string>();
  for (const cycle of cycles) {
    for (const eventId of cycle.eventIds) {
      cyclicEventIds.add(eventId);
    }
  }
  const anchorTicksById = new Map<string, ResolvedTick>(input.anchorTicksById);
  for (const event of input.acquisitions) {
    const key = event.storyTimeKey;
    if (key !== null && key.anchor === null && key.narrativeOrderFallback === null && !anchorTicksById.has(event.eventId)) {
      anchorTicksById.set(event.eventId, { startTick: key.startTick, endTick: key.endTick });
    }
  }
  for (const mention of input.mentions) {
    const key = mention.storyTimeKey;
    if (key !== null && key.anchor === null && key.narrativeOrderFallback === null && !anchorTicksById.has(mention.mentionId)) {
      anchorTicksById.set(mention.mentionId, { startTick: key.startTick, endTick: key.endTick });
    }
  }

  const orderedAcquisitions = [...input.acquisitions].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.eventId.localeCompare(right.eventId)
      : left.narrativeOrder - right.narrativeOrder,
  );

  const knownSubjectsAt = (
    characterId: string,
    narrativeOrder: number,
    storyTimeKey: StoryTimeKey | null = null,
  ): ReadonlySet<string> => {
    const knownSubjects = new Set<string>();
    for (const event of orderedAcquisitions) {
      if (
        event.characterId !== characterId ||
        event.stance !== "learned" && event.stance !== "corrected"
      ) {
        continue;
      }
      const relation = compareStoryPositions(
        event.narrativeOrder,
        event.storyTimeKey,
        narrativeOrder,
        storyTimeKey,
        anchorTicksById,
      );
      if (relation === "before" || relation === "overlap") {
        knownSubjects.add(subjectKey(event.subjectKind, event.subjectId));
      }
    }
    return knownSubjects;
  };

  const issues: KnowledgeBoundaryIssue[] = [];
  for (const mention of input.mentions) {
    const mentionKey = mention.storyTimeKey;
    const anchorId = mentionKey?.anchor?.anchorEventId ?? null;
    if (anchorId !== null && cyclicEventIds.has(anchorId)) {
      issues.push({
        kind: "anchor_cycle",
        mentionId: mention.mentionId,
        sceneId: mention.sceneId,
        characterId: mention.characterId,
        narrativeOrder: mention.narrativeOrder,
        subjectKind: mention.subjectKind,
        subjectId: mention.subjectId,
        surfaceForm: mention.surfaceForm,
        relatedEventId: anchorId,
        reason: `提及「${mention.surfaceForm}」的故事时间锚点 ${anchorId} 成环，须人工裁决`,
        suppressionKey: `knowledge-cycle:${mention.mentionId}:${anchorId}`,
      });
    }
    if (anchorId !== null && resolveStoryTimeKey(mentionKey!, anchorTicksById) === null) {
      issues.push({
        kind: "unresolved_anchor",
        mentionId: mention.mentionId,
        sceneId: mention.sceneId,
        characterId: mention.characterId,
        narrativeOrder: mention.narrativeOrder,
        subjectKind: mention.subjectKind,
        subjectId: mention.subjectId,
        surfaceForm: mention.surfaceForm,
        relatedEventId: anchorId,
        reason: `提及「${mention.surfaceForm}」的故事时间锚点 ${anchorId} 未解析，按叙事顺序回退`,
        suppressionKey: `knowledge-unresolved:${mention.mentionId}:${anchorId}`,
      });
    }
    const knownSubjects = knownSubjectsAt(mention.characterId, mention.narrativeOrder, mentionKey);
    if (knownSubjects.has(subjectKey(mention.subjectKind, mention.subjectId))) {
      continue;
    }
    const laterAcquisition = orderedAcquisitions.find(
      (event) =>
        event.characterId === mention.characterId &&
        event.subjectKind === mention.subjectKind &&
        event.subjectId === mention.subjectId &&
        (event.stance === "learned" || event.stance === "corrected") &&
        compareStoryPositions(
          event.narrativeOrder,
          event.storyTimeKey,
          mention.narrativeOrder,
          mentionKey,
          anchorTicksById,
        ) === "after",
    );
    issues.push({
      kind: "knowledge_before_acquisition",
      mentionId: mention.mentionId,
      sceneId: mention.sceneId,
      characterId: mention.characterId,
      narrativeOrder: mention.narrativeOrder,
      subjectKind: mention.subjectKind,
      subjectId: mention.subjectId,
      surfaceForm: mention.surfaceForm,
      relatedEventId: laterAcquisition?.eventId ?? null,
      reason: `场景 ${mention.sceneId} 中「${mention.characterId}」在得知前提及「${mention.surfaceForm}」，须人工裁决`,
      suppressionKey: `knowledge-before:${mention.mentionId}:${mention.characterId}:${mention.subjectKind}:${mention.subjectId}`,
    });
  }

  return { issues, knownSubjectsAt, anchorTicksById, cyclicEventIds };
}
