import { describe, expect, it } from "vitest";
import {
  AutomationTriggerStateSchema,
  createAutomationTriggerState,
  evaluateAutomationTrigger,
  evaluateAutonomyGate,
  mergeAutomationTriggerStates,
  planAutomationForEvent,
  pruneAutomationTriggerState,
} from "./automation-runtime";
import { createInitialRuleState, type AutomationRule } from "./rule-state-machine";
import { AutomationRuleSchema, type AutomationRule as ConfiguredAutomationRule } from "../ai/automation-rule";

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

  it("统一入口以可 JSON 持久化状态推进去抖与幂等，且写真源动作只进 writeGates", () => {
    const configuredRules: readonly ConfiguredAutomationRule[] = [
      AutomationRuleSchema.parse({
        ruleId: "rule-shenyan",
        projectId: "project-changan",
        displayName: "沈砚完稿检查",
        enabled: true,
        minAutonomyLevel: "L3",
        triggerEventType: "chapter_completed",
        triggerProjectId: "project-changan",
        debounceMs: 500,
        taskSequence: [
          {
            stepId: "step-consistency",
            kind: "consistency_check",
            slotId: "long-form-review",
            timeoutMs: 30000,
            retryLimit: 2,
          },
        ],
      }),
    ];
    const l0 = evaluateAutomationTrigger(
      {
        eventId: "event-沈砚-01",
        projectId: "project-changan",
        eventType: "chapter_completed",
        occurredAtMs: 1000,
        nowMs: 2000,
        autonomyLevel: "L0",
        rules: [],
        state: createAutomationTriggerState(),
      },
      configuredRules,
    );
    expect(l0.candidates).toEqual([]);
    expect(l0.writeGates).toEqual([]);
    expect(l0.skipped[0].reason).toContain("L0");

    const pending = evaluateAutomationTrigger(
      {
        eventId: "event-沈砚-01",
        projectId: "project-changan",
        eventType: "chapter_completed",
        occurredAtMs: 1000,
        nowMs: 1200,
        autonomyLevel: "L3",
        rules: [],
        state: createAutomationTriggerState(),
      },
      configuredRules,
    );
    expect(pending.candidates).toEqual([]);
    expect(pending.state.pendingDebounceByKey).toEqual({
      "project-changan:rule-shenyan:event-沈砚-01": 1000,
    });

    const persistedState = JSON.parse(JSON.stringify(pending.state));
    const fired = evaluateAutomationTrigger(
      {
        eventId: "event-沈砚-01",
        projectId: "project-changan",
        eventType: "chapter_completed",
        occurredAtMs: 1000,
        nowMs: 2000,
        autonomyLevel: "L3",
        rules: [],
        state: persistedState,
      },
      configuredRules,
    );
    expect(fired.candidates.map((candidate) => candidate.kind)).toEqual(["consistency_check"]);
    expect(fired.candidates.every((candidate) => candidate.targetQueue === "review_queue")).toBe(true);
    expect(fired.writeGates.map((gate) => gate.kind)).toEqual(["manuscript_write", "card_write"]);
    expect(fired.state.seenIdempotencyKeys).toEqual(["project-changan:rule-shenyan:event-沈砚-01"]);

    const duplicate = evaluateAutomationTrigger(
      {
        eventId: "event-沈砚-01",
        projectId: "project-changan",
        eventType: "chapter_completed",
        occurredAtMs: 1000,
        nowMs: 3000,
        autonomyLevel: "L3",
        rules: [],
        state: JSON.parse(JSON.stringify(fired.state)),
      },
      configuredRules,
    );
    expect(duplicate.candidates).toEqual([]);
    expect(duplicate.skipped[0].reason).toContain("幂等键");
  });

  it("覆盖六种事件源，候选只进 review_queue，写真源动作只进 writeGates", () => {
    const eventTypes = [
      "scene_saved",
      "chapter_completed",
      "suggestion_accepted",
      "card_updated",
      "consistency_issue_found",
      "schedule_tick",
    ] as const;
    let state = createAutomationTriggerState();
    for (const [index, eventType] of eventTypes.entries()) {
      const rules: readonly ConfiguredAutomationRule[] = [
        AutomationRuleSchema.parse({
          ruleId: `rule-${eventType}`,
          projectId: "project-changan",
          displayName: `沈砚事件 ${eventType}`,
          enabled: true,
          minAutonomyLevel: "L3",
          triggerEventType: eventType,
          triggerProjectId: "project-changan",
          debounceMs: 500,
          taskSequence: [
            {
              stepId: "step-consistency",
              kind: "consistency_check",
              slotId: "long-form-review",
              timeoutMs: 30000,
              retryLimit: 2,
            },
          ],
        }),
      ];
      const result = evaluateAutomationTrigger(
        {
          eventId: `event-${eventType}-${index}`,
          projectId: "project-changan",
          eventType,
          occurredAtMs: 1000 + index * 1000,
          nowMs: 2000 + index * 1000,
          autonomyLevel: "L3",
          rules: [],
          state,
        },
        rules,
      );
      expect(result.candidates.map((candidate) => candidate.kind)).toEqual(["consistency_check"]);
      expect(
        result.candidates.every(
          (candidate) =>
            candidate.targetQueue === "review_queue" &&
            !candidate.writesSourceOfTruth &&
            candidate.requiresHumanConfirmation,
        ),
      ).toBe(true);
      expect(result.writeGates.map((gate) => gate.kind)).toEqual([
        "manuscript_write",
        "card_write",
      ]);
      state = result.state;
    }
    expect(state.seenIdempotencyKeys).toHaveLength(6);
  });

  it("多来源状态合并去重并保留较新的去抖时刻，保留期外幂等键可裁剪", () => {
    const first = AutomationTriggerStateSchema.parse({
      version: 1,
      seenIdempotencyKeys: ["project-changan:rule-a:event-1", "project-changan:rule-a:event-old"],
      pendingDebounceByKey: { "project-changan:rule-a:event-1": 1200 },
      seenRecordedAtMs: {
        "project-changan:rule-a:event-1": 1200,
        "project-changan:rule-a:event-old": 1000,
      },
    });
    const second = AutomationTriggerStateSchema.parse({
      version: 1,
      seenIdempotencyKeys: ["project-changan:rule-a:event-1", "project-changan:rule-b:event-2"],
      pendingDebounceByKey: { "project-changan:rule-a:event-1": 1500 },
      seenRecordedAtMs: {
        "project-changan:rule-a:event-1": 1500,
        "project-changan:rule-b:event-2": 4000,
      },
    });
    const merged = mergeAutomationTriggerStates([first, second]);
    expect(merged.seenIdempotencyKeys).toEqual([
      "project-changan:rule-a:event-1",
      "project-changan:rule-a:event-old",
      "project-changan:rule-b:event-2",
    ]);
    expect(merged.pendingDebounceByKey["project-changan:rule-a:event-1"]).toBe(1500);

    const pruned = pruneAutomationTriggerState(merged, 5000, 2000);
    expect(pruned.seenIdempotencyKeys).toEqual([
      "project-changan:rule-a:event-1",
      "project-changan:rule-b:event-2",
    ]);
    expect(pruned.seenRecordedAtMs["project-changan:rule-a:event-old"]).toBeUndefined();
  });
});
