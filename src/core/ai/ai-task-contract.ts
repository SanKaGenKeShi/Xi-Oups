import { z } from "zod";
import { AutonomyLevelSchema } from "../automation/autonomy-policy";
import { TaskSlotSchema } from "./task-slots";

export const AiOperationStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
]);
export type AiOperationStatus = z.infer<typeof AiOperationStatusSchema>;

export const AiUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().prefault(0),
  outputTokens: z.number().int().nonnegative().prefault(0),
  cacheWriteTokens: z.number().int().nonnegative().prefault(0),
  cacheReadTokens: z.number().int().nonnegative().prefault(0),
  costUsd: z.number().nonnegative().prefault(0),
});
export type AiUsage = z.infer<typeof AiUsageSchema>;

export const AiOperationRequestSchema = z.object({
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  slotId: TaskSlotSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  snapshotId: z.string().min(1),
  autonomyLevel: AutonomyLevelSchema,
  promptTemplateId: z.string().min(1).nullable().prefault(null),
  promptVariables: z.record(z.string(), z.string()).prefault({}),
  streaming: z.boolean().prefault(true),
  structuredOutputSlot: z.boolean().prefault(false),
  idempotencyKey: z.string().min(1),
});
export type AiOperationRequest = z.infer<typeof AiOperationRequestSchema>;

export const AiOperationProgressSchema = z.object({
  operationId: z.string().min(1),
  slotId: TaskSlotSchema,
  status: AiOperationStatusSchema,
  deltaText: z.string(),
  accumulatedText: z.string(),
  receivedAt: z.iso.datetime(),
  usage: AiUsageSchema.nullable().prefault(null),
  errorMessage: z.string().nullable().prefault(null),
});
export type AiOperationProgress = z.infer<typeof AiOperationProgressSchema>;

export const AiOperationResultSchema = z.object({
  operationId: z.string().min(1),
  slotId: TaskSlotSchema,
  snapshotId: z.string().min(1),
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  status: z.enum(["completed", "failed", "cancelled"]),
  outputText: z.string(),
  structuredOutputJson: z.string().nullable().prefault(null),
  finishReason: z.string().nullable().prefault(null),
  usage: AiUsageSchema,
  errorMessage: z.string().nullable().prefault(null),
  completedAt: z.iso.datetime(),
});
export type AiOperationResult = z.infer<typeof AiOperationResultSchema>;

export function assertNoCredentialFields(value: unknown): void {
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase();
    if (
      normalizedKey.includes("apikey") ||
      normalizedKey.includes("api_key") ||
      normalizedKey.includes("authorization") ||
      normalizedKey.includes("secret") ||
      normalizedKey.includes("bearer")
    ) {
      throw new Error(`AI 任务契约禁止携带凭据字段：${key}`);
    }
    if (Array.isArray(entry)) {
      for (const item of entry) {
        assertNoCredentialFields(item);
      }
    } else if (typeof entry === "object" && entry !== null) {
      assertNoCredentialFields(entry);
    }
  }
}
