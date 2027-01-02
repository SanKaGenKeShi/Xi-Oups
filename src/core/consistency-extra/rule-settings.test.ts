import { describe, expect, it } from "vitest";
import {
  addSuppressedKeys,
  BUILTIN_RULE_CATALOG,
  buildRulePolicy,
  countRulesBySeverity,
  DEFAULT_RULE_SETTINGS_DOCUMENT,
  evaluateRuleSettings,
  removeSuppressedKeys,
  setRuleEnabled,
  setRuleSeverityOverride,
  sortRulesBySeverity,
} from "./rule-settings";

const SPELLING_RULE = "f7.1.name-alias-spelling";
const DECEASED_RULE = "f7.1.deceased-appearance";

describe("F7.1 规则开关与严重级别声明式配置", () => {
  it("默认全部启用并采用目录默认严重级别", () => {
    const settings = evaluateRuleSettings(DEFAULT_RULE_SETTINGS_DOCUMENT);
    expect(settings).toHaveLength(BUILTIN_RULE_CATALOG.length);
    expect(settings.every((setting) => setting.enabled && setting.severityOverride === null)).toBe(true);
    expect(settings.find((setting) => setting.ruleId === SPELLING_RULE)?.effectiveSeverity).toBe("warning");
    expect(settings.find((setting) => setting.ruleId === DECEASED_RULE)?.effectiveSeverity).toBe("error");
  });

  it("覆盖开关与严重级别后不影响目录默认值", () => {
    let document = setRuleEnabled(DEFAULT_RULE_SETTINGS_DOCUMENT, SPELLING_RULE, false);
    document = setRuleSeverityOverride(document, DECEASED_RULE, "warning");
    const settings = evaluateRuleSettings(document);
    expect(settings.find((setting) => setting.ruleId === SPELLING_RULE)?.enabled).toBe(false);
    expect(settings.find((setting) => setting.ruleId === DECEASED_RULE)?.effectiveSeverity).toBe("warning");
    expect(BUILTIN_RULE_CATALOG.find((rule) => rule.id === DECEASED_RULE)?.defaultSeverity).toBe("error");
    expect(buildRulePolicy(document)).toEqual({
      enabled: { [SPELLING_RULE]: false },
      severityOverrides: { [DECEASED_RULE]: "warning" },
      suppressedKeys: [],
    });
  });

  it("清除严重级别覆盖后回到默认级别，抑制键与规则开关互不干扰", () => {
    let document = setRuleSeverityOverride(DEFAULT_RULE_SETTINGS_DOCUMENT, SPELLING_RULE, "error");
    document = setRuleSeverityOverride(document, SPELLING_RULE, null);
    document = addSuppressedKeys(document, ["scene-1:rule:1", "scene-1:rule:1"]);
    expect(document.suppressedKeys).toEqual(["scene-1:rule:1"]);
    expect(evaluateRuleSettings(document).find((setting) => setting.ruleId === SPELLING_RULE)?.effectiveSeverity)
      .toBe("warning");
    document = removeSuppressedKeys(document, ["scene-1:rule:1"]);
    expect(document.suppressedKeys).toEqual([]);
  });

  it("按严重级别排序且仅统计启用规则", () => {
    let document = setRuleSeverityOverride(DEFAULT_RULE_SETTINGS_DOCUMENT, SPELLING_RULE, "error");
    document = setRuleEnabled(document, DECEASED_RULE, false);
    const settings = evaluateRuleSettings(document);
    const sorted = sortRulesBySeverity(settings);
    expect(sorted[0].effectiveSeverity).toBe("error");
    expect(sorted[sorted.length - 1].effectiveSeverity).toBe("warning");
    expect(countRulesBySeverity(settings)).toEqual({ error: 5, warning: 1, info: 0 });
  });
});
