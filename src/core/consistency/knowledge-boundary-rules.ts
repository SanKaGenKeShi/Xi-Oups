import {
  makeConsistencyIssue,
  type ConsistencyCheckInput,
  type ConsistencyIssue,
  type ConsistencyRule,
  type KnowledgeSubject,
} from "./rule-engine";

const KNOWLEDGE_BOUNDARY_RULE_ID = "f7.2.knowledge-boundary";

const SUBJECT_LABEL: Record<KnowledgeSubject, string> = {
  event: "事件",
  location: "地点",
  character: "人物",
};

function subjectKey(subjectKind: KnowledgeSubject, subjectId: string): string {
  return `${subjectKind}\u0000${subjectId}`;
}

export function effectiveKnowledgeAt(
  stateEvents: ConsistencyCheckInput["stateEvents"],
  characterId: string,
  narrativeOrder: number,
): Set<string> {
  const knownSubjects = new Set<string>();
  for (const event of stateEvents) {
    if (
      event.kind !== "knowledge" ||
      event.characterId !== characterId ||
      event.narrativeOrder > narrativeOrder
    ) {
      continue;
    }
    for (const learned of event.learnedSubjects) {
      knownSubjects.add(subjectKey(learned.subjectKind, learned.subjectId));
    }
    if (event.summary.length > 0 && event.learnedSubjects.length === 0) {
      knownSubjects.add(subjectKey("event", event.eventId));
    }
  }
  return knownSubjects;
}

export const knowledgeBoundaryRule: ConsistencyRule = {
  id: KNOWLEDGE_BOUNDARY_RULE_ID,
  title: "视点人物提及尚不知情的对象",
  defaultSeverity: "error",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const knownCharacterNames = new Map<string, string>();
    for (const character of input.characters) {
      knownCharacterNames.set(character.characterId, character.canonicalName);
    }

    const issues: ConsistencyIssue[] = [];
    const seenKeys = new Set<string>();
    for (const mention of input.viewpointMentions) {
      if (
        mention.subjectKind === "character" &&
        mention.subjectId === mention.viewpointCharacterId
      ) {
        continue;
      }
      const knownSubjects = effectiveKnowledgeAt(
        input.stateEvents,
        mention.viewpointCharacterId,
        mention.narrativeOrder,
      );
      if (knownSubjects.has(subjectKey(mention.subjectKind, mention.subjectId))) {
        continue;
      }
      const suppressionKey = `knowledge-boundary:${mention.viewpointCharacterId}:${mention.subjectKind}:${mention.subjectId}:${mention.sceneId}:${mention.narrativeOrder}`;
      if (seenKeys.has(suppressionKey)) {
        continue;
      }
      seenKeys.add(suppressionKey);

      const viewpointName =
        knownCharacterNames.get(mention.viewpointCharacterId) ?? mention.viewpointCharacterId;
      const subjectLabel = SUBJECT_LABEL[mention.subjectKind];
      issues.push(
        makeConsistencyIssue(
          {
            message: `场景 ${mention.sceneId} 以 ${viewpointName} 为视点，却提及尚未得知的${subjectLabel}「${mention.surfaceForm}」`,
          },
          KNOWLEDGE_BOUNDARY_RULE_ID,
          "error",
          this.title,
          mention.narrativeOrder,
          mention.sceneId,
          mention.viewpointCharacterId,
          suppressionKey,
          {
            subjectKind: mention.subjectKind,
            subjectId: mention.subjectId,
            surfaceForm: mention.surfaceForm,
            mentionId: mention.mentionId,
          },
        ),
      );
    }
    return issues;
  },
};
