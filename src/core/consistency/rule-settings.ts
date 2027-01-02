import { z } from "zod";
import { foreshadowConsistencyRules } from "./foreshadow-rules";
import { hardConsistencyRules } from "./hard-rules";
import { knowledgeBoundaryRule } from "./knowledge-boundary-rules";
import {
  RuleSeveritySchema,
  type ConsistencyRule,
  type RulePolicy,
  type RuleSeverity,
} from "./rule-engine";

export const RuleSettingSchema = z.object({
  ruleId: z.string().min(1),
  title: z.string().min(1),
  enabled: z.boolean().default(true),
  severity: RuleSeveritySchema.default("warning"),
  suppressedKeys: z.array(z.string().min(1)).default([]),
});
export type RuleSetting = z.infer<typeof RuleSettingSchema>;

export const RuleSettingsSchema = z.array(RuleSettingSchema);
export type RuleSettings = z.infer<typeof RuleSettingsSchema>;

const REVIEW_RULES: readonly ConsistencyRule[] = [
  ...hardConsistencyRules,
  knowledgeBoundaryRule,
  ...foreshadowConsistencyRules,
];

export const ALL_CONSISTENCY_RULES: readonly ConsistencyRule[] = REVIEW_RULES;

/** 按规则声明顺序与默认严重级别生成初始配置；已保存配置在读取时按此基线补齐新规则。 */
export function defaultRuleSettings(
  rules: readonly ConsistencyRule[] = ALL_CONSISTENCY_RULES,
): RuleSettings {
  return rules.map((rule) => ({
    ruleId: rule.id,
    title: rule.title,
    enabled: true,
    severity: rule.defaultSeverity,
    suppressedKeys: [],
  }));
}

export function mergeRuleSettings(
  saved: readonly RuleSetting[],
  rules: readonly ConsistencyRule[] = ALL_CONSISTENCY_RULES,
): RuleSettings {
  const savedById = new Map(saved.map((setting) => [setting.ruleId, setting]));
  return rules.map((rule) => {
    const existing = savedById.get(rule.id);
    if (existing === undefined) {
      return {
        ruleId: rule.id,
        title: rule.title,
        enabled: true,
        severity: rule.defaultSeverity,
        suppressedKeys: [],
      };
    }
    return {
      ruleId: rule.id,
      title: existing.title.length > 0 ? existing.title : rule.title,
      enabled: existing.enabled,
      severity: existing.severity,
      suppressedKeys: [...new Set(existing.suppressedKeys)],
    };
  });
}

export function updateRuleSetting(
  settings: readonly RuleSetting[],
  ruleId: string,
  patch: Partial<Pick<RuleSetting, "enabled" | "severity">>,
): RuleSettings {
  return settings.map((setting) =>
    setting.ruleId === ruleId
      ? {
          ...setting,
          enabled: patch.enabled ?? setting.enabled,
          severity: patch.severity ?? setting.severity,
        }
      : setting,
  );
}

export function suppressRuleIssue(
  settings: readonly RuleSetting[],
  ruleId: string,
  suppressionKey: string,
): RuleSettings {
  return settings.map((setting) =>
    setting.ruleId === ruleId && !setting.suppressedKeys.includes(suppressionKey)
      ? { ...setting, suppressedKeys: [...setting.suppressedKeys, suppressionKey] }
      : setting,
  );
}

export function restoreRuleIssue(
  settings: readonly RuleSetting[],
  ruleId: string,
  suppressionKey: string,
): RuleSettings {
  return settings.map((setting) =>
    setting.ruleId === ruleId
      ? { ...setting, suppressedKeys: setting.suppressedKeys.filter((key) => key !== suppressionKey) }
      : setting,
  );
}

/** 把声明式规则配置折算为规则引擎的求值策略；未登记的规则沿用默认开关与严重级别。 */
export function ruleSettingsToPolicy(settings: readonly RuleSetting[]): RulePolicy {
  const enabled: Record<string, boolean> = {};
  const severityOverrides: Record<string, RuleSeverity> = {};
  const suppressedKeys: string[] = [];
  for (const setting of settings) {
    enabled[setting.ruleId] = setting.enabled;
    severityOverrides[setting.ruleId] = setting.severity;
    suppressedKeys.push(...setting.suppressedKeys);
  }
  return {
    enabled,
    severityOverrides,
    suppressedKeys: [...new Set(suppressedKeys)],
  };
}
