import { z } from "zod";
import { AutonomyLevelSchema } from "../automation/autonomy-policy";
import { AiOperationStatusSchema, AiUsageSchema } from "./ai-task-contract";
import { TaskSlotSchema } from "./task-slots";

export const OperationRetryReasonSchema = z.enum([
  "network_error",
  "rate_limited",
  "structured_output_invalid",
  "stop_reason_incomplete",
  "user_regenerate",
  "model_switch",
  "cancelled",
]);
export type OperationRetryReason = z.infer<typeof OperationRetryReasonSchema>;

export const OperationHistoryEntrySchema = z.strictObject({
  entryId: z.string().min(1),
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  rootOperationId: z.string().min(1),
  attemptNumber: z.number().int().positive(),
  slotId: TaskSlotSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  snapshotId: z.string().min(1),
  autonomyLevel: AutonomyLevelSchema,
  status: AiOperationStatusSchema,
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  usage: AiUsageSchema.nullable(),
  retryReason: OperationRetryReasonSchema.nullable(),
  parentOperationId: z.string().min(1).nullable(),
  errorMessage: z.string().nullable(),
  idempotencyKey: z.string().min(1),
});
export type OperationHistoryEntry = z.infer<typeof OperationHistoryEntrySchema>;

export const OperationHistoryQuerySchema = z.strictObject({
  projectId: z.string().min(1),
  rootOperationId: z.string().min(1).nullable(),
  slotId: TaskSlotSchema.nullable(),
  statuses: z.array(AiOperationStatusSchema).max(5),
  limit: z.number().int().min(1).max(100).prefault(50),
});
export type OperationHistoryQuery = z.infer<typeof OperationHistoryQuerySchema>;

export const RetryOperationParamsSchema = z.strictObject({
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  rootOperationId: z.string().min(1),
  attemptNumber: z.number().int().positive(),
  slotId: TaskSlotSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  snapshotId: z.string().min(1),
  autonomyLevel: AutonomyLevelSchema,
  parentOperationId: z.string().min(1),
  retryReason: OperationRetryReasonSchema,
  idempotencyKey: z.string().min(1),
});
export type RetryOperationParams = z.infer<typeof RetryOperationParamsSchema>;

const MAX_ATTEMPTS = 3;

export function appendOperationHistory(
  history: readonly OperationHistoryEntry[],
  entry: OperationHistoryEntry,
): OperationHistoryEntry[] {
  const validated = OperationHistoryEntrySchema.parse(entry);
  if (history.some((existing) => existing.operationId === validated.operationId)) {
    throw new Error(`调用历史已存在 operationId：${validated.operationId}`);
  }
  return [...history, validated];
}

export function queryOperationHistory(
  history: readonly OperationHistoryEntry[],
  query: OperationHistoryQuery,
): OperationHistoryEntry[] {
  const validated = OperationHistoryQuerySchema.parse(query);
  const statusSet = new Set(validated.statuses);
  const matched = history.filter((entry) =>
    entry.projectId === validated.projectId &&
    (validated.rootOperationId === null || entry.rootOperationId === validated.rootOperationId) &&
    (validated.slotId === null || entry.slotId === validated.slotId) &&
    (statusSet.size === 0 || statusSet.has(entry.status)),
  );
  return matched
    .sort((first, second) => second.startedAt.localeCompare(first.startedAt))
    .slice(0, validated.limit);
}

/**
 * 重试沿用同一快照与幂等键根，仅递增 attemptNumber 并记录父 operationId；
 * 切模型重试通过替换 providerId/modelId 表达，不复制任何密钥字段。
 */
export function buildRetryOperationParams(
  failedEntry: OperationHistoryEntry,
  nextOperationId: string,
  retryReason: OperationRetryReason,
  replacementModel?: { readonly providerId: string; readonly modelId: string },
): RetryOperationParams {
  const validated = OperationHistoryEntrySchema.parse(failedEntry);
  if (validated.status !== "failed" && validated.status !== "cancelled") {
    throw new Error("只有失败或已取消的调用可以构建重试参数");
  }
  if (validated.attemptNumber >= MAX_ATTEMPTS) {
    throw new Error(`重试次数已达上限 ${MAX_ATTEMPTS}`);
  }
  const nextAttemptNumber = validated.attemptNumber + 1;
  const providerId = replacementModel?.providerId ?? validated.providerId;
  const modelId = replacementModel?.modelId ?? validated.modelId;
  const switchedModel = providerId !== validated.providerId || modelId !== validated.modelId;
  const effectiveReason = switchedModel ? "model_switch" : retryReason;

  return RetryOperationParamsSchema.parse({
    operationId: nextOperationId,
    projectId: validated.projectId,
    rootOperationId: validated.rootOperationId,
    attemptNumber: nextAttemptNumber,
    slotId: validated.slotId,
    providerId,
    modelId,
    snapshotId: validated.snapshotId,
    autonomyLevel: validated.autonomyLevel,
    parentOperationId: validated.operationId,
    retryReason: effectiveReason,
    idempotencyKey: validated.idempotencyKey,
  });
}
