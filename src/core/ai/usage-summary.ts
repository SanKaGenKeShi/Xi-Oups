import { z } from "zod";
import { TaskSlotSchema } from "./task-slots";
import { cachedInputPricingRuleForModel, CachedInputPricingRuleSchema } from "./provider-capabilities";

export const UsageRecordForSummarySchema = z.object({
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  slotId: TaskSlotSchema,
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  recordedAt: z.iso.datetime(),
  inputTokens: z.number().int().nonnegative().prefault(0),
  outputTokens: z.number().int().nonnegative().prefault(0),
  cacheWriteTokens: z.number().int().nonnegative().prefault(0),
  cacheReadTokens: z.number().int().nonnegative().prefault(0),
  costUsd: z.number().nonnegative().prefault(0),
  priced: z.boolean().prefault(false),
});
export type UsageRecordForSummary = z.infer<typeof UsageRecordForSummarySchema>;

export const CacheBillingBasisSchema = CachedInputPricingRuleSchema;
export type CacheBillingBasis = z.infer<typeof CacheBillingBasisSchema>;

export const CACHE_BILLING_DESCRIPTIONS: Readonly<Record<CacheBillingBasis, string>> = {
  "anthropic-additive": "input / cache_creation / cache_read 三桶互斥相加",
  "openai-subset": "cached_tokens 是 prompt_tokens 子集，不可相加",
  "deepseek-separate-fields": "prompt_cache_hit_tokens 与 prompt_cache_miss_tokens 分别计账",
};

export interface NormalizedInputBuckets {
  readonly billableInputTokens: number;
  readonly cacheWriteTokens: number;
  readonly cacheReadTokens: number;
  readonly billingBasis: CacheBillingBasis;
}

export function normalizeInputBuckets(
  record: UsageRecordForSummary,
  billingBasis: CacheBillingBasis = cachedInputPricingRuleForModel(record.modelId),
): NormalizedInputBuckets {
  switch (billingBasis) {
    case "anthropic-additive": {
      // Anthropic 的 input / cache_creation / cache_read 是互斥三桶，重复累加会高估成本。
      const additiveInputTokens = record.inputTokens + record.cacheWriteTokens + record.cacheReadTokens;
      return {
        billableInputTokens: additiveInputTokens,
        cacheWriteTokens: record.cacheWriteTokens,
        cacheReadTokens: record.cacheReadTokens,
        billingBasis,
      };
    }
    case "openai-subset":
      return {
        billableInputTokens: record.inputTokens,
        cacheWriteTokens: 0,
        cacheReadTokens: record.cacheReadTokens,
        billingBasis,
      };
    case "deepseek-separate-fields":
      return {
        billableInputTokens:
          record.cacheReadTokens + Math.max(0, record.inputTokens - record.cacheReadTokens),
        cacheWriteTokens: record.cacheWriteTokens,
        cacheReadTokens: record.cacheReadTokens,
        billingBasis,
      };
  }
}

export const UsageSummarySchema = z.object({
  operationCount: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheWriteTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  pricedOperationCount: z.number().int().nonnegative(),
  billingBases: z.array(CacheBillingBasisSchema),
});
export type UsageSummary = z.infer<typeof UsageSummarySchema>;

export const UsageSummaryGroupSchema = z.object({
  projectId: z.string().min(1),
  slotId: TaskSlotSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  summary: UsageSummarySchema,
});
export type UsageSummaryGroup = z.infer<typeof UsageSummaryGroupSchema>;

const EMPTY_SUMMARY: UsageSummary = {
  operationCount: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  pricedOperationCount: 0,
  billingBases: [],
};

function addRecordToSummary(summary: UsageSummary, record: UsageRecordForSummary): UsageSummary {
  const buckets = normalizeInputBuckets(record);
  const billingBases = summary.billingBases.includes(buckets.billingBasis)
    ? summary.billingBases
    : [...summary.billingBases, buckets.billingBasis];
  return {
    operationCount: summary.operationCount + 1,
    inputTokens: summary.inputTokens + buckets.billableInputTokens,
    outputTokens: summary.outputTokens + record.outputTokens,
    cacheWriteTokens: summary.cacheWriteTokens + buckets.cacheWriteTokens,
    cacheReadTokens: summary.cacheReadTokens + buckets.cacheReadTokens,
    totalTokens: summary.totalTokens + buckets.billableInputTokens + record.outputTokens,
    costUsd: summary.costUsd + (record.priced ? record.costUsd : 0),
    pricedOperationCount: summary.pricedOperationCount + (record.priced ? 1 : 0),
    billingBases,
  };
}

export function summarizeUsage(records: readonly UsageRecordForSummary[]): UsageSummary {
  let summary: UsageSummary = EMPTY_SUMMARY;
  for (const rawRecord of records) {
    summary = addRecordToSummary(summary, UsageRecordForSummarySchema.parse(rawRecord));
  }
  return summary;
}

export function summarizeUsageByProject(
  records: readonly UsageRecordForSummary[],
): Map<string, UsageSummary> {
  const grouped = new Map<string, UsageRecordForSummary[]>();
  for (const record of records) {
    const validated = UsageRecordForSummarySchema.parse(record);
    const projectRecords = grouped.get(validated.projectId) ?? [];
    projectRecords.push(validated);
    grouped.set(validated.projectId, projectRecords);
  }
  return new Map([...grouped.entries()].map(([projectId, projectRecords]) => [projectId, summarizeUsage(projectRecords)]));
}

export function summarizeUsageBySlot(
  records: readonly UsageRecordForSummary[],
): Map<string, UsageSummary> {
  const grouped = new Map<string, UsageRecordForSummary[]>();
  for (const record of records) {
    const validated = UsageRecordForSummarySchema.parse(record);
    const slotRecords = grouped.get(validated.slotId) ?? [];
    slotRecords.push(validated);
    grouped.set(validated.slotId, slotRecords);
  }
  return new Map([...grouped.entries()].map(([slotId, slotRecords]) => [slotId, summarizeUsage(slotRecords)]));
}

export function summarizeUsageByDate(
  records: readonly UsageRecordForSummary[],
): Map<string, UsageSummary> {
  const grouped = new Map<string, UsageRecordForSummary[]>();
  for (const record of records) {
    const validated = UsageRecordForSummarySchema.parse(record);
    const date = validated.recordedAt.slice(0, 10);
    const dateRecords = grouped.get(date) ?? [];
    dateRecords.push(validated);
    grouped.set(date, dateRecords);
  }
  return new Map([...grouped.entries()].map(([date, dateRecords]) => [date, summarizeUsage(dateRecords)]));
}
