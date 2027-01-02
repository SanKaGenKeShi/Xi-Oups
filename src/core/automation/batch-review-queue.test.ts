import { describe, expect, it } from "vitest";
import {
  AUTOMATION_REVIEW_CATEGORIES,
  AUTOMATION_REVIEW_SEVERITIES,
  buildAutomationReviewQueueItems,
  compareAutomationReviewSeverity,
  describeAutomationWriteGateCategory,
  groupAutomationReviewQueueItems,
} from "./batch-review-queue";
import { BatchAutomationEventTypeSchema, evaluateEventTriggerRuntime } from "./event-trigger-runtime";
import { evaluateAutomationTrigger, createAutomationTriggerState } from "./automation-runtime";
import type { BatchAutomationRule } from "./batch-automation-rules";
import { isBatchAutomationEventType, parseBatchAutomationRule, toStoredAutomationRule } from "./batch-automation-rules";

function makeRule(eventType: string, ruleId = "rule-沈砚"): BatchAutomationRule {
  const triggerEventType = isBatchAutomationEventType(eventType)
    ? eventType
    : 'scene_saved';
  return parseBatchAutomationRule({
    ruleId,
    projectId: "project-changan",
    displayName: `沈砚事件 ${eventType}`,
    enabled: true,
    minAutonomyLevel: "L3",
    triggerEventType,
    triggerProjectId: "project-changan",
    debounceMs: 500,
    severity: "warning",
    taskSequence: [
      {
        stepId: "step-consistency",
        kind: "consistency_check",
        slotId: "long-form-review",
        timeoutMs: 30000,
        retryLimit: 2,
      },
    ],
  });
}

describe("F8.11/F8.13/F8.14 六类批量事件到待确认队列求值", () => {
  const batchEvents = [
    "scene_saved",
    "card_updated",
    "status_changed",
    "ai_accepted",
    "snapshot_created",
    "review_issue_raised",
  ] as const;

  it("六类批量事件 schema 全覆盖，全部产出低风险候选与写真源 writeGates", () => {
    expect(BatchAutomationEventTypeSchema.options).toEqual(expect.arrayContaining([...batchEvents]));
    for (const eventType of batchEvents) {
      const rule = makeRule(eventType);
      const outcome = evaluateAutomationTrigger(
        {
          eventId: `event-${eventType}-01`,
          projectId: "project-changan",
          eventType,
          occurredAtMs: 1000,
          nowMs: 2000,
          autonomyLevel: "L3",
          state: createAutomationTriggerState(),
        },
        [toStoredAutomationRule(rule)],
      );
      expect(outcome.candidates.map((candidate) => candidate.kind)).toEqual(["consistency_check"]);
      expect(outcome.candidates.every((candidate) =>
        candidate.targetQueue === "review_queue" &&
        candidate.writesSourceOfTruth === false &&
        candidate.requiresHumanConfirmation === true,
      )).toBe(true);
      expect(outcome.writeGates.map((gate) => gate.kind)).toEqual(["manuscript_write", "card_write"]);
      expect(outcome.writeGates.every((gate) => gate.decision === "requires_human_confirmation")).toBe(true);
    }
  });

  it("幂等键按项目、规则与源事件隔离，重复投递不产生重复候选或 writeGates", () => {
    const rule = makeRule("status_changed", "rule-林清状态");
    const first = evaluateEventTriggerRuntime({
      eventId: "event-状态变更-01",
      projectId: "project-changan",
      eventType: "status_changed",
      occurredAtMs: 1000,
      nowMs: 2000,
      autonomyLevel: "L3",
      rules: [toStoredAutomationRule(rule)],
      seenIdempotencyKeys: [],
    });
    expect(first.seenIdempotencyKeys).toEqual(["project-changan:rule-林清状态:event-状态变更-01"]);
    const duplicate = evaluateEventTriggerRuntime({
      eventId: "event-状态变更-01",
      projectId: "project-changan",
      eventType: "status_changed",
      occurredAtMs: 1000,
      nowMs: 3000,
      autonomyLevel: "L3",
      rules: [toStoredAutomationRule(rule)],
      seenIdempotencyKeys: first.seenIdempotencyKeys,
    });
    expect(duplicate.candidates).toEqual([]);
    expect(duplicate.writeGates).toEqual([]);
    expect(duplicate.skipped[0].reason).toContain("幂等键");
  });

  it("L0/L1 拒绝批量事件自动触发，L4 写真源动作仍只进 writeGates", () => {
    for (const level of ["L0", "L1"] as const) {
      const result = evaluateEventTriggerRuntime({
        eventId: "event-ai-accepted-01",
        projectId: "project-changan",
        eventType: "ai_accepted",
        occurredAtMs: 1000,
        nowMs: 2000,
        autonomyLevel: level,
        rules: [toStoredAutomationRule(makeRule("ai_accepted"))],
        seenIdempotencyKeys: [],
      });
      expect(result.candidates).toEqual([]);
      expect(result.writeGates).toEqual([]);
      expect(result.skipped[0].reason).toContain(level);
    }
    const l4 = evaluateEventTriggerRuntime({
      eventId: "event-ai-accepted-02",
      projectId: "project-changan",
      eventType: "ai_accepted",
      occurredAtMs: 1000,
      nowMs: 2000,
      autonomyLevel: "L4",
      rules: [toStoredAutomationRule(makeRule("ai_accepted"))],
      seenIdempotencyKeys: [],
    });
    expect(l4.candidates.every((candidate) => candidate.requiresHumanConfirmation && !candidate.writesSourceOfTruth)).toBe(true);
    expect(l4.writeGates.map((gate) => gate.kind)).toEqual(["manuscript_write", "card_write"]);
  });

  it("writeGates 转为高危人工裁决条目并按严重级别排序，分类审阅完整", () => {
    const items = buildAutomationReviewQueueItems({
      eventType: "review_issue_raised",
      eventId: "event-问题-01",
      candidates: [
        {
          idempotencyKey: "project-changan:rule-沈砚:event-问题-01",
          ruleId: "rule-沈砚",
          kind: "consistency_check",
          reason: "低风险自动动作候选",
        },
      ],
      writeGates: [
        {
          idempotencyKey: "project-changan:rule-沈砚:event-问题-01",
          ruleId: "rule-沈砚",
          kind: "card_write",
          reason: "必须经用户确认",
        },
      ],
    });
    expect(items.map((item) => item.severity)).toEqual(["high", "warning"]);
    expect(items.map((item) => item.category)).toEqual(["write_gate", "review_issue"]);
    expect(items.every((item) => item.writesSourceOfTruth === false && item.requiresHumanConfirmation)).toBe(true);
    expect(compareAutomationReviewSeverity("info", "high")).toBeLessThan(0);
    expect(AUTOMATION_REVIEW_SEVERITIES).toEqual(["info", "warning", "high"]);
    expect(AUTOMATION_REVIEW_CATEGORIES).toContain("write_gate");
    const grouped = groupAutomationReviewQueueItems(items);
    expect(grouped.write_gate).toHaveLength(1);
    expect(grouped.review_issue).toHaveLength(1);
    expect(describeAutomationWriteGateCategory("card_updated")).toBe("card_change");
    expect(describeAutomationWriteGateCategory("ai_accepted")).toBe("ai_suggestion");
  });

  it("中文项目路径与 2 字人名在六类事件求值中不破坏幂等键", () => {
    const rule = parseBatchAutomationRule({
      ...makeRule("snapshot_created", "rule-沈砚打点"),
      severity: "info",
      projectId: "E:/长安夜话/第一卷",
      triggerProjectId: "E:/长安夜话/第一卷",
    });
    const outcome = evaluateAutomationTrigger(
      {
        eventId: "event-林清 snapshot",
        projectId: "E:/长安夜话/第一卷",
        eventType: "snapshot_created",
        occurredAtMs: 1000,
        nowMs: 2000,
        autonomyLevel: "L3",
        state: createAutomationTriggerState(),
      },
      [toStoredAutomationRule(rule)],
    );
    expect(outcome.state.seenIdempotencyKeys).toEqual([
      "E:/长安夜话/第一卷:rule-沈砚打点:event-林清 snapshot",
    ]);
    expect(outcome.candidates).toHaveLength(1);
    expect(outcome.writeGates).toHaveLength(2);
  });
});
