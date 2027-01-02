import {
  AUTOMATION_ACTIONS,
  BATCH_EVENT_LABELS,
  BatchAutomationRuleSchema,
  describeBatchAutomationRule,
  type AutomationSeverity,
  type BatchAutomationRule,
} from '../../core/automation/batch-automation-rules';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';

export const AUTOMATION_ACTION_LABELS: Readonly<Record<BatchAutomationRule['taskSequence'][number]['kind'], string>> = {
  consistency_check: '一致性检查',
  chapter_summary: '章节摘要',
  foreshadowing_update: '伏笔更新',
  card_fact_enrichment: '卡片增量事实上报',
  dialogue_voice_scoring: '对白口吻评分',
  suggestion_draft: '建议草稿',
};

export const AUTOMATION_SEVERITY_LABELS: Readonly<Record<AutomationSeverity, string>> = {
  info: '提示',
  warning: '警示',
  high: '高危',
};

export function createBatchRuleDraft(projectId: string): BatchAutomationRule {
  return BatchAutomationRuleSchema.parse({
    ruleId: 'draft-batch-rule',
    projectId,
    displayName: '新批量自动化规则',
    enabled: false,
    minAutonomyLevel: 'L2',
    triggerEventType: 'scene_saved',
    triggerProjectId: projectId,
    debounceMs: 500,
    severity: 'info',
    taskSequence: [
      {
        stepId: 'step-consistency-check',
        kind: 'consistency_check',
        slotId: 'long-form-review',
        timeoutMs: 30000,
        retryLimit: 1,
      },
    ],
  });
}

export function updateBatchRuleDraftField<Field extends keyof BatchAutomationRule>(
  rule: BatchAutomationRule,
  field: Field,
  value: BatchAutomationRule[Field],
): BatchAutomationRule {
  return BatchAutomationRuleSchema.parse({ ...rule, [field]: value });
}

export function describeBatchRuleEditor(
  rule: BatchAutomationRule,
  currentLevel: AutonomyLevel,
): {
  readonly valid: boolean;
  readonly reason: string | null;
  readonly eventLabel: string;
  readonly idempotencyKeyTemplate: string;
  readonly availableEvents: readonly (keyof typeof BATCH_EVENT_LABELS)[];
  readonly availableActions: readonly BatchAutomationRule['taskSequence'][number]['kind'][];
} {
  const description = describeBatchAutomationRule(rule, currentLevel);
  return {
    ...description,
    availableEvents: Object.keys(BATCH_EVENT_LABELS) as (keyof typeof BATCH_EVENT_LABELS)[],
    availableActions: AUTOMATION_ACTIONS,
  };
}
