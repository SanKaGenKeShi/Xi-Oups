import { z } from "zod";
import {
  ExtractionQueueMappingSchema,
  ExtractionResultSchema,
  mapExtractionResultsToPendingQueue,
  type ExtractionQueueMapping,
} from "./card-extraction-queue";
import { assertNoCredentialFields } from "./ai-task-contract";

export const ExtractionQueueValidationResultSchema = z.strictObject({
  accepted: z.boolean(),
  mapping: ExtractionQueueMappingSchema.nullable(),
  reasonCode: z.string().nullable(),
  reason: z.string().nullable(),
});
export type ExtractionQueueValidationResult = z.infer<typeof ExtractionQueueValidationResultSchema>;

export const ExtractionQueueBatchSchema = z.strictObject({
  operationId: z.string().min(1),
  snapshotId: z.string().min(1),
  results: z.array(ExtractionResultSchema),
});
export type ExtractionQueueBatch = z.infer<typeof ExtractionQueueBatchSchema>;

/**
 * F8.6 卡片/大纲抽取结果入待确认队列前的纯校验：
 * 先拒绝凭据字段与非法结构，再复用 F2.12 增量事实闸门；合法条目也只返回待确认映射，不写真源。
 */
export function validateExtractionResultsForQueue(
  rawOutput: unknown,
): ExtractionQueueValidationResult {
  try {
    assertNoCredentialFields(rawOutput);
  } catch (error: unknown) {
    return {
      accepted: false,
      mapping: null,
      reasonCode: "credential_field_rejected",
      reason: error instanceof Error ? error.message : "抽取结果包含禁止的凭据字段",
    };
  }
  const parsed = ExtractionResultSchema.safeParse(rawOutput);
  if (!parsed.success) {
    return {
      accepted: false,
      mapping: null,
      reasonCode: "schema_invalid",
      reason: parsed.error.message,
    };
  }
  const mapping = mapExtractionResultsToPendingQueue(parsed.data);
  return {
    accepted: true,
    mapping,
    reasonCode: null,
    reason: null,
  };
}

export function validateExtractionBatchForQueue(
  batch: ExtractionQueueBatch,
): ExtractionQueueMapping {
  const validated = ExtractionQueueBatchSchema.parse(batch);
  const pendingEntries: ExtractionQueueMapping["pendingEntries"] = [];
  const rejectedClaims: ExtractionQueueMapping["rejectedClaims"] = [];
  for (const result of validated.results) {
    const decision = validateExtractionResultsForQueue(result);
    if (decision.mapping !== null) {
      pendingEntries.push(...decision.mapping.pendingEntries);
      rejectedClaims.push(...decision.mapping.rejectedClaims);
    } else {
      rejectedClaims.push({
        claimId: `${result.operationId}-batch`,
        entityKind: "character_card" as const,
        claimText: "未能通过抽取结果校验的批次",
        reasonCode: decision.reasonCode ?? "invalid_extraction",
        reason: decision.reason ?? "抽取结果未通过校验",
      });
    }
  }
  return ExtractionQueueMappingSchema.parse({ pendingEntries, rejectedClaims });
}
