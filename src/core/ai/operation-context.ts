import { z } from "zod";
import {
  assembleContextSnapshot,
  type AssembleContextInput,
} from "../context/context-assembler";
import {
  ContextSegmentSchema,
  type ContextSegment,
  type ContextSnapshot,
} from "../context/context-snapshot";
import { inferProviderCapabilities } from "./provider-capabilities";
import {
  DEFAULT_TASK_SLOTS,
  TaskSlotConfigSchema,
  TaskSlotSchema,
  type TaskSlotConfig,
} from "./task-slots";
import { assertNoCredentialFields } from "./ai-task-contract";

export const ContextPresetSchema = z.object({
  presetId: z.string().min(1),
  displayName: z.string().min(1),
  slotId: TaskSlotSchema,
  segmentIds: z.array(z.string().min(1)),
  fixedSegmentIds: z.array(z.string().min(1)),
  reservedOutputRatio: z.number().min(0).max(0.5).prefault(0.15),
  priorityBySegmentId: z.record(z.string(), z.number().int().min(0).max(100)).default({}),
});
export type ContextPreset = z.infer<typeof ContextPresetSchema>;

export const DEFAULT_CONTEXT_PRESETS: Readonly<Record<string, ContextPreset>> = {
  "full-book-review": {
    presetId: "full-book-review",
    displayName: "全书审稿上下文",
    slotId: "long-form-review",
    segmentIds: ["project-setting", "outline-blueprint", "character-card", "scene-context"],
    fixedSegmentIds: ["project-setting", "character-card"],
    reservedOutputRatio: 0.15,
    priorityBySegmentId: {
      "character-card": 100,
      "project-setting": 95,
      "outline-blueprint": 70,
      "scene-context": 60,
    },
  },
  "scene-continuation": {
    presetId: "scene-continuation",
    displayName: "场景续写上下文",
    slotId: "continue-prose",
    segmentIds: ["project-setting", "character-card", "previous-scene", "current-scene"],
    fixedSegmentIds: ["project-setting", "character-card"],
    reservedOutputRatio: 0.15,
    priorityBySegmentId: {
      "character-card": 100,
      "project-setting": 95,
      "current-scene": 80,
      "previous-scene": 70,
    },
  },
  "scene-polish": {
    presetId: "scene-polish",
    displayName: "场景润色上下文",
    slotId: "polish-prose",
    segmentIds: ["project-setting", "character-card", "current-scene"],
    fixedSegmentIds: ["project-setting", "character-card"],
    reservedOutputRatio: 0.15,
    priorityBySegmentId: {
      "character-card": 100,
      "project-setting": 95,
      "current-scene": 80,
    },
  },
  "scene-summary": {
    presetId: "scene-summary",
    displayName: "场景摘要上下文",
    slotId: "summary-extraction",
    segmentIds: ["character-card", "current-scene"],
    fixedSegmentIds: ["character-card"],
    reservedOutputRatio: 0.15,
    priorityBySegmentId: {
      "character-card": 100,
      "current-scene": 80,
    },
  },
  "card-fact-context": {
    presetId: "card-fact-context",
    displayName: "卡片事实抽取上下文",
    slotId: "card-fact-extraction",
    segmentIds: ["project-setting", "character-card", "knowledge-boundary", "current-scene"],
    fixedSegmentIds: ["project-setting", "character-card", "knowledge-boundary"],
    reservedOutputRatio: 0.15,
    priorityBySegmentId: {
      "character-card": 100,
      "knowledge-boundary": 95,
      "project-setting": 90,
      "current-scene": 60,
    },
  },
  "dialogue-voice": {
    presetId: "dialogue-voice",
    displayName: "对白打磨上下文",
    slotId: "dialogue-polish",
    segmentIds: ["character-card", "voice-samples", "current-scene"],
    fixedSegmentIds: ["character-card", "voice-samples"],
    reservedOutputRatio: 0.15,
    priorityBySegmentId: {
      "character-card": 100,
      "voice-samples": 95,
      "current-scene": 60,
    },
  },
};

export const OperationContextRequestSchema = z.object({
  snapshotId: z.string().min(1),
  slotId: TaskSlotSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  segments: z.array(ContextSegmentSchema),
  contextPreset: ContextPresetSchema.optional(),
  slotConfig: TaskSlotConfigSchema.optional(),
  reservedOutputTokens: z.number().int().nonnegative().optional(),
});
export type OperationContextRequest = z.infer<typeof OperationContextRequestSchema>;

export interface OperationContextBundle {
  readonly assembleInput: AssembleContextInput;
  readonly contextSnapshot: ContextSnapshot;
}

/**
 * 上下文请求只保留模型与分段内容，密钥由主进程按 providerId 从系统凭据库读取；
 * 预算受服务商窗口与槽位最大输出共同约束，并预留 10–15% 输出余量。
 */
export function buildOperationContextRequest(
  request: OperationContextRequest,
): OperationContextBundle {
  // Zod 默认剥离未知字段，凭据守卫必须先看原始入参，否则 apiKey 会在校验前被静默丢弃。
  assertNoCredentialFields(request);
  const validatedRequest = OperationContextRequestSchema.parse(request);

  const slotConfig: TaskSlotConfig = validatedRequest.slotConfig ?? DEFAULT_TASK_SLOTS[validatedRequest.slotId];
  const contextPreset: ContextPreset =
    validatedRequest.contextPreset ?? DEFAULT_CONTEXT_PRESETS[slotConfig.contextPresetId];
  if (contextPreset === undefined) {
    throw new Error(`缺少任务槽位 ${validatedRequest.slotId} 对应的上下文预设`);
  }

  const providerCapabilities = inferProviderCapabilities(validatedRequest.providerId);
  const fixedSegmentIds = new Set(contextPreset.fixedSegmentIds);
  const selectedSegments: ContextSegment[] = validatedRequest.segments
    .filter((segment) => contextPreset.segmentIds.includes(segment.segmentId))
    .map((segment) => ({
      ...segment,
      priority: contextPreset.priorityBySegmentId[segment.segmentId] ?? segment.priority,
      indivisible: segment.indivisible || fixedSegmentIds.has(segment.segmentId),
    }));

  const reservedOutputTokens = validatedRequest.reservedOutputTokens ??
    Math.min(
      slotConfig.maxOutputTokens,
      Math.ceil(providerCapabilities.maxContextWindow * contextPreset.reservedOutputRatio),
    );
  const tokenBudget = Math.max(
    reservedOutputTokens + 1,
    Math.min(providerCapabilities.maxContextWindow, providerCapabilities.maxContextWindow - slotConfig.maxOutputTokens + reservedOutputTokens),
  );

  const assembleInput: AssembleContextInput = {
    snapshotId: validatedRequest.snapshotId,
    modelId: validatedRequest.modelId,
    tokenBudget,
    reservedOutputTokens,
    segments: selectedSegments,
  };

  return {
    assembleInput,
    contextSnapshot: assembleContextSnapshot(assembleInput),
  };
}
