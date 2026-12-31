import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const WorldRuleVisibilityLevelSchema = z.enum([
  "all_known",
  "few_known",
  "author_only",
]);
export type WorldRuleVisibilityLevel = z.infer<typeof WorldRuleVisibilityLevelSchema>;

export const WorldRuleCategorySchema = z.enum([
  "hardRule",
  "costAndLimit",
  "taboo",
  "other",
]);
export type WorldRuleCategory = z.infer<typeof WorldRuleCategorySchema>;

export const WorldRuleSchema = z.object({
  ruleId: StableIdSchema,
  version: z.number().int().positive(),
  title: NonEmptyTextSchema,
  category: WorldRuleCategorySchema,
  ruleText: NonEmptyTextSchema,
  costAndLimits: z.string().prefault(""),
  visibility: WorldRuleVisibilityLevelSchema,
  relatedLocationIds: z.array(StableIdSchema).prefault([]),
  relatedFactionIds: z.array(StableIdSchema).prefault([]),
});
export type WorldRule = z.infer<typeof WorldRuleSchema>;

// 「作者知」是作品内部无人知晓的元信息，不能泄露给作品内角色视角的装配结果。
const VISIBILITY_RANK: Readonly<Record<WorldRuleVisibilityLevel, number>> = {
  all_known: 0,
  few_known: 1,
  author_only: 2,
};

export function rulesVisibleTo(
  rules: readonly WorldRule[],
  level: WorldRuleVisibilityLevel,
): WorldRule[] {
  const maxRank = VISIBILITY_RANK[level];
  return rules.filter((rule) => VISIBILITY_RANK[rule.visibility] <= maxRank);
}
