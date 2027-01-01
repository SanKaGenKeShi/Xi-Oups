import { describe, expect, it } from "vitest";
import {
  evaluateEventTriggerRuntime,
  type EventTriggerInput,
} from "./event-trigger-runtime";
import type { AutomationRule } from "../ai/automation-rule";

function makeRule(overrides: Partial<AutomationRule> & { ruleId: string }): AutomationRule {
  return {
    projectId: "project-changan",
    displayName: "沈砚章节完稿",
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
      {
        stepId: "step-summary",
        kind: "chapter_summary",
        slotId: "summary-slot",
        timeoutMs: 30000,
        retryLimit: 1,
      },
    ],
    ...overrides,
  };
}

function makeInput(overrides: Partial<EventTriggerInput> = {}): EventTriggerInput {
  return {
    eventId: "event-chapter-shenyan-01",
    projectId: "project-changan",
    eventType: "chapter_completed",
    occurredAtMs: 1000,
    nowMs: 2000,
    autonomyLevel: "L3",
    rules: [],
    seenIdempotencyKeys: [],
    ...overrides,
  };
}

describe("F8.13/F8.11 事件触发运行时", () => {
  it("L0 与 L1 拒绝全部自动化规则，不产出候选动作", () => {
    const rule = makeRule({ ruleId: "rule-shenyan" });
    for (const level of ["L0", "L1"] as const) {
      const result = evaluateEventTriggerRuntime(
        makeInput({ autonomyLevel: level, rules: [rule] }),
      );
      expect(result.candidates).toEqual([]);
      expect(result.writeGates).toEqual([]);
      expect(result.skipped[0].reason).toContain(level);
    }
  });

  it("L3 匹配中文项目与规则后产出去抖后的低风险候选与写真源人工门槛", () => {
    const rule = makeRule({ ruleId: "rule-shenyan" });
    const beforeDebounce = evaluateEventTriggerRuntime(
      makeInput({ rules: [rule], nowMs: 1200 }),
    );
    expect(beforeDebounce.candidates).toEqual([]);
    expect(beforeDebounce.skipped[0].reason).toContain("去抖");
    expect(beforeDebounce.pendingDebounceByKey).toEqual({
      "project-changan:rule-shenyan:event-chapter-shenyan-01": 1000,
    });

    const fired = evaluateEventTriggerRuntime(
      makeInput({
        rules: [rule],
        seenIdempotencyKeys: beforeDebounce.seenIdempotencyKeys,
        pendingDebounceByKey: beforeDebounce.pendingDebounceByKey,
      }),
    );
    expect(fired.candidates.map((candidate) => candidate.kind)).toEqual([
      "consistency_check",
      "chapter_summary",
    ]);
    expect(
      fired.candidates.every(
        (candidate) =>
          candidate.targetQueue === "review_queue" &&
          !candidate.writesSourceOfTruth &&
          candidate.requiresHumanConfirmation,
      ),
    ).toBe(true);
    expect(fired.writeGates.map((gate) => gate.kind)).toEqual([
      "manuscript_write",
      "card_write",
    ]);
    expect(fired.seenIdempotencyKeys).toEqual([
      "project-changan:rule-shenyan:event-chapter-shenyan-01",
    ]);
  });

  it("同一幂等键重复投递时不产生重复候选", () => {
    const rule = makeRule({ ruleId: "rule-lin-qing" });
    const first = evaluateEventTriggerRuntime(makeInput({ rules: [rule] }));
    expect(first.candidates.length).toBe(2);

    const duplicate = evaluateEventTriggerRuntime(
      makeInput({
        rules: [rule],
        seenIdempotencyKeys: first.seenIdempotencyKeys,
      }),
    );
    expect(duplicate.candidates).toEqual([]);
    expect(duplicate.skipped[0].reason).toContain("幂等键");
  });

  it("多规则冲突时按规则 ID 串行合并去重，并记录同事件幂等键", () => {
    const ruleAlpha = makeRule({ ruleId: "rule-alpha" });
    const ruleBeta = makeRule({ ruleId: "rule-beta" });
    const result = evaluateEventTriggerRuntime(
      makeInput({ rules: [ruleBeta, ruleAlpha] }),
    );
    expect(result.candidates.map((candidate) => candidate.kind)).toEqual([
      "consistency_check",
      "chapter_summary",
    ]);
    expect(result.candidates.every((candidate) => candidate.ruleId === "rule-alpha")).toBe(true);
    expect(result.seenIdempotencyKeys).toEqual([
      "project-changan:rule-alpha:event-chapter-shenyan-01",
      "project-changan:rule-beta:event-chapter-shenyan-01",
    ]);
  });

  it("中文实体名与中文项目路径不破坏规则匹配与幂等键", () => {
    const rule = makeRule({
      ruleId: "rule-沈砚夜访",
      displayName: "沈砚夜访茶寮",
      projectId: "E:/长安夜话/第一卷",
      triggerProjectId: "E:/长安夜话/第一卷",
    });
    const result = evaluateEventTriggerRuntime(
      makeInput({
        projectId: "E:/长安夜话/第一卷",
        eventId: "event-林清推门",
        rules: [rule],
      }),
    );
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0].idempotencyKey).toBe(
      "E:/长安夜话/第一卷:rule-沈砚夜访:event-林清推门",
    );
    expect(result.writeGates.every((gate) => gate.decision === "requires_human_confirmation")).toBe(true);
  });
});
