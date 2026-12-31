import { describe, expect, it } from "vitest";
import {
  AutomationRuleSchema,
  buildAutomationIdempotencyKey,
  validateAutomationRule,
  type AutomationRule,
} from "./automation-rule";

function makeRule(overrides: Partial<AutomationRule> = {}): AutomationRule {
  return AutomationRuleSchema.parse({
    ruleId: "rule-chapter-pipeline",
    projectId: "project-changyelu",
    displayName: "写完一章自动体检并更新摘要",
    enabled: true,
    minAutonomyLevel: "L3",
    triggerEventType: "chapter_completed",
    triggerProjectId: "project-changyelu",
    debounceMs: 800,
    taskSequence: [
      { stepId: "step-consistency", kind: "consistency_check", slotId: "long-form-review", timeoutMs: 30000, retryLimit: 2 },
      { stepId: "step-summary", kind: "chapter_summary", slotId: "summary-extraction", timeoutMs: 20000, retryLimit: 1 },
    ],
    ...overrides,
  });
}

describe("自动化规则编辑器契约", () => {
  it("strictObject 拒绝未知字段，去抖窗限制在 500–1000ms", () => {
    expect(() => AutomationRuleSchema.parse({ ...makeRule(), unexpectedField: "x" })).toThrow();
    expect(
      AutomationRuleSchema.safeParse({ ...makeRule(), debounceMs: 200 }).success,
    ).toBe(false);
    expect(
      AutomationRuleSchema.safeParse({ ...makeRule(), debounceMs: 1000 }).success,
    ).toBe(true);
  });

  it("复用 autonomy-policy 判定 L2–L4 档位门槛，拒绝 L0/L1 与越档运行", () => {
    expect(validateAutomationRule(makeRule(), "L3")).toEqual({ valid: true, reason: null });
    expect(validateAutomationRule(makeRule(), "L1").valid).toBe(false);
    expect(validateAutomationRule(makeRule(), "L2").valid).toBe(false);
    expect(validateAutomationRule(makeRule({ minAutonomyLevel: "L1" }), "L3").valid).toBe(false);
  });

  it("L2 仅允许主动体检与卡片增量事实序列", () => {
    const lightRule = makeRule({
      minAutonomyLevel: "L2",
      taskSequence: [
        { stepId: "step-consistency", kind: "consistency_check", slotId: "long-form-review", timeoutMs: 30000, retryLimit: 1 },
      ],
    });
    expect(validateAutomationRule(lightRule, "L2").valid).toBe(true);
    expect(validateAutomationRule(makeRule({ minAutonomyLevel: "L2" }), "L2").valid).toBe(false);
  });

  it("幂等键按项目/规则/源事件唯一确定，重复步骤 ID 被拒绝", () => {
    expect(buildAutomationIdempotencyKey("project-changyelu", "rule-1", "event-9"))
      .toBe("project-changyelu:rule-1:event-9");
    expect(
      validateAutomationRule(
        makeRule({
          taskSequence: [
            { stepId: "same", kind: "consistency_check", slotId: "long-form-review", timeoutMs: 1000, retryLimit: 0 },
            { stepId: "same", kind: "chapter_summary", slotId: "summary-extraction", timeoutMs: 1000, retryLimit: 0 },
          ],
        }),
        "L3",
      ).valid,
    ).toBe(false);
  });
});
