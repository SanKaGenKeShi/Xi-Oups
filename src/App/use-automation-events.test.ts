import { describe, expect, it } from 'vitest';
import { evaluateAutomationEvent } from './use-automation-events';
import { createAutomationTriggerState } from '../core/automation/automation-runtime';
import { AutomationRuleSchema, type AutomationRule } from '../core/ai/automation-rule';
import type { WorkspaceProject } from './shared';
import type { ReviewQueueItem } from '../features/interaction/review-queue';
import type { WorkspaceStore } from '../features/app-state/workspace-store';

function makeDeps(
  automationRules: readonly AutomationRule[],
  autonomyLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'L4',
  project: WorkspaceProject | null = { projectId: 'project-changan' } as WorkspaceProject,
) {
  const projectRef = { current: project };
  const automationStateRef = { current: createAutomationTriggerState() };
  const queueItems: ReviewQueueItem[] = [];
  const statusTexts: (string | null)[] = [];
  return {
    deps: {
      projectRef,
      automationRules,
      automationStateRef,
      workspaceStore: { autonomyLevel } as WorkspaceStore,
      setAutomationQueueItems: (value: readonly ReviewQueueItem[] | ((previous: readonly ReviewQueueItem[]) => readonly ReviewQueueItem[])) => {
        const next = typeof value === 'function' ? value(queueItems) : value;
        queueItems.splice(0, queueItems.length, ...next);
      },
      setSlotStatusText: (value: string | null | ((previous: string | null) => string | null)) => {
        statusTexts.push(typeof value === 'function' ? value(null) : (value ?? ''));
      },
    },
    automationStateRef,
    queueItems,
    statusTexts,
  };
}

const chapterRule = AutomationRuleSchema.parse({
  ruleId: 'rule-沈砚完稿',
  projectId: 'project-changan',
  displayName: '沈砚完稿检查',
  enabled: true,
  minAutonomyLevel: 'L3',
  triggerEventType: 'chapter_completed',
  triggerProjectId: 'project-changan',
  debounceMs: 500,
  taskSequence: [
    {
      stepId: 'step-consistency',
      kind: 'consistency_check',
      slotId: 'long-form-review',
      timeoutMs: 30000,
      retryLimit: 2,
    },
  ],
});

describe('自动化事件 hook 规则求值', () => {
  it('L3 档位按已保存规则求值，候选只进待确认队列且写真源动作被拦截', () => {
    const harness = makeDeps([chapterRule], 'L3');
    evaluateAutomationEvent(harness.deps, 'chapter_completed', 1000, 'event-沈砚-01');
    evaluateAutomationEvent(harness.deps, 'chapter_completed', 1000 + chapterRule.debounceMs, 'event-沈砚-01');

    expect(harness.queueItems).toEqual([
      expect.objectContaining({
        itemId: 'project-changan:rule-沈砚完稿:event-沈砚-01:write-gate:card_write',
        riskLevel: 'high',
        reviewNote: expect.stringContaining('写真源动作被拦截（card_write）'),
      }),
      expect.objectContaining({
        itemId: 'project-changan:rule-沈砚完稿:event-沈砚-01:write-gate:manuscript_write',
        riskLevel: 'high',
        reviewNote: expect.stringContaining('写真源动作被拦截（manuscript_write）'),
      }),
      expect.objectContaining({
        itemId: 'project-changan:rule-沈砚完稿:event-沈砚-01',
        riskLevel: 'low',
        reviewNote: expect.stringContaining('自动化候选（consistency_check）：须人工确认，不写真源'),
      }),
    ]);
    expect(harness.statusTexts).toEqual(['自动化有 2 项写真源动作被拦截，须人工裁决']);
    expect(harness.automationStateRef.current.seenIdempotencyKeys).toEqual([
      'project-changan:rule-沈砚完稿:event-沈砚-01',
    ]);
    expect(harness.automationStateRef.current.seenRecordedAtMs).toEqual({
      'project-changan:rule-沈砚完稿:event-沈砚-01': 1500,
    });
  });

  it('L0 档位不触发自动化规则，不产生候选或拦截提示', () => {
    const harness = makeDeps([chapterRule], 'L0');
    evaluateAutomationEvent(harness.deps, 'chapter_completed', 1000, 'event-l0-01');
    evaluateAutomationEvent(harness.deps, 'chapter_completed', 2000, 'event-l0-02');

    expect(harness.queueItems).toEqual([]);
    expect(harness.statusTexts).toEqual([]);
    expect(harness.automationStateRef.current.seenIdempotencyKeys).toEqual([]);
  });

  it('去抖窗后按持久化状态触发，同事件重复投递不重复入队', () => {
    const harness = makeDeps([chapterRule], 'L3');
    evaluateAutomationEvent(harness.deps, 'chapter_completed', 1000, 'event-沈砚-02');
    expect(harness.queueItems).toEqual([]);
    expect(harness.automationStateRef.current.pendingDebounceByKey).toEqual({
      'project-changan:rule-沈砚完稿:event-沈砚-02': 1000,
    });

    evaluateAutomationEvent(harness.deps, 'chapter_completed', 2000, 'event-沈砚-02');
    expect(harness.queueItems).toHaveLength(3);
    expect(harness.automationStateRef.current.pendingDebounceByKey).toEqual({});

    evaluateAutomationEvent(harness.deps, 'chapter_completed', 3000, 'event-沈砚-02');
    expect(harness.queueItems).toHaveLength(3);
  });
});
