import {
  AutomationRuleSchema,
  validateAutomationRule,
  type AutomationRule,
} from '../../core/ai/automation-rule';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import {
  toStoredAutomationRule,
  type BatchAutomationRule,
} from '../../core/automation/batch-automation-rules';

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

/** 批量规则以独立严重级别审阅，仍由 stored 规则校验档位；绝不产出写真源执行许可。 */
export function inspectBatchAutomationRule(
  rule: BatchAutomationRule,
  currentLevel: AutonomyLevel,
): AutomationRuleValidationView {
  return inspectAutomationRule(toStoredAutomationRule(rule), currentLevel);
}

export function canEnableBatchAutomationRule(
  rule: BatchAutomationRule,
  currentLevel: AutonomyLevel,
): boolean {
  return rule.enabled && inspectBatchAutomationRule(rule, currentLevel).valid;
}
