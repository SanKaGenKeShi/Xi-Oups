import { describe, expect, it } from "vitest";
import {
  ALL_CONSISTENCY_RULES,
  defaultRuleSettings,
  mergeRuleSettings,
  restoreRuleIssue,
  ruleSettingsToPolicy,
  suppressRuleIssue,
  updateRuleSetting,
} from "./rule-settings";
import { buildConsistencyCheckInput, buildReviewIssueSummary, type ReviewBundleInput } from "./review-inputs";
import { scanBookConsistency } from "./book-scan";
import { runConsistencyRules } from "./rule-engine";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const LIN_WAN = "01900000-0000-7000-8000-000000000102";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";

function chineseTwoCharBundle(): ReviewBundleInput {
  return {
    nodes: [
      { sceneId: SCENE_ONE, levelKind: "scene", displayTitle: "第一场·茶馆", narrativeOrder: 1, sceneFileRelativePath: "scenes/0001-茶馆.md" },
      { sceneId: SCENE_TWO, levelKind: "scene", displayTitle: "第二场·旧宅", narrativeOrder: 2, sceneFileRelativePath: "scenes/0002-旧宅.md" },
    ],
    scenes: [
      { sceneId: SCENE_ONE, narrativeOrder: 1, viewpointCharacterId: SHEN_YAN, text: "沈研端起茶杯，林晚推门进来。" },
      { sceneId: SCENE_TWO, narrativeOrder: 2, viewpointCharacterId: LIN_WAN, text: "林晚握着茶杯，沈砚却坐在椅上一动不动。" },
    ],
    cards: {
      characters: [
        { characterId: SHEN_YAN, canonicalName: "沈砚", aliases: ["沈先生"] },
        { characterId: LIN_WAN, canonicalName: "林晚", aliases: [] },
      ],
      stateEvents: [
        { eventId: "evt-death", characterId: SHEN_YAN, narrativeOrder: 1, kind: "death", summary: "沈砚身故", learnedSubjects: [] },
      ],
      possessionEvents: [
        { eventId: "evt-hold", itemId: "item-cup", holderId: LIN_WAN, narrativeOrder: 1 },
        { eventId: "evt-hold-conflict", itemId: "item-cup", holderId: SHEN_YAN, narrativeOrder: 1 },
      ],
      viewpointMentions: [],
      knowledgeMentions: [],
      foreshadows: [],
    },
    currentNarrativeOrder: 2,
    maxUnresolvedNarrativePositions: 3,
  };
}

describe("F7.1 规则声明式配置", () => {
  it("默认配置覆盖全部规则并保留每条规则的默认严重级别", () => {
    const settings = defaultRuleSettings();
    expect(settings.map((setting) => setting.ruleId)).toEqual(ALL_CONSISTENCY_RULES.map((rule) => rule.id));
    expect(settings.every((setting) => setting.enabled)).toBe(true);
    expect(settings.every((setting) => setting.suppressedKeys.length === 0)).toBe(true);
    const spelling = settings.find((setting) => setting.ruleId === "f7.1.name-alias-spelling");
    expect(spelling?.severity).toBe("warning");
  });

  it("旧配置与新增规则合并时按默认基线补齐且不丢失用户抑制键", () => {
    const merged = mergeRuleSettings([
      { ruleId: "f7.1.name-alias-spelling", title: "姓名拼写", enabled: false, severity: "info", suppressedKeys: ["name-spelling:沈研"] },
    ]);
    expect(merged).toHaveLength(ALL_CONSISTENCY_RULES.length);
    const spelling = merged.find((setting) => setting.ruleId === "f7.1.name-alias-spelling");
    expect(spelling?.enabled).toBe(false);
    expect(spelling?.severity).toBe("info");
    expect(spelling?.suppressedKeys).toEqual(["name-spelling:沈研"]);
    expect(merged.find((setting) => setting.ruleId === "f7.3.overdue-foreshadow")?.enabled).toBe(true);
  });

  it("中文 2 字人名与多规则叠加：开关、严重级别、抑制与恢复均按配置求值", () => {
    const input = buildConsistencyCheckInput(chineseTwoCharBundle());
    const baseline = runConsistencyRules(ALL_CONSISTENCY_RULES, input);
    expect(baseline.some((issue) => issue.ruleId === "f7.1.deceased-appearance" && issue.severity === "error")).toBe(true);
    expect(baseline.some((issue) => issue.ruleId === "f7.1.name-alias-spelling" && issue.message.includes("沈研"))).toBe(true);
    expect(baseline.some((issue) => issue.ruleId === "f7.1.item-possession-conflict")).toBe(true);

    const settings = defaultRuleSettings();
    const suppressedDeceased = baseline.find((issue) => issue.ruleId === "f7.1.deceased-appearance")!;
    let updated = suppressRuleIssue(settings, suppressedDeceased.ruleId, suppressedDeceased.suppressionKey);
    updated = updateRuleSetting(updated, "f7.1.name-alias-spelling", { severity: "info" });
    updated = updateRuleSetting(updated, "f7.1.item-possession-conflict", { enabled: false });

    const configured = runConsistencyRules(ALL_CONSISTENCY_RULES, input, { settings: updated });
    expect(configured.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(false);
    expect(configured.some((issue) => issue.ruleId === "f7.1.item-possession-conflict")).toBe(false);
    expect(configured.some((issue) => issue.ruleId === "f7.1.name-alias-spelling" && issue.severity === "info")).toBe(true);

    const restored = restoreRuleIssue(updated, suppressedDeceased.ruleId, suppressedDeceased.suppressionKey);
    const afterRestore = runConsistencyRules(ALL_CONSISTENCY_RULES, input, { settings: restored });
    expect(afterRestore.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(true);
    expect(ruleSettingsToPolicy(restored).suppressedKeys).toEqual([]);
  });

  it("实时汇总与全书 light/full 扫描共享同一份声明式配置", () => {
    const bundle = chineseTwoCharBundle();
    const deceasedKey = buildReviewIssueSummary(bundle).issues.find(
      (issue) => issue.ruleId === "f7.1.deceased-appearance",
    )!.suppressionKey;
    const settings = updateRuleSetting(
      suppressRuleIssue(defaultRuleSettings(), "f7.1.deceased-appearance", deceasedKey),
      "f7.1.item-possession-conflict",
      { enabled: false },
    );
    const summary = buildReviewIssueSummary(bundle, undefined, settings);
    const light = scanBookConsistency(bundle, { mode: "light", settings });
    const full = scanBookConsistency(bundle, { mode: "full", settings });

    expect(summary.issues.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(false);
    expect(summary.issues.some((issue) => issue.ruleId === "f7.1.item-possession-conflict")).toBe(false);
    expect(light.issues.some((issue) => issue.ruleId === "f7.1.item-possession-conflict")).toBe(false);
    expect(full.issues.some((issue) => issue.ruleId === "f7.1.item-possession-conflict")).toBe(false);
    expect(full.suppressionKeys).toContain(deceasedKey);
  });
});
