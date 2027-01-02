import { z } from "zod";
import { RuleSeveritySchema, type RulePolicy, type RuleSeverity } from "../consistency";

export const RuleSettingSchema = z.strictObject({
  ruleId: z.string().min(1),
  title: z.string().min(1),
  defaultSeverity: RuleSeveritySchema,
  enabled: z.boolean(),
  severityOverride: RuleSeveritySchema.nullable(),
  effectiveSeverity: RuleSeveritySchema,
  locked: z.literal(true),
});
export type RuleSetting = z.infer<typeof RuleSettingSchema>;

export const RuleSettingsDocumentSchema = z.strictObject({
  version: z.literal(1),
  enabled: z.record(z.string(), z.boolean()).default({}),
  severityOverrides: z.record(z.string(), RuleSeveritySchema).default({}),
  suppressedKeys: z.array(z.string().min(1)).default([]),
});
export type RuleSettingsDocument = z.infer<typeof RuleSettingsDocumentSchema>;

export const SEVERITY_ORDER: Readonly<Record<RuleSeverity, number>> = {
  error: 3,
  warning: 2,
  info: 1,
};

export interface ConsistencyRuleDescriptor {
  readonly id: string;
  readonly title: string;
  readonly defaultSeverity: RuleSeverity;
}

export const BUILTIN_RULE_CATALOG: readonly ConsistencyRuleDescriptor[] = [
  { id: "f7.1.name-alias-spelling", title: "姓名与别名拼写", defaultSeverity: "warning" },
  { id: "f7.1.deceased-appearance", title: "已故人物出场", defaultSeverity: "error" },
  { id: "f7.1.time-inversion", title: "时间倒错", defaultSeverity: "error" },
  { id: "f7.1.item-possession-conflict", title: "物品持有冲突", defaultSeverity: "error" },
  { id: "f7.2.knowledge-boundary", title: "视角知识边界", defaultSeverity: "error" },
  { id: "f7.3.overdue-foreshadow", title: "伏笔超时未回收", defaultSeverity: "warning" },
  { id: "f7.3.recovery-contradiction", title: "伏笔回收矛盾", defaultSeverity: "error" },
];

export const DEFAULT_RULE_SETTINGS_DOCUMENT: RuleSettingsDocument = {
  version: 1,
  enabled: {},
  severityOverrides: {},
  suppressedKeys: [],
};

/** 声明式配置只求值已知规则；缺失项回落到目录默认开关与严重级别，抑制键不改变规则开关。 */
export function evaluateRuleSettings(
  document: RuleSettingsDocument,
  catalog: readonly ConsistencyRuleDescriptor[] = BUILTIN_RULE_CATALOG,
): readonly RuleSetting[] {
  const validated = RuleSettingsDocumentSchema.parse(document);
  return catalog.map((rule) => {
    const enabled = validated.enabled[rule.id] ?? true;
    const severityOverride = validated.severityOverrides[rule.id] ?? null;
    return RuleSettingSchema.parse({
      ruleId: rule.id,
      title: rule.title,
      defaultSeverity: rule.defaultSeverity,
      enabled,
      severityOverride,
      effectiveSeverity: severityOverride ?? rule.defaultSeverity,
      locked: true,
    });
  });
}

export function buildRulePolicy(
  document: RuleSettingsDocument,
): RulePolicy {
  const validated = RuleSettingsDocumentSchema.parse(document);
  return {
    enabled: { ...validated.enabled },
    severityOverrides: { ...validated.severityOverrides },
    suppressedKeys: [...validated.suppressedKeys],
  };
}

export function setRuleEnabled(
  document: RuleSettingsDocument,
  ruleId: string,
  enabled: boolean,
): RuleSettingsDocument {
  const validated = RuleSettingsDocumentSchema.parse(document);
  return RuleSettingsDocumentSchema.parse({
    ...validated,
    enabled: { ...validated.enabled, [ruleId]: enabled },
  });
}

export function setRuleSeverityOverride(
  document: RuleSettingsDocument,
  ruleId: string,
  severityOverride: RuleSeverity | null,
): RuleSettingsDocument {
  const validated = RuleSettingsDocumentSchema.parse(document);
  const nextOverrides = { ...validated.severityOverrides };
  if (severityOverride === null) {
    delete nextOverrides[ruleId];
  } else {
    nextOverrides[ruleId] = severityOverride;
  }
  return RuleSettingsDocumentSchema.parse({
    ...validated,
    severityOverrides: nextOverrides,
  });
}

export function addSuppressedKeys(
  document: RuleSettingsDocument,
  keys: readonly string[],
): RuleSettingsDocument {
  const validated = RuleSettingsDocumentSchema.parse(document);
  return RuleSettingsDocumentSchema.parse({
    ...validated,
    suppressedKeys: [...new Set([...validated.suppressedKeys, ...keys])],
  });
}

export function removeSuppressedKeys(
  document: RuleSettingsDocument,
  keys: readonly string[],
): RuleSettingsDocument {
  const validated = RuleSettingsDocumentSchema.parse(document);
  const removalSet = new Set(keys);
  return RuleSettingsDocumentSchema.parse({
    ...validated,
    suppressedKeys: validated.suppressedKeys.filter((key) => !removalSet.has(key)),
  });
}

export function countRulesBySeverity(
  settings: readonly RuleSetting[],
): Readonly<Record<RuleSeverity, number>> {
  const counts: Record<RuleSeverity, number> = { error: 0, warning: 0, info: 0 };
  for (const setting of settings) {
    if (setting.enabled) {
      counts[setting.effectiveSeverity] += 1;
    }
  }
  return counts;
}

export function sortRulesBySeverity(
  settings: readonly RuleSetting[],
): readonly RuleSetting[] {
  return [...settings].sort((left, right) =>
    SEVERITY_ORDER[right.effectiveSeverity] - SEVERITY_ORDER[left.effectiveSeverity] ||
    left.ruleId.localeCompare(right.ruleId),
  );
}
