import { describe, expect, it } from "vitest";
import {
  evaluateAutonomyGate,
  planAutomationForEvent,
} from "./automation-runtime";
import { createInitialRuleState, type AutomationRule } from "./rule-state-machine";

const chapterRule: AutomationRule = {
  ruleId: "rule-chapter-finished",
  projectId: "project-xiopus",
  minAutonomyLevel: "L3",
  triggerEventTypes: ["chapter_completed"],
  debounceWindowMs: 800,
  enabled: true,
};

describe("自动化运行时求值入口", () => {
  it("L0 拒绝主动触发，用户点按的非写入任务放行", () => {
    expect(
      evaluateAutonomyGate(
        "L0",
        { kind: "consistency_check", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ),
    ).toMatchObject({ decision: "deny", reason: expect.stringContaining("L0") });

    expect(
      evaluateAutonomyGate(
        "L0",
        { kind: "consistency_check", triggeredBy: "user", writesSourceOfTruth: false },
        false,
      ),
    ).toMatchObject({ decision: "allow" });
  });

  it("L1 仅按指令执行，事件触发一律拒绝", () => {
    expect(
      evaluateAutonomyGate(
        "L1",
        { kind: "suggestion_draft", triggeredBy: "user", writesSourceOfTruth: false },
        false,
      ).decision,
    ).toBe("allow");
    expect(
      evaluateAutonomyGate(
        "L1",
        { kind: "suggestion_draft", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ),
    ).toMatchObject({ decision: "deny", reason: expect.stringContaining("L1") });
  });

  it("写入正文或卡片始终需用户确认，L4 事件触发也不放行", () => {
    expect(
      evaluateAutonomyGate(
        "L4",
        { kind: "manuscript_write", triggeredBy: "event", writesSourceOfTruth: true },
        false,
      ),
    ).toMatchObject({ decision: "deny", requiresUserConfirmation: true });
    expect(
      evaluateAutonomyGate(
        "L4",
        { kind: "manuscript_write", triggeredBy: "event", writesSourceOfTruth: true },
        true,
      ),
    ).toMatchObject({ decision: "deny" });
    expect(
      evaluateAutonomyGate(
        "L4",
        { kind: "manuscript_write", triggeredBy: "user", writesSourceOfTruth: true },
        true,
      ).decision,
    ).toBe("allow");
  });

  it("L3 规则在去抖窗结束后生成串行链与可执行首步", () => {
    const initial = createInitialRuleState(chapterRule.ruleId);
    const ingested = planAutomationForEvent(
      chapterRule,
      initial,
      { eventId: "event-1", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000 },
      "L3",
      1500,
    );
    expect(ingested.pendingChain).toBeNull();
    expect(ingested.state.pendingWindow?.sourceEventId).toBe("event-1");

    const fired = planAutomationForEvent(
      chapterRule,
      ingested.state,
      { eventId: "event-2", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1500 },
      "L3",
      2500,
    );
    expect(fired.pendingChain?.idempotencyKey).toBe("project-xiopus:rule-chapter-finished:event-2");
    expect(fired.pendingChain?.steps.map((step) => step.kind)).toEqual([
      "consistency_check",
      "chapter_summary",
      "foreshadowing_update",
      "card_fact_enrichment",
    ]);
    expect(fired.actionableStep?.kind).toBe("consistency_check");
  });

  it("重复事件与低档位不生成重复任务链", () => {
    const initial = createInitialRuleState(chapterRule.ruleId);
    const l2Result = planAutomationForEvent(
      chapterRule,
      initial,
      { eventId: "event-1", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000 },
      "L2",
      1800,
    );
    expect(l2Result.pendingChain).toBeNull();
    expect(l2Result.state).toBe(initial);

    const first = planAutomationForEvent(
      chapterRule,
      initial,
      { eventId: "event-1", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000 },
      "L3",
      1800,
    );
    expect(first.actionableStep?.kind).toBe("consistency_check");

    const duplicate = planAutomationForEvent(
      chapterRule,
      first.state,
      { eventId: "event-1", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000 },
      "L3",
      1800,
    );
    expect(duplicate.pendingChain).toBeNull();
    expect(duplicate.reason).toContain("幂等键");
    expect(duplicate.state.firedIdempotencyKeys).toEqual([
      "project-xiopus:rule-chapter-finished:event-1",
    ]);
  });
});
