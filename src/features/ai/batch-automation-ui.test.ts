import { describe, expect, it } from 'vitest';
import {
  BatchAutomationRuleSchema,
  describeBatchAutomationRule,
  parseBatchAutomationRule,
  toStoredAutomationRule,
} from '../../core/automation/batch-automation-rules';
import {
  canEnableBatchAutomationRule,
  inspectBatchAutomationRule,
} from './automation-rule-ui';
import {
  AUTOMATION_ACTION_LABELS,
  AUTOMATION_SEVERITY_LABELS,
  createBatchRuleDraft,
  describeBatchRuleEditor,
  updateBatchRuleDraftField,
} from './batch-rule-editor-ui';
import {
  AUTOMATION_REVIEW_CATEGORY_LABELS,
  AUTOMATION_REVIEW_SEVERITY_LABELS,
  countBatchReviewQueueByCategory,
  filterBatchReviewQueueItems,
  summarizeBatchReviewQueue,
} from './batch-review-center-ui';
import type { AutomationReviewQueueItem } from '../../core/automation/batch-review-queue';

const sampleRule = parseBatchAutomationRule({
  ruleId: 'rule-沈砚状态',
  projectId: 'project-changan',
  displayName: '沈砚状态变更提醒',
  enabled: true,
  minAutonomyLevel: 'L3',
  triggerEventType: 'status_changed',
  triggerProjectId: 'project-changan',
  debounceMs: 500,
  severity: 'warning',
  taskSequence: [
    {
      stepId: 'step-consistency',
      kind: 'consistency_check',
      slotId: 'long-form-review',
      timeoutMs: 30000,
      retryLimit: 1,
    },
  ],
});

function makeReviewItem(overrides: Partial<AutomationReviewQueueItem>): AutomationReviewQueueItem {
  return {
    itemId: 'project-changan:rule-沈砚状态:event-01',
    category: 'automation_candidate',
    severity: 'info',
    ruleId: 'rule-沈砚状态',
    sourceEventType: 'status_changed',
    sourceEventId: 'event-01',
    actionKind: 'consistency_check',
    writesSourceOfTruth: false,
    requiresHumanConfirmation: true,
    reviewNote: '自动化候选（consistency_check）：须人工确认，不写真源',
    severityReason: '低风险自动动作候选',
    ...overrides,
  };
}

describe('F8.13 批量自动化规则编辑纯 UI 逻辑', () => {
  it('新建草稿包含触发条件、动作、启用开关与严重级别，且 L3 校验通过', () => {
    const draft = createBatchRuleDraft('E:/长安夜话/第一卷');
    expect(BatchAutomationRuleSchema.safeParse(draft).success).toBe(true);
    expect(draft.enabled).toBe(false);
    expect(draft.severity).toBe('info');
    expect(describeBatchRuleEditor(draft, 'L3').availableEvents).toContain('review_issue_raised');
    expect(describeBatchRuleEditor(draft, 'L3').availableActions).toContain('suggestion_draft');
    expect(describeBatchAutomationRule(draft, 'L3').valid).toBe(true);
    expect(describeBatchAutomationRule(draft, 'L1').valid).toBe(false);
  });

  it('更新严重级别与触发条件后仍映射到合法 stored 规则，绝不写真源', () => {
    const updated = updateBatchRuleDraftField(
      updateBatchRuleDraftField(sampleRule, 'severity', 'high'),
      'triggerEventType',
      'ai_accepted',
    );
    expect(updated.severity).toBe('high');
    expect(inspectBatchAutomationRule(updated, 'L3').valid).toBe(true);
    expect(canEnableBatchAutomationRule(updated, 'L3')).toBe(true);
    expect(canEnableBatchAutomationRule(updated, 'L0')).toBe(false);
    const stored = toStoredAutomationRule(updated);
    expect(stored.triggerEventType).toBe('suggestion_accepted');
    expect(AUTOMATION_SEVERITY_LABELS[updated.severity]).toBe('高危');
    expect(AUTOMATION_ACTION_LABELS.consistency_check).toBe('一致性检查');
  });
});

describe('F8.14 批量待办中心分类审阅纯 UI 逻辑', () => {
  const items = [
    makeReviewItem({}),
    makeReviewItem({
      itemId: 'project-changan:rule-沈砚状态:event-01:write-gate:card_write',
      category: 'write_gate',
      severity: 'high',
      actionKind: 'card_write',
      reviewNote: '写真源动作被拦截（card_write）：须人工确认，不自动改正文或卡片',
    }),
    makeReviewItem({
      itemId: 'project-changan:rule-沈砚状态:event-02',
      category: 'card_change',
      severity: 'warning',
      sourceEventType: 'card_updated',
      reviewNote: '卡片增量事实上报：须人工确认',
    }),
  ];

  it('按分类与严重级别筛选时写真源拦截优先，且全部要求人工确认', () => {
    const high = filterBatchReviewQueueItems(items, {
      category: 'all',
      severity: 'high',
      searchText: '',
    });
    expect(high).toHaveLength(1);
    expect(high[0].category).toBe('write_gate');
    const byCategory = filterBatchReviewQueueItems(items, {
      category: 'card_change',
      severity: 'all',
      searchText: '',
    });
    expect(byCategory.map((item) => item.category)).toEqual(['card_change']);
    expect(items.every((item) => !item.writesSourceOfTruth && item.requiresHumanConfirmation)).toBe(true);
  });

  it('分类计数与摘要统计真实反映全部待审条目', () => {
    const counts = countBatchReviewQueueByCategory(items);
    expect(counts.write_gate).toBe(1);
    expect(counts.card_change).toBe(1);
    expect(counts.automation_candidate).toBe(1);
    const summary = summarizeBatchReviewQueue(items);
    expect(summary.total).toBe(3);
    expect(summary.high).toBe(1);
    expect(AUTOMATION_REVIEW_CATEGORY_LABELS.write_gate).toBe('写真源拦截');
    expect(AUTOMATION_REVIEW_SEVERITY_LABELS.high).toBe('高危');
  });
});
