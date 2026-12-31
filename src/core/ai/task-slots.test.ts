import { describe, expect, it } from "vitest";
import { TaskSlotConfigSchema, TaskSlotSchema, DEFAULT_TASK_SLOTS, isAutonomyAllowedForSlot, listDefaultTaskSlots } from "./task-slots";

describe("默认任务槽位表", () => {
  it("覆盖六种既定任务槽位且均通过 schema 校验", () => {
    expect(TaskSlotSchema.options).toEqual([
      "long-form-review",
      "continue-prose",
      "polish-prose",
      "summary-extraction",
      "card-fact-extraction",
      "dialogue-polish",
    ]);

    const slotConfigs = listDefaultTaskSlots();
    expect(slotConfigs).toHaveLength(TaskSlotSchema.options.length);
    for (const slotId of TaskSlotSchema.options) {
      const config = DEFAULT_TASK_SLOTS[slotId];
      expect(config.slotId).toBe(slotId);
      expect(() => TaskSlotConfigSchema.parse(config)).not.toThrow();
      expect(config.displayName.length).toBeGreaterThan(0);
      expect(config.modelId.length).toBeGreaterThan(0);
      expect(config.contextPresetId.length).toBeGreaterThan(0);
      expect(config.temperature).toBeGreaterThanOrEqual(0);
      expect(config.temperature).toBeLessThanOrEqual(2);
      expect(config.maxOutputTokens).toBeGreaterThan(0);
    }
  });

  it("卡片事实抽取的自主度上限低于正文续写，防止归纳事实自动落卡", () => {
    expect(isAutonomyAllowedForSlot(DEFAULT_TASK_SLOTS["card-fact-extraction"], "L2")).toBe(true);
    expect(isAutonomyAllowedForSlot(DEFAULT_TASK_SLOTS["card-fact-extraction"], "L3")).toBe(false);
    expect(isAutonomyAllowedForSlot(DEFAULT_TASK_SLOTS["continue-prose"], "L4")).toBe(true);
  });

  it("拒绝未知槽位与越界温度", () => {
    expect(TaskSlotSchema.safeParse("unknown-slot").success).toBe(false);
    expect(
      TaskSlotConfigSchema.safeParse({
        ...DEFAULT_TASK_SLOTS["polish-prose"],
        temperature: 3,
      }).success,
    ).toBe(false);
  });
});
