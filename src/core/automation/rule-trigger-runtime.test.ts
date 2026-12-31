import { describe, expect, it } from "vitest";
import {
  createAutomationRuntimeState,
  planAutomationRuntimeForEvent,
  type AutomationRuntimeEvent,
} from "./rule-trigger-runtime";
import type { AutomationRule } from "../ai/automation-rule";

function makeRule(overrides: Partial<AutomationRule> & { ruleId: string }): AutomationRule {
  return {
    projectId: "project-xiopus",
    displayName: overrides.ruleId,
    enabled: true,
    minAutonomyLevel: "L3",
    triggerEventType: "chapter_completed",
    triggerProjectId: null,
    debounceMs: 500,
    taskSequence: [
      {
        stepId: "step-consistency",
        kind: "consistency_check",
        slotId: "slot-review",
        timeoutMs: 60000,
        retryLimit: 3,
      },
      {
        stepId: "step-summary",
        kind: "chapter_summary",
        slotId: "slot-summary",
        timeoutMs: 60000,
        retryLimit: 2,
      },
    ],
    ...overrides,
  };
}

const chapterEvent: AutomationRuntimeEvent = {
  eventId: "event-chapter-01",
  projectId: "project-xiopus",
  eventType: "chapter_completed",
  occurredAtMs: 1000,
};

describe("F8.13 自动化规则事件触发运行时", () => {
  it("L0 拒绝所有自动规则触发，不产生待确认任务", () => {
    const rule = makeRule({ ruleId: "rule-l3" });
    const result = planAutomationRuntimeForEvent(
      [rule],
      createAutomationRuntimeState(rule.ruleId),
      chapterEvent,
      "L0",
      2000,
    );
    expect(result.acceptedRuleIds).toEqual([]);
    expect(result.pendingTasks).toEqual([]);
    expect(result.rejectedRules[0].reason).toContain("L0");
  });

  it("L1 与低于规则门槛的 L2 均拒绝，L3 匹配规则后产出全部进待确认队列的任务", () => {
    const rule = makeRule({ ruleId: "rule-l3" });
    const initial = createAutomationRuntimeState(rule.ruleId);
    const l1 = planAutomationRuntimeForEvent([rule], initial, chapterEvent, "L1", 2000);
    expect(l1.pendingTasks).toEqual([]);
    expect(l1.rejectedRules[0].reason).toContain("L1");

    const l2 = planAutomationRuntimeForEvent([rule], initial, chapterEvent, "L2", 2000);
    expect(l2.pendingTasks).toEqual([]);

    const l3 = planAutomationRuntimeForEvent([rule], initial, chapterEvent, "L3", 2000);
    expect(l3.acceptedRuleIds).toEqual(["rule-l3"]);
    expect(l3.pendingTasks.map((task) => task.kind)).toEqual([
      "consistency_check",
      "chapter_summary",
    ]);
    expect(l3.pendingTasks.every((task) => task.reviewQueueOnly && !task.writesSourceOfTruth)).toBe(true);
    expect(l3.state.firedIdempotencyKeys).toEqual([
      "project-xiopus:rule-l3:event-chapter-01",
    ]);
  });

  it("去抖时间窗内抑制任务，窗口过后按最后事件触发", () => {
    const rule = makeRule({ ruleId: "rule-debounce" });
    const initial = createAutomationRuntimeState(rule.ruleId);
    const first = planAutomationRuntimeForEvent([rule], initial, chapterEvent, "L3", 1200);
    expect(first.pendingTasks).toEqual([]);
    expect(first.state.pendingWindowsByProject["project-xiopus"].sourceEventId).toBe("event-chapter-01");

    const laterEvent: AutomationRuntimeEvent = {
      ...chapterEvent,
      eventId: "event-chapter-02",
      occurredAtMs: 1300,
    };
    const withinWindow = planAutomationRuntimeForEvent([rule], first.state, laterEvent, "L3", 1500);
    expect(withinWindow.pendingTasks).toEqual([]);
    expect(withinWindow.state.pendingWindowsByProject["project-xiopus"].lastEventAtMs).toBe(1300);

    const afterWindow = planAutomationRuntimeForEvent([rule], withinWindow.state, laterEvent, "L3", 1900);
    expect(afterWindow.acceptedRuleIds).toEqual(["rule-debounce"]);
    expect(afterWindow.pendingTasks.length).toBe(2);
    expect(afterWindow.state.pendingWindowsByProject["project-xiopus"]).toBeUndefined();
  });

  it("同一源事件重复投递时按项目:规则:源事件幂等键去重", () => {
    const rule = makeRule({ ruleId: "rule-idempotent" });
    const initial = createAutomationRuntimeState(rule.ruleId);
    const first = planAutomationRuntimeForEvent([rule], initial, chapterEvent, "L3", 2000);
    expect(first.pendingTasks.length).toBe(2);

    const duplicate = planAutomationRuntimeForEvent([rule], first.state, chapterEvent, "L4", 3000);
    expect(duplicate.pendingTasks).toEqual([]);
    expect(duplicate.acceptedRuleIds).toEqual([]);
    expect(duplicate.rejectedRules[0].reason).toContain("幂等键");
  });

  it("多规则同时命中同一事件时按规则 ID 串行求值并合并去重待执行任务", () => {
    const ruleAlpha = makeRule({ ruleId: "rule-alpha" });
    const ruleBeta = makeRule({ ruleId: "rule-beta" });
    const initial = createAutomationRuntimeState("rule-alpha");
    const result = planAutomationRuntimeForEvent(
      [ruleBeta, ruleAlpha],
      initial,
      chapterEvent,
      "L3",
      2000,
    );
    expect(result.acceptedRuleIds).toEqual(["rule-alpha", "rule-beta"]);
    expect(result.pendingTasks.map((task) => task.kind)).toEqual([
      "consistency_check",
      "chapter_summary",
    ]);
    expect(result.pendingTasks.every((task) => task.ruleId === "rule-alpha")).toBe(true);
    expect(result.state.firedIdempotencyKeys).toEqual([
      "project-xiopus:rule-alpha:event-chapter-01",
      "project-xiopus:rule-beta:event-chapter-01",
    ]);
  });

  it("事件类型或门槛不一致的规则被拒绝，不影响已匹配规则", () => {
    const matching = makeRule({ ruleId: "rule-match" });
    const wrongEvent = makeRule({ ruleId: "rule-wrong-event", triggerEventType: "card_updated" });
    const highGate = makeRule({ ruleId: "rule-l4", minAutonomyLevel: "L4" });
    const result = planAutomationRuntimeForEvent(
      [matching, wrongEvent, highGate],
      createAutomationRuntimeState("rule-match"),
      chapterEvent,
      "L3",
      2000,
    );
    expect(result.acceptedRuleIds).toEqual(["rule-match"]);
    expect(result.pendingTasks.length).toBe(2);
    expect(result.rejectedRules.some((item) => item.reason.includes("L3 低于规则门槛 L4"))).toBe(true);
  });
});
