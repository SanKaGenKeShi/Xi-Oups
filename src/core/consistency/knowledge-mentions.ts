import { z } from "zod";
import { effectiveKnowledgeAt } from "./knowledge-boundary-rules";
import { ReviewScenarioKnowledgeSchema, type ReviewSceneText } from "./review-inputs";
import {
  CharacterStateEventSchema,
  KnowledgeSubjectSchema,
  type CharacterStateEvent,
} from "./rule-engine";

export const KnowledgeSubjectEntrySchema = z.object({
  subjectId: z.string().min(1),
  subjectKind: KnowledgeSubjectSchema,
  surfaceForms: z.array(z.string().min(1)).default([]),
});
export type KnowledgeSubjectEntry = z.input<typeof KnowledgeSubjectEntrySchema>;

export const KnowledgeMentionDerivationInputSchema = z.object({
  scenes: z.array(
    z.object({
      sceneId: z.string().min(1),
      narrativeOrder: z.number().int().nonnegative(),
      text: z.string(),
      viewpointCharacterId: z.string().nullable().default(null),
    }),
  ),
  stateEvents: z.array(CharacterStateEventSchema).default([]),
  catalog: z.array(KnowledgeSubjectEntrySchema).default([]),
  characters: z
    .array(
      z.object({
        characterId: z.string().min(1),
        canonicalName: z.string().min(1),
        aliases: z.array(z.string().min(1)).default([]),
      }),
    )
    .default([]),
});
export type KnowledgeMentionDerivationInput = z.input<
  typeof KnowledgeMentionDerivationInputSchema
>;

export const KnowledgeAcquisitionEntrySchema = z.object({
  eventId: z.string().min(1),
  characterId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  learnedSubjects: z.array(
    z.object({
      subjectKind: KnowledgeSubjectSchema,
      subjectId: z.string().min(1),
    }),
  ),
  summary: z.string(),
});
export type KnowledgeAcquisitionEntry = z.infer<typeof KnowledgeAcquisitionEntrySchema>;

export const KnowledgeMentionObservationSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  viewpointCharacterId: z.string().min(1),
  subjectKind: KnowledgeSubjectSchema,
  subjectId: z.string().min(1),
  surfaceForm: z.string().min(1),
  isKnown: z.boolean(),
});
export type KnowledgeMentionObservation = z.infer<typeof KnowledgeMentionObservationSchema>;

export const KnowledgeMentionReportSchema = z.object({
  knowledgeMentions: z.array(ReviewScenarioKnowledgeSchema),
  observations: z.array(KnowledgeMentionObservationSchema),
  acquisitionTimeline: z.array(KnowledgeAcquisitionEntrySchema),
});
export type KnowledgeMentionReport = z.infer<typeof KnowledgeMentionReportSchema>;

interface SurfaceFormTarget {
  subjectKind: z.infer<typeof KnowledgeSubjectSchema>;
  subjectId: string;
  surfaceForm: string;
}

function subjectKey(subjectKind: z.infer<typeof KnowledgeSubjectSchema>, subjectId: string): string {
  return `${subjectKind}\u0000${subjectId}`;
}

/** 只暴露正文可匹配的表层写法；角色卡与知识事件本身也构成可推导的指称来源。 */
export function buildKnowledgeSubjectCatalog(
  input: Pick<KnowledgeMentionDerivationInput, "catalog" | "characters" | "stateEvents">,
): KnowledgeSubjectEntry[] {
  const byKey = new Map<string, KnowledgeSubjectEntry>();
  const add = (entry: KnowledgeSubjectEntry): void => {
    const key = subjectKey(entry.subjectKind, entry.subjectId);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        subjectId: entry.subjectId,
        subjectKind: entry.subjectKind,
        surfaceForms: [...new Set(entry.surfaceForms ?? [])],
      });
      return;
    }
    existing.surfaceForms = [
      ...new Set([...(existing.surfaceForms ?? []), ...(entry.surfaceForms ?? [])]),
    ];
  };

  for (const entry of input.catalog ?? []) {
    add(entry);
  }
  for (const character of input.characters ?? []) {
    add({
      subjectId: character.characterId,
      subjectKind: "character",
      surfaceForms: [character.canonicalName, ...(character.aliases?.length ? character.aliases : [])],
    });
  }
  for (const event of (input.stateEvents ?? []).map((entry) =>
    CharacterStateEventSchema.parse(entry),
  )) {
    if (event.kind !== "knowledge") {
      continue;
    }
    for (const learned of event.learnedSubjects) {
      add({
        subjectId: learned.subjectId,
        subjectKind: learned.subjectKind,
        surfaceForms: [learned.subjectId],
      });
    }
    if (event.summary.length > 0 && event.learnedSubjects.length === 0) {
      add({
        subjectId: event.eventId,
        subjectKind: "event",
        surfaceForms: [event.summary],
      });
    }
  }
  return [...byKey.values()];
}

export function buildKnowledgeAcquisitionTimeline(
  stateEvents: readonly CharacterStateEvent[],
): KnowledgeAcquisitionEntry[] {
  return stateEvents
    .filter((event) => event.kind === "knowledge")
    .map((event) => ({
      eventId: event.eventId,
      characterId: event.characterId,
      narrativeOrder: event.narrativeOrder,
      learnedSubjects: event.learnedSubjects.map((learned) => ({
        subjectKind: learned.subjectKind,
        subjectId: learned.subjectId,
      })),
      summary: event.summary,
    }))
    .sort(
      (left, right) =>
        left.narrativeOrder - right.narrativeOrder ||
        (left.eventId < right.eventId ? -1 : left.eventId > right.eventId ? 1 : 0),
    );
}

/**
 * 只把「视点人物在该叙事位置尚不知情」的正文指称写入 knowledgeMentions，
 * 使其可直接交给 review-inputs.ts 消费；已知指称留在 observations 供审计，不触发误报。
 */
export function deriveKnowledgeMentions(
  input: KnowledgeMentionDerivationInput,
): KnowledgeMentionReport {
  const parsed = KnowledgeMentionDerivationInputSchema.parse(input);
  const normalizedStateEvents = parsed.stateEvents.map((event) =>
    CharacterStateEventSchema.parse(event),
  );
  const catalogEntries = buildKnowledgeSubjectCatalog({
    ...parsed,
    stateEvents: normalizedStateEvents,
  });
  const surfaceTargets: SurfaceFormTarget[] = catalogEntries.flatMap((entry) =>
    (entry.surfaceForms ?? []).map((surfaceForm) => ({
      subjectKind: entry.subjectKind,
      subjectId: entry.subjectId,
      surfaceForm,
    })),
  );
  surfaceTargets.sort(
    (left, right) =>
      Array.from(right.surfaceForm).length - Array.from(left.surfaceForm).length ||
      (left.surfaceForm < right.surfaceForm ? -1 : left.surfaceForm > right.surfaceForm ? 1 : 0),
  );

  const knowledgeMentions: z.infer<typeof ReviewScenarioKnowledgeSchema>[] = [];
  const observations: KnowledgeMentionObservation[] = [];
  const emittedKeys = new Set<string>();

  for (const scene of parsed.scenes as readonly ReviewSceneText[]) {
    const viewpointCharacterId = scene.viewpointCharacterId;
    if (viewpointCharacterId === null) {
      continue;
    }
    const knownSubjects = effectiveKnowledgeAt(
      normalizedStateEvents,
      viewpointCharacterId,
      scene.narrativeOrder,
    );

    for (const line of scene.text.split(/\r?\n/)) {
      const consumed = new Array<boolean>(line.length).fill(false);
      for (const target of surfaceTargets) {
        let searchOffset = 0;
        while (searchOffset < line.length) {
          const matchOffset = line.indexOf(target.surfaceForm, searchOffset);
          if (matchOffset < 0) {
            break;
          }
          const matchEnd = matchOffset + target.surfaceForm.length;
          let overlaps = false;
          for (let index = matchOffset; index < matchEnd; index += 1) {
            if (consumed[index]) {
              overlaps = true;
              break;
            }
          }
          if (!overlaps) {
            for (let index = matchOffset; index < matchEnd; index += 1) {
              consumed[index] = true;
            }
            if (
              target.subjectKind === "character" &&
              target.subjectId === viewpointCharacterId
            ) {
              searchOffset = matchOffset + 1;
              continue;
            }
            const isKnown = knownSubjects.has(
              subjectKey(target.subjectKind, target.subjectId),
            );
            const observationKey = `${scene.sceneId}\u0000${viewpointCharacterId}\u0000${target.subjectKind}\u0000${target.subjectId}`;
            if (!emittedKeys.has(observationKey)) {
              emittedKeys.add(observationKey);
              observations.push({
                sceneId: scene.sceneId,
                narrativeOrder: scene.narrativeOrder,
                viewpointCharacterId,
                subjectKind: target.subjectKind,
                subjectId: target.subjectId,
                surfaceForm: target.surfaceForm,
                isKnown,
              });
              if (!isKnown) {
                knowledgeMentions.push({
                  mentionId: `${scene.sceneId}-knowledge-${knowledgeMentions.length + 1}`,
                  sceneId: scene.sceneId,
                  narrativeOrder: scene.narrativeOrder,
                  viewpointCharacterId,
                  subjectKind: target.subjectKind,
                  subjectId: target.subjectId,
                  surfaceForm: target.surfaceForm,
                });
              }
            }
          }
          searchOffset = matchOffset + 1;
        }
      }
    }
  }

  return KnowledgeMentionReportSchema.parse({
    knowledgeMentions,
    observations,
    acquisitionTimeline: buildKnowledgeAcquisitionTimeline(normalizedStateEvents),
  });
}
