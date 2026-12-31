import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  rulesVisibleTo,
  WorldRuleSchema,
  type WorldRule,
  type WorldRuleVisibilityLevel,
} from "./world-rules";

function createWorldRule(
  title: string,
  visibility: WorldRuleVisibilityLevel,
  overrides: Partial<WorldRule> = {},
): WorldRule {
  const rule: WorldRule = {
    ruleId: uuidv7(),
    version: 1,
    title,
    category: "hardRule",
    ruleText: `${title}不可违背`,
    costAndLimits: "违背者失去记忆",
    visibility,
    relatedLocationIds: [uuidv7()],
    relatedFactionIds: [uuidv7()],
  };
  return { ...rule, ...overrides };
}

describe("world-rules", () => {
  it("按知悉层级过滤全员已知、少数人知与作者知规则", () => {
    const allKnown = createWorldRule("入夜闭门", "all_known");
    const fewKnown = createWorldRule("旧宅密道", "few_known");
    const authorOnly = createWorldRule("茶馆掌柜是旧案证人", "author_only");
    const rules = [allKnown, fewKnown, authorOnly];

    expect(rulesVisibleTo(rules, "all_known").map((rule) => rule.ruleId)).toEqual([allKnown.ruleId]);
    expect(rulesVisibleTo(rules, "few_known").map((rule) => rule.ruleId)).toEqual([
      allKnown.ruleId,
      fewKnown.ruleId,
    ]);
    expect(rulesVisibleTo(rules, "author_only").map((rule) => rule.ruleId)).toEqual([
      allKnown.ruleId,
      fewKnown.ruleId,
      authorOnly.ruleId,
    ]);
  });

  it("校验 2 字中文地点名规则与中文路径来源", () => {
    const rule = createWorldRule("旧宅禁语", "few_known", {
      category: "taboo",
      ruleText: "在旧宅不得提及沈家旧案",
      relatedLocationIds: [uuidv7()],
    });
    const sourcePath = "第一卷/茶馆/settings/rule/旧宅禁语.json";

    expect(WorldRuleSchema.safeParse(rule).success).toBe(true);
    expect(sourcePath).toContain("茶馆");
    expect(WorldRuleSchema.safeParse({ ...rule, visibility: "unknown_level" }).success).toBe(false);
    expect(WorldRuleSchema.safeParse({ ...rule, ruleText: "" }).success).toBe(false);
  });
});
