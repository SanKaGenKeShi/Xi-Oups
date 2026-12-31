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

function editDistance(left: string, right: string): number {
  const leftChars = Array.from(left);
  const rightChars = Array.from(right);
  const distances: number[][] = Array.from({ length: leftChars.length + 1 }, () =>
    Array.from({ length: rightChars.length + 1 }, () => 0),
  );
  for (let row = 0; row <= leftChars.length; row += 1) {
    distances[row][0] = row;
  }
  for (let column = 0; column <= rightChars.length; column += 1) {
    distances[0][column] = column;
  }
  for (let row = 1; row <= leftChars.length; row += 1) {
    for (let column = 1; column <= rightChars.length; column += 1) {
      const substitutionCost = leftChars[row - 1] === rightChars[column - 1] ? 0 : 1;
      distances[row][column] = Math.min(
        distances[row - 1][column] + 1,
        distances[row][column - 1] + 1,
        distances[row - 1][column - 1] + substitutionCost,
      );
    }
  }
  return distances[leftChars.length][rightChars.length];
}

function collectSceneMentions(
  scene: ReviewSceneText,
  characters: readonly ReviewCharacterCard[],
  knownNames: readonly string[],
): Pick<ConsistencyCheckInput, "appearances" | "nameMentions"> {
  const appearances: ConsistencyCheckInput["appearances"] = [];
  const nameMentions: ConsistencyCheckInput["nameMentions"] = [];

  const nameToCharacter = new Map<string, string>();
  for (const character of characters) {
    for (const name of [character.canonicalName, ...character.aliases]) {
      nameToCharacter.set(name, character.characterId);
    }
  }
  const registeredTerms = [...knownNames].sort(
    (left, right) => Array.from(right).length - Array.from(left).length ||
    (left < right ? -1 : left > right ? 1 : 0),
  );

  const lines = scene.text.split(/\r?\n/);
  let mentionIndex = 0;
  for (const line of lines) {
    const isDialogue = SPEECH_LINE.test(line.trim());
    const consumed = new Array<boolean>(line.length).fill(false);
    const foundCharacters = new Set<string>();

    for (const term of registeredTerms) {
      let searchOffset = 0;
      while (searchOffset < line.length) {
        const matchOffset = line.indexOf(term, searchOffset);
        if (matchOffset < 0) {
          break;
        }
        const matchEnd = matchOffset + term.length;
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
          const boundCharacterId = nameToCharacter.get(term);
          if (boundCharacterId !== undefined && !foundCharacters.has(boundCharacterId)) {
            foundCharacters.add(boundCharacterId);
            appearances.push({
              sceneId: scene.sceneId,
              narrativeOrder: scene.narrativeOrder,
              characterId: boundCharacterId,
              speaks: isDialogue,
              heldItemIds: [],
            });
          }
        }
        searchOffset = matchOffset + 1;
      }
    }

    const knownNameList = Array.from(nameToCharacter.keys());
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
          const matchingKnownName = knownNameList.find(
            (knownName) => Array.from(knownName).length === nameLength,
          );
          if (matchingKnownName === undefined || candidateForm === matchingKnownName) {
            continue;
          }
          if (editDistance(candidateForm, matchingKnownName) !== 1) {
            continue;
          }
          const candidateStart = tokenOffset + start;
          const alreadyConsumed = consumed
            .slice(candidateStart, candidateStart + nameLength)
            .every(Boolean);
          if (alreadyConsumed || emittedTypo) {
            continue;
          }
          emittedTypo = true;
          mentionIndex += 1;
          nameMentions.push({
            mentionId: `${scene.sceneId}-mention-${mentionIndex}`,
            sceneId: scene.sceneId,
            narrativeOrder: scene.narrativeOrder,
            surfaceForm: candidateForm,
            boundCharacterId: nameToCharacter.get(matchingKnownName) ?? null,
          });
        }
      }

      const startOffset = tokenOffset;
      let consumedLength = 0;
      for (let index = startOffset; index < startOffset + surfaceForm.length; index += 1) {
        if (!consumed[index]) {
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
    knownSurfaceForms.add(scene.sceneId);
    const derived = collectSceneMentions(scene, parsed.cards.characters, [...knownSubjectForms]);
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

/** 所有 P0 审稿规则由此统一求值，供 App.tsx 直接生成 ReviewPanel 与 ConsistencyIssueList 所需数据。 */
export function buildReviewIssueSummary(
  bundle: ReviewBundleInput,
  policy: RulePolicy | undefined = (bundle as { policy?: RulePolicy }).policy,
): ReviewIssueSummary {
  const parsedPolicy = RulePolicySchema.parse(policy ?? {});
  const rules = bundle.rules ?? [
    ...hardConsistencyRules,
    knowledgeBoundaryRule,
    ...foreshadowConsistencyRules,
  ];
  const checkInput = buildConsistencyCheckInput(bundle);
  const issues = runConsistencyRules(rules, checkInput, parsedPolicy);

  const issuesBySeverity: Record<RuleSeverity, readonly ReviewIssue[]> = {
    error: issues.filter((issue) => issue.severity === "error"),
    warning: issues.filter((issue) => issue.severity === "warning"),
    info: issues.filter((issue) => issue.severity === "info"),
  };
  const suppressionKeys = [
    ...new Set([...parsedPolicy.suppressedKeys, ...issues.map((issue) => issue.suppressionKey)]),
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
