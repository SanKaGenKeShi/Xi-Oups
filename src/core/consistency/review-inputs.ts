import { z } from "zod";
import { hardConsistencyRules } from "./hard-rules";
import { foreshadowConsistencyRules } from "./foreshadow-rules";
import { knowledgeBoundaryRule } from "./knowledge-boundary-rules";
import {
  CharacterStateEventSchema,
  ConsistencyCheckInputSchema,
  FuzzyTimeWindowSchema,
  ItemPossessionEventSchema,
  RulePolicySchema,
  runConsistencyRules,
  type ConsistencyCheckInput,
  type ConsistencyRule,
  type RulePolicy,
  type RuleSeverity,
  type SceneTimelineEntry,
} from "./rule-engine";
import { RuleSettingSchema } from "./rule-settings";

const REVIEW_SEVERITIES: readonly RuleSeverity[] = ["error", "warning", "info"];

export const ReviewSceneInputSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  timeWindow: FuzzyTimeWindowSchema.nullable().optional(),
});
export type ReviewSceneInput = z.infer<typeof ReviewSceneInputSchema>;

export const ReviewStructureNodeSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  timeWindow: FuzzyTimeWindowSchema.nullable().optional(),
  levelKind: z.enum(["act", "sequence", "scene", "branch"]),
  displayTitle: z.string().min(1),
  sceneFileRelativePath: z.string().nullable().default(null),
});
export type ReviewStructureNode = z.infer<typeof ReviewStructureNodeSchema>;

export const ReviewSceneTextSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  text: z.string(),
  viewpointCharacterId: z.string().nullable().default(null),
});
export type ReviewSceneText = z.infer<typeof ReviewSceneTextSchema>;

export const ReviewCharacterCardSchema = z.object({
  characterId: z.string().min(1),
  canonicalName: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
});
export type ReviewCharacterCard = z.infer<typeof ReviewCharacterCardSchema>;

export const ReviewScenarioKnowledgeSchema = z.object({
  mentionId: z.string().min(1),
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  viewpointCharacterId: z.string().min(1),
  subjectKind: z.enum(["event", "location", "character"]),
  subjectId: z.string().min(1),
  surfaceForm: z.string().min(1),
});
export type ReviewScenarioKnowledge = z.infer<typeof ReviewScenarioKnowledgeSchema>;

export const ReviewForeshadowAnchorSchema = z.object({
  sceneId: z.string().nullable().default(null),
  nodeId: z.string().nullable().default(null),
  narrativeOrder: z.number().int().nonnegative(),
  description: z.string().default(""),
});
export type ReviewForeshadowAnchor = z.infer<typeof ReviewForeshadowAnchorSchema>;

export const ReviewForeshadowInputSchema = z.object({
  foreshadowId: z.string().min(1),
  description: z.string().min(1),
  plantedAt: ReviewForeshadowAnchorSchema,
  expectedRecoveryAt: ReviewForeshadowAnchorSchema.nullable().default(null),
  actualRecoveryAt: ReviewForeshadowAnchorSchema.nullable().default(null),
  recoveryDescription: z.string().default(""),
  status: z.enum(["planted", "recovered", "abandoned"]).default("planted"),
  recoverySubjectIds: z.array(z.string().min(1)).default([]),
  contradictionSubjectIds: z.array(z.string().min(1)).default([]),
});
export type ReviewForeshadowInput = z.infer<typeof ReviewForeshadowInputSchema>;

export const ReviewCardBundleSchema = z.object({
  characters: z.array(ReviewCharacterCardSchema).default([]),
  stateEvents: z.array(CharacterStateEventSchema).default([]),
  possessionEvents: z.array(ItemPossessionEventSchema).default([]),
  viewpointMentions: z.array(ReviewScenarioKnowledgeSchema).default([]),
  knowledgeMentions: z.array(ReviewScenarioKnowledgeSchema).default([]),
  foreshadows: z.array(ReviewForeshadowInputSchema).default([]),
});
export type ReviewCardBundle = z.infer<typeof ReviewCardBundleSchema>;

export const ReviewBundleInputSchema = z.object({
  nodes: z.array(ReviewStructureNodeSchema).default([]),
  scenes: z.array(ReviewSceneTextSchema).default([]),
  cards: ReviewCardBundleSchema,
  policy: RulePolicySchema.optional(),
  settings: z.array(RuleSettingSchema).optional(),
  currentNarrativeOrder: z.number().int().nonnegative().nullable().default(null),
  maxUnresolvedNarrativePositions: z.number().int().nonnegative().nullable().default(null),
  rules: z.custom<readonly ConsistencyRule[]>().optional(),
});
export type ReviewBundleInput = z.infer<typeof ReviewBundleInputSchema>;

export const ReviewIssueSchema = z.object({
  ruleId: z.string().min(1),
  severity: z.enum(["error", "warning", "info"]),
  title: z.string().min(1),
  message: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  sceneId: z.string().nullable().default(null),
  characterId: z.string().nullable().default(null),
  suppressionKey: z.string().min(1),
  evidence: z.record(z.string(), z.string()).default({}),
});
export type ReviewIssue = z.infer<typeof ReviewIssueSchema>;

export interface ReviewIssueSummary {
  readonly issues: readonly ReviewIssue[];
  readonly issuesBySeverity: Readonly<Record<RuleSeverity, readonly ReviewIssue[]>>;
  readonly suppressionKeys: readonly string[];
  readonly scenes: readonly SceneTimelineEntry[];
}

const CJK_WORD = /[\u4e00-\u9fff]+|[A-Za-z0-9_]{2,}/g;
const SPEECH_LINE = /^[^:：\n]{1,24}[:：]/;

interface RegisteredTerm {
  readonly text: string;
  readonly characterId: string | undefined;
}

interface MentionIndex {
  readonly termsByLength: readonly (readonly RegisteredTerm[])[];
  readonly maxTermLength: number;
  readonly typoKeyToKnownName: ReadonlyMap<string, string>;
  readonly characterIdByKnownName: ReadonlyMap<string, string>;
}

function buildMentionIndex(
  characters: readonly ReviewCharacterCard[],
  knownSurfaceForms: readonly string[],
): MentionIndex {
  const nameToCharacter = new Map<string, string>();
  const namesByLength = new Map<number, string[]>();
  const registerName = (name: string, characterId: string): void => {
    nameToCharacter.set(name, characterId);
    const length = Array.from(name).length;
    if (length < 2 || length > 3) {
      return;
    }
    const bucket = namesByLength.get(length) ?? [];
    if (!bucket.includes(name)) {
      bucket.push(name);
    }
    namesByLength.set(length, bucket);
  };
  for (const character of characters) {
    registerName(character.canonicalName, character.characterId);
    for (const alias of character.aliases) {
      registerName(alias, character.characterId);
    }
  }

  const typoKeyToKnownName = new Map<string, string>();
  for (const [length, knownNames] of namesByLength) {
    for (const knownName of knownNames) {
      const chars = Array.from(knownName);
      for (let position = 0; position < length; position += 1) {
        const key = makeTypoKey(chars, position);
        if (!typoKeyToKnownName.has(key)) {
          typoKeyToKnownName.set(key, knownName);
        }
      }
    }
  }

  const termsByLength = new Map<number, RegisteredTerm[]>();
  const seenTerms = new Set<string>();
  let maxTermLength = 1;
  const registerTerm = (term: string): void => {
    if (seenTerms.has(term)) {
      return;
    }
    seenTerms.add(term);
    const length = Array.from(term).length;
    if (length < 2) {
      return;
    }
    maxTermLength = Math.max(maxTermLength, length);
    const bucket = termsByLength.get(length) ?? [];
    bucket.push({ text: term, characterId: nameToCharacter.get(term) });
    termsByLength.set(length, bucket);
  };
  for (const term of knownSurfaceForms) {
    registerTerm(term);
  }
  for (const character of characters) {
    registerTerm(character.canonicalName);
    for (const alias of character.aliases) {
      registerTerm(alias);
    }
  }

  const sortedBuckets = Array.from({ length: maxTermLength + 1 }, (_, length) =>
    (termsByLength.get(length) ?? []).sort((left, right) =>
      left.text < right.text ? -1 : left.text > right.text ? 1 : 0,
    ),
  );

  return {
    termsByLength: sortedBuckets,
    maxTermLength,
    typoKeyToKnownName,
    characterIdByKnownName: nameToCharacter,
  };
}

const TYPO_KEY_SEPARATOR = "\u0000";

function makeTypoKey(chars: readonly string[], wildcardPosition: number): string {
  return chars
    .map((character, position) => (position === wildcardPosition ? TYPO_KEY_SEPARATOR : character))
    .join(TYPO_KEY_SEPARATOR);
}

function findTypoMatch(
  index: MentionIndex,
  surfaceForm: string,
  nameLength: number,
): string | undefined {
  const chars = Array.from(surfaceForm);
  for (let position = 0; position < nameLength; position += 1) {
    const key = makeTypoKey(chars, position);
    const knownName = index.typoKeyToKnownName.get(key);
    if (knownName !== undefined && knownName !== surfaceForm) {
      const knownChars = Array.from(knownName);
      let differences = 0;
      for (let indexAt = 0; indexAt < nameLength; indexAt += 1) {
        if (chars[indexAt] !== knownChars[indexAt]) {
          differences += 1;
          if (differences > 1) {
            break;
          }
        }
      }
      if (differences === 1) {
        return knownName;
      }
    }
  }
  return undefined;
}

function collectSceneMentions(
  scene: ReviewSceneText,
  index: MentionIndex,
): Pick<ConsistencyCheckInput, "appearances" | "nameMentions"> {
  const appearances: ConsistencyCheckInput["appearances"] = [];
  const nameMentions: ConsistencyCheckInput["nameMentions"] = [];

  const lines = scene.text.split(/\r?\n/);
  let mentionIndex = 0;
  for (const line of lines) {
    const isDialogue = SPEECH_LINE.test(line.trim());
    const consumed = new Array<boolean>(line.length).fill(false);
    const foundCharacters = new Set<string>();

    for (let length = index.maxTermLength; length >= 2; length -= 1) {
      for (const term of index.termsByLength[length]) {
        let searchOffset = 0;
        while (searchOffset < line.length) {
          const matchOffset = line.indexOf(term.text, searchOffset);
          if (matchOffset < 0) {
            break;
          }
          const matchEnd = matchOffset + length;
          let overlaps = false;
          for (let position = matchOffset; position < matchEnd; position += 1) {
            if (consumed[position]) {
              overlaps = true;
              break;
            }
          }
          if (!overlaps) {
            for (let position = matchOffset; position < matchEnd; position += 1) {
              consumed[position] = true;
            }
            if (term.characterId !== undefined && !foundCharacters.has(term.characterId)) {
              foundCharacters.add(term.characterId);
              appearances.push({
                sceneId: scene.sceneId,
                narrativeOrder: scene.narrativeOrder,
                characterId: term.characterId,
                speaks: isDialogue,
                heldItemIds: [],
              });
            }
          }
          searchOffset = matchOffset + 1;
        }
      }
    }

    for (const match of line.matchAll(CJK_WORD)) {
      const surfaceForm = match[0];
      const tokenOffset = match.index ?? 0;
      let emittedTypo = false;

      for (let start = 0; start <= surfaceForm.length - 2; start += 1) {
        for (const nameLength of [2, 3]) {
          const candidateForm = surfaceForm.slice(start, start + nameLength);
          if (Array.from(candidateForm).length !== nameLength) {
            continue;
          }
          const matchingKnownName = findTypoMatch(index, candidateForm, nameLength);
          if (matchingKnownName === undefined || emittedTypo) {
            continue;
          }
          const candidateStart = tokenOffset + start;
          const alreadyConsumed = consumed
            .slice(candidateStart, candidateStart + nameLength)
            .every(Boolean);
          if (alreadyConsumed) {
            continue;
          }
          emittedTypo = true;
          mentionIndex += 1;
          nameMentions.push({
            mentionId: `${scene.sceneId}-mention-${mentionIndex}`,
            sceneId: scene.sceneId,
            narrativeOrder: scene.narrativeOrder,
            surfaceForm: candidateForm,
            boundCharacterId: index.characterIdByKnownName.get(matchingKnownName) ?? null,
          });
        }
      }

      const startOffset = tokenOffset;
      let consumedLength = 0;
      for (let position = startOffset; position < startOffset + surfaceForm.length; position += 1) {
        if (!consumed[position]) {
          break;
        }
        consumedLength += 1;
      }
      const residual = surfaceForm.slice(consumedLength);
      if (residual.length > 0) {
        mentionIndex += 1;
        nameMentions.push({
          mentionId: `${scene.sceneId}-mention-${mentionIndex}`,
          sceneId: scene.sceneId,
          narrativeOrder: scene.narrativeOrder,
          surfaceForm: residual,
          boundCharacterId: null,
        });
      }
    }
  }

  return { appearances, nameMentions };
}

/** 正文按场景逐条汇总成规则输入；角色与已登记事实不作为未知词误报。 */
export function buildConsistencyCheckInput(bundle: ReviewBundleInput): ConsistencyCheckInput {
  const parsed = ReviewBundleInputSchema.parse(bundle);
  const knownSurfaceForms = new Set<string>();
  for (const character of parsed.cards.characters) {
    knownSurfaceForms.add(character.characterId);
    for (const name of [character.canonicalName, ...character.aliases]) {
      knownSurfaceForms.add(name);
    }
  }
  for (const event of parsed.cards.stateEvents) {
    knownSurfaceForms.add(event.eventId);
    if (event.summary.length > 0) {
      knownSurfaceForms.add(event.summary);
    }
  }
  for (const possession of parsed.cards.possessionEvents) {
    knownSurfaceForms.add(possession.itemId);
    if (possession.holderId !== null) {
      knownSurfaceForms.add(possession.holderId);
    }
  }
  for (const foreshadow of parsed.cards.foreshadows) {
    knownSurfaceForms.add(foreshadow.foreshadowId);
    knownSurfaceForms.add(foreshadow.description);
  }
  for (const node of parsed.nodes) {
    if (node.levelKind === "scene" || node.sceneFileRelativePath !== null) {
      knownSurfaceForms.add(node.sceneId);
      knownSurfaceForms.add(node.displayTitle);
    }
  }
  for (const explicit of parsed.cards.viewpointMentions) {
    knownSurfaceForms.add(explicit.surfaceForm);
    knownSurfaceForms.add(explicit.subjectId);
  }

  const knownSubjectForms = new Set<string>([
    ...knownSurfaceForms,
    ...parsed.nodes.map((node) => node.displayTitle),
  ]);

  const appearances: ConsistencyCheckInput["appearances"] = [];
  const nameMentions: ConsistencyCheckInput["nameMentions"] = [];
  const viewpointMentions: ConsistencyCheckInput["viewpointMentions"] = [
    ...parsed.cards.viewpointMentions,
    ...parsed.cards.knowledgeMentions,
  ];

  for (const scene of parsed.scenes) {
    knownSubjectForms.add(scene.sceneId);
  }
  const mentionIndex = buildMentionIndex(parsed.cards.characters, [...knownSubjectForms]);
  for (const scene of parsed.scenes) {
    const derived = collectSceneMentions(scene, mentionIndex);
    appearances.push(...derived.appearances);
    nameMentions.push(...derived.nameMentions);
  }

  const scenes: SceneTimelineEntry[] = parsed.nodes
    .filter((node) => node.levelKind === "scene" || node.sceneFileRelativePath !== null)
    .map((node) => ({
      sceneId: node.sceneId,
      narrativeOrder: node.narrativeOrder,
      timeWindow: node.timeWindow ?? null,
    }));

  const foreshadows = parsed.cards.foreshadows.map((foreshadow) => ({
    ...foreshadow,
    plantedAt: {
      ...foreshadow.plantedAt,
      sceneId: foreshadow.plantedAt.sceneId ?? foreshadow.plantedAt.nodeId,
    },
    expectedRecoveryAt: foreshadow.expectedRecoveryAt
      ? {
          ...foreshadow.expectedRecoveryAt,
          sceneId: foreshadow.expectedRecoveryAt.sceneId ?? foreshadow.expectedRecoveryAt.nodeId,
        }
      : null,
    actualRecoveryAt: foreshadow.actualRecoveryAt
      ? {
          ...foreshadow.actualRecoveryAt,
          sceneId: foreshadow.actualRecoveryAt.sceneId ?? foreshadow.actualRecoveryAt.nodeId,
        }
      : null,
  }));

  return ConsistencyCheckInputSchema.parse({
    characters: parsed.cards.characters.map((character) => ({
      characterId: character.characterId,
      canonicalName: character.canonicalName,
      aliases: character.aliases,
    })),
    scenes,
    appearances,
    stateEvents: parsed.cards.stateEvents,
    possessionEvents: parsed.cards.possessionEvents,
    nameMentions,
    viewpointMentions,
    foreshadows,
    currentNarrativeOrder: parsed.currentNarrativeOrder,
    maxUnresolvedNarrativePositions: parsed.maxUnresolvedNarrativePositions,
  });
}

export function buildReviewIssueSummary(
  bundle: ReviewBundleInput,
  policy: RulePolicy | undefined = (bundle as { policy?: RulePolicy }).policy,
  settings: readonly import("./rule-settings").RuleSetting[] | undefined = (bundle as { settings?: readonly import("./rule-settings").RuleSetting[] }).settings,
): ReviewIssueSummary {
  const parsedPolicy = RulePolicySchema.parse(policy ?? {});
  const effectivePolicy: RulePolicy = settings === undefined
    ? parsedPolicy
    : {
        enabled: Object.fromEntries(settings.map((setting) => [setting.ruleId, setting.enabled])),
        severityOverrides: Object.fromEntries(
          settings.map((setting) => [setting.ruleId, setting.severity]),
        ),
        suppressedKeys: [...new Set([...parsedPolicy.suppressedKeys, ...settings.flatMap((setting) => setting.suppressedKeys)])],
      };
  const rules = bundle.rules ?? [
    ...hardConsistencyRules,
    knowledgeBoundaryRule,
    ...foreshadowConsistencyRules,
  ];
  const checkInput = buildConsistencyCheckInput(bundle);
  const issues = runConsistencyRules(rules, checkInput, effectivePolicy);

  const issuesBySeverity: Record<RuleSeverity, readonly ReviewIssue[]> = {
    error: issues.filter((issue) => issue.severity === "error"),
    warning: issues.filter((issue) => issue.severity === "warning"),
    info: issues.filter((issue) => issue.severity === "info"),
  };
  const suppressionKeys = [
    ...new Set([...effectivePolicy.suppressedKeys, ...issues.map((issue) => issue.suppressionKey)]),
  ];

  return {
    issues,
    issuesBySeverity,
    suppressionKeys,
    scenes: checkInput.scenes,
  };
}

export function reviewIssueCounts(summary: ReviewIssueSummary): Record<RuleSeverity, number> {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const severity of REVIEW_SEVERITIES) {
    counts[severity] = summary.issuesBySeverity[severity].length;
  }
  return counts;
}
