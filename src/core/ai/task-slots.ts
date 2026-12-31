import { z } from "zod";
import {
  AUTONOMY_LEVEL_ORDER,
  AutonomyLevelSchema,
  type AutonomyLevel,
} from "../automation/autonomy-policy";

export const TaskSlotSchema = z.enum([
  "long-form-review",
  "continue-prose",
  "polish-prose",
  "summary-extraction",
  "card-fact-extraction",
  "dialogue-polish",
]);
export type TaskSlot = z.infer<typeof TaskSlotSchema>;

export const TaskSlotConfigSchema = z.object({
  slotId: TaskSlotSchema,
  displayName: z.string().min(1),
  modelId: z.string().min(1),
  temperature: z.number().min(0).max(2),
  maxOutputTokens: z.number().int().positive(),
  contextPresetId: z.string().min(1),
  maxAutonomyLevel: AutonomyLevelSchema,
});
export type TaskSlotConfig = z.infer<typeof TaskSlotConfigSchema>;

export const DEFAULT_TASK_SLOTS: Readonly<Record<TaskSlot, TaskSlotConfig>> = {
  "long-form-review": {
    slotId: "long-form-review",
    displayName: "长文综合审稿",
    modelId: "claude-sonnet-4-6",
    temperature: 0.2,
    maxOutputTokens: 4096,
    contextPresetId: "full-book-review",
    maxAutonomyLevel: "L3",
  },
  "continue-prose": {
    slotId: "continue-prose",
    displayName: "正文续写",
    modelId: "claude-sonnet-4-6",
    temperature: 0.8,
    maxOutputTokens: 2048,
    contextPresetId: "scene-continuation",
    maxAutonomyLevel: "L4",
  },
  "polish-prose": {
    slotId: "polish-prose",
    displayName: "正文润色",
    modelId: "claude-sonnet-4-6",
    temperature: 0.4,
    maxOutputTokens: 2048,
    contextPresetId: "scene-polish",
    maxAutonomyLevel: "L3",
  },
  "summary-extraction": {
    slotId: "summary-extraction",
    displayName: "摘要抽取",
    modelId: "claude-haiku-4-5-20251001",
    temperature: 0.1,
    maxOutputTokens: 1024,
    contextPresetId: "scene-summary",
    maxAutonomyLevel: "L3",
  },
  "card-fact-extraction": {
    slotId: "card-fact-extraction",
    displayName: "卡片增量事实抽取",
    modelId: "claude-haiku-4-5-20251001",
    temperature: 0,
    maxOutputTokens: 1536,
    contextPresetId: "card-fact-context",
    maxAutonomyLevel: "L2",
  },
  "dialogue-polish": {
    slotId: "dialogue-polish",
    displayName: "对白打磨",
    modelId: "claude-sonnet-4-6",
    temperature: 0.6,
    maxOutputTokens: 1536,
    contextPresetId: "dialogue-voice",
    maxAutonomyLevel: "L3",
  },
};

export function listDefaultTaskSlots(): TaskSlotConfig[] {
  return TaskSlotSchema.options.map((slotId) => DEFAULT_TASK_SLOTS[slotId]);
}

export function isAutonomyAllowedForSlot(
  slot: TaskSlotConfig,
  requestedLevel: AutonomyLevel,
): boolean {
  return AUTONOMY_LEVEL_ORDER[requestedLevel] <= AUTONOMY_LEVEL_ORDER[slot.maxAutonomyLevel];
}
