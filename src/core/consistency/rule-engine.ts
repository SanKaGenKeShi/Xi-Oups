import { z } from "zod";

export const RuleSeveritySchema = z.enum(["error", "warning", "info"]);
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>;

export const RulePolicySchema = z.object({
  enabled: z.record(z.string(), z.boolean()).default({}),
  severityOverrides: z.record(z.string(), RuleSeveritySchema).default({}),
  suppressedKeys: z.array(z.string()).default([]),
});
export type RulePolicy = z.infer<typeof RulePolicySchema>;

export const ConsistencyIssueSchema = z.object({
  ruleId: z.string().min(1),
  severity: RuleSeveritySchema,
  title: z.string().min(1),
  message: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  sceneId: z.string().nullable().default(null),
  characterId: z.string().nullable().default(null),
  suppressionKey: z.string().min(1),
  evidence: z.record(z.string(), z.string()).default({}),
});
export type ConsistencyIssue = z.infer<typeof ConsistencyIssueSchema>;

export const CharacterIdentitySchema = z.object({
  characterId: z.string().min(1),
  canonicalName: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
});
export type CharacterIdentity = z.infer<typeof CharacterIdentitySchema>;

export const FuzzyTimeWindowSchema = z
  .object({
    startTick: z.number().int(),
    endTick: z.number().int(),
    precision: z.enum(["year", "season", "month", "day"]).default("day"),
  })
  .refine((window) => window.startTick <= window.endTick, {
    message: "startTick 不能大于 endTick",
    path: ["endTick"],
  });
export type FuzzyTimeWindow = z.infer<typeof FuzzyTimeWindowSchema>;

export const SceneTimelineEntrySchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  timeWindow: FuzzyTimeWindowSchema.nullable().default(null),
});
export type SceneTimelineEntry = z.infer<typeof SceneTimelineEntrySchema>;

export const SceneAppearanceSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  characterId: z.string().min(1),
  speaks: z.boolean().default(false),
  heldItemIds: z.array(z.string().min(1)).default([]),
});
export type SceneAppearance = z.infer<typeof SceneAppearanceSchema>;

export const NameMentionSchema = z.object({
  mentionId: z.string().min(1),
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  surfaceForm: z.string().min(1),
  boundCharacterId: z.string().nullable().default(null),
});
export type NameMention = z.infer<typeof NameMentionSchema>;

export const KnowledgeSubjectSchema = z.enum(["event", "location", "character"]);
export type KnowledgeSubject = z.infer<typeof KnowledgeSubjectSchema>;

export const CharacterStateEventSchema = z.object({
  eventId: z.string().min(1),
  characterId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  kind: z.enum(["death", "injury", "location", "identity", "faction", "relationship", "knowledge"]),
  summary: z.string().default(""),
  learnedSubjects: z
    .array(z.object({ subjectKind: KnowledgeSubjectSchema, subjectId: z.string().min(1) }))
    .default([]),
});
export type CharacterStateEvent = z.infer<typeof CharacterStateEventSchema>;

export const ViewpointMentionSchema = z.object({
  mentionId: z.string().min(1),
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  viewpointCharacterId: z.string().min(1),
  subjectKind: KnowledgeSubjectSchema,
  subjectId: z.string().min(1),
  surfaceForm: z.string().min(1),
});
export type ViewpointMention = z.infer<typeof ViewpointMentionSchema>;

export const ForeshadowAnchorSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  description: z.string().default(""),
});
export type ForeshadowAnchor = z.infer<typeof ForeshadowAnchorSchema>;

export const ForeshadowRecordSchema = z.object({
  foreshadowId: z.string().min(1),
  description: z.string().min(1),
  plantedAt: ForeshadowAnchorSchema,
  expectedRecoveryAt: ForeshadowAnchorSchema.nullable().default(null),
  actualRecoveryAt: ForeshadowAnchorSchema.nullable().default(null),
  recoveryDescription: z.string().default(""),
  status: z.enum(["planted", "recovered", "abandoned"]).default("planted"),
  recoverySubjectIds: z.array(z.string().min(1)).default([]),
  contradictionSubjectIds: z.array(z.string().min(1)).default([]),
});
export type ForeshadowRecord = z.infer<typeof ForeshadowRecordSchema>;

export const ItemPossessionEventSchema = z.object({
  eventId: z.string().min(1),
  itemId: z.string().min(1),
  holderId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
});
export type ItemPossessionEvent = z.infer<typeof ItemPossessionEventSchema>;

export const ConsistencyCheckInputSchema = z.object({
  characters: z.array(CharacterIdentitySchema).default([]),
  scenes: z.array(SceneTimelineEntrySchema).default([]),
  appearances: z.array(SceneAppearanceSchema).default([]),
  stateEvents: z.array(CharacterStateEventSchema).default([]),
  possessionEvents: z.array(ItemPossessionEventSchema).default([]),
  nameMentions: z.array(NameMentionSchema).default([]),
  viewpointMentions: z.array(ViewpointMentionSchema).default([]),
  foreshadows: z.array(ForeshadowRecordSchema).default([]),
  currentNarrativeOrder: z.number().int().nonnegative().nullable().default(null),
  maxUnresolvedNarrativePositions: z.number().int().nonnegative().nullable().default(null),
});
export type ConsistencyCheckInput = z.infer<typeof ConsistencyCheckInputSchema>;

export interface ConsistencyRule {
  readonly id: string;
  readonly title: string;
  readonly defaultSeverity: RuleSeverity;
  readonly evaluate: (input: ConsistencyCheckInput) => readonly ConsistencyIssue[];
}

const EMPTY_POLICY: RulePolicy = { enabled: {}, severityOverrides: {}, suppressedKeys: [] };

export function makeConsistencyIssue(
  partial: Omit<ConsistencyIssue, "ruleId" | "severity" | "title" | "suppressionKey" | "evidence" | "sceneId" | "characterId" | "narrativeOrder">,
  ruleId: string,
  defaultSeverity: RuleSeverity,
  title: string,
  narrativeOrder: number,
  sceneId: string | null,
  characterId: string | null,
  suppressionKey: string,
  evidence: Record<string, string>,
): ConsistencyIssue {
  return {
    ...partial,
    ruleId,
    severity: defaultSeverity,
    title,
    narrativeOrder,
    sceneId,
    characterId,
    suppressionKey,
    evidence,
  };
}

function compareIssues(left: ConsistencyIssue, right: ConsistencyIssue): number {
  if (left.narrativeOrder !== right.narrativeOrder) {
    return left.narrativeOrder - right.narrativeOrder;
  }
  if (left.ruleId !== right.ruleId) {
    return left.ruleId < right.ruleId ? -1 : 1;
  }
  return left.suppressionKey < right.suppressionKey ? -1 : left.suppressionKey > right.suppressionKey ? 1 : 0;
}

export function runConsistencyRules(
  rules: readonly ConsistencyRule[],
  input: ConsistencyCheckInput,
  policy: RulePolicy | { readonly settings: readonly import("./rule-settings").RuleSetting[] } = EMPTY_POLICY,
): ConsistencyIssue[] {
  const effectivePolicy: RulePolicy =
    "settings" in policy
      ? {
          enabled: Object.fromEntries(policy.settings.map((setting) => [setting.ruleId, setting.enabled])),
          severityOverrides: Object.fromEntries(
            policy.settings.map((setting) => [setting.ruleId, setting.severity]),
          ),
          suppressedKeys: [...new Set(policy.settings.flatMap((setting) => setting.suppressedKeys))],
        }
      : policy;
  const suppressedKeys = new Set(effectivePolicy.suppressedKeys ?? []);
  const issues: ConsistencyIssue[] = [];

  for (const rule of rules) {
    if (effectivePolicy.enabled?.[rule.id] === false) {
      continue;
    }
    const severity = effectivePolicy.severityOverrides?.[rule.id] ?? rule.defaultSeverity;
    for (const emitted of rule.evaluate(input)) {
      const issue: ConsistencyIssue = {
        ...emitted,
        ruleId: emitted.ruleId || rule.id,
        severity,
      };
      if (!suppressedKeys.has(issue.suppressionKey)) {
        issues.push(issue);
      }
    }
  }

  return issues.sort(compareIssues);
}
