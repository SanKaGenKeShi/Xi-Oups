import { z } from "zod";
import { AutonomyLevelSchema } from "../automation/autonomy-policy";

export { AutonomyLevelSchema };
export type { AutonomyLevel } from "../automation/autonomy-policy";

const StableIdSchema = z.uuidv7();

export const EventSourceSchema = z.enum(["human", "ai"]);
export type EventSource = z.infer<typeof EventSourceSchema>;

export const AdoptionStatusSchema = z.enum([
  "pending",
  "accepted",
  "rejected",
  "edited",
  "not_applicable",
]);
export type AdoptionStatus = z.infer<typeof AdoptionStatusSchema>;

export const UsageBucketSchema = z.object({
  inputTokens: z.number().int().nonnegative().prefault(0),
  outputTokens: z.number().int().nonnegative().prefault(0),
});
export type UsageBucket = z.infer<typeof UsageBucketSchema>;

export const UsageRecordSchema = z.object({
  id: StableIdSchema,
  operationId: z.string().min(1),
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  recordedAt: z.iso.datetime(),
  inputTokens: z.number().int().nonnegative().prefault(0),
  outputTokens: z.number().int().nonnegative().prefault(0),
  cacheWriteTokens: z.number().int().nonnegative().prefault(0),
  cacheReadTokens: z.number().int().nonnegative().prefault(0),
  costUsd: z.number().nonnegative().prefault(0),
  priced: z.boolean().prefault(false),
  priceSource: z.enum(["builtin", "custom", "unpriced"]).prefault("unpriced"),
  autonomyLevel: AutonomyLevelSchema.prefault("L1"),
});
export type UsageRecord = z.infer<typeof UsageRecordSchema>;

export const EventLogEntrySchema = z.object({
  id: StableIdSchema,
  entityId: StableIdSchema,
  entityType: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.iso.datetime(),
  source: EventSourceSchema,
  autonomyLevel: AutonomyLevelSchema.prefault("L0"),
  adoptionStatus: AdoptionStatusSchema.prefault("not_applicable"),
  sourceOperationId: z.string().min(1).nullable().prefault(null),
  summary: z.string(),
});
export type EventLogEntry = z.infer<typeof EventLogEntrySchema>;
