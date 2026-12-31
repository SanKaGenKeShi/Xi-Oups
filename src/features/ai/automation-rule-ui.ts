import {
  AutomationRuleSchema,
  validateAutomationRule,
  type AutomationRule,
} from '../../core/ai/automation-rule';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';

export interface AutomationRuleValidationView {
  readonly valid: boolean;
  readonly reason: string | null;
  readonly schemaErrors: readonly string[];
  readonly meetsLevelThreshold: boolean;
}

export function inspectAutomationRule(
  rule: AutomationRule,
  currentLevel: AutonomyLevel,
): AutomationRuleValidationView {
  const parsed = AutomationRuleSchema.safeParse(rule);
  if (!parsed.success) {
    return {
      valid: false,
      reason: '自动化规则字段不符合 schema',
      schemaErrors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      meetsLevelThreshold: false,
    };
  }
  const decision = validateAutomationRule(parsed.data, currentLevel);
  return {
    valid: decision.valid,
    reason: decision.reason,
    schemaErrors: [],
    meetsLevelThreshold: decision.valid,
  };
}

/** 规则只声明触发条件与权限门槛；自动执行与否仍由当前自主度档位决定，绝不静默写入真源。 */
export function canEnableAutomationRule(
  rule: AutomationRule,
  currentLevel: AutonomyLevel,
): boolean {
  return rule.enabled && inspectAutomationRule(rule, currentLevel).valid;
}
