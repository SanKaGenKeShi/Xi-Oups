import { describe, expect, it } from "vitest";
import {
  CACHE_BILLING_DESCRIPTIONS,
  normalizeInputBuckets,
  summarizeUsage,
  summarizeUsageByDate,
  summarizeUsageByProject,
  summarizeUsageBySlot,
  UsageRecordForSummarySchema,
  UsageSummarySchema,
  type UsageRecordForSummary,
} from "./usage-summary";

function makeUsageRecord(overrides: Partial<UsageRecordForSummary> = {}): UsageRecordForSummary {
  return UsageRecordForSummarySchema.parse({
    operationId: "018f4c2a-0000-7000-8000-000000000001",
    projectId: "project-changyelu",
    slotId: "continue-prose",
    providerId: "anthropic",
    modelId: "claude-sonnet-4-6",
    recordedAt: "2026-12-31T10:00:00.000Z",
    inputTokens: 100,
    outputTokens: 50,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    costUsd: 0.01,
    priced: true,
    ...overrides,
  });
}

describe("缓存命中三桶计费口径", () => {
  it("Anthropic 三桶互斥相加，OpenAI 缓存为子集，DeepSeek 命中/未命中分列", () => {
    const record = makeUsageRecord({
      inputTokens: 100,
      cacheWriteTokens: 20,
      cacheReadTokens: 30,
    });

    const anthropicBuckets = normalizeInputBuckets({ ...record, modelId: "claude-sonnet-4-6" });
    expect(anthropicBuckets.billingBasis).toBe("anthropic-additive");
    expect(anthropicBuckets.billableInputTokens).toBe(150);

    const openAiBuckets = normalizeInputBuckets({ ...record, modelId: "gpt-4.1" });
    expect(openAiBuckets.billingBasis).toBe("openai-subset");
    expect(openAiBuckets.billableInputTokens).toBe(100);
    expect(openAiBuckets.cacheWriteTokens).toBe(0);

    const deepSeekBuckets = normalizeInputBuckets({ ...record, modelId: "deepseek-chat" });
    expect(deepSeekBuckets.billingBasis).toBe("deepseek-separate-fields");
    expect(deepSeekBuckets.billableInputTokens).toBe(100);
    expect(deepSeekBuckets.cacheReadTokens).toBe(30);

    expect(Object.keys(CACHE_BILLING_DESCRIPTIONS)).toHaveLength(3);
  });

  it("按模型名推断计费口径并汇总三家记录", () => {
    const records = [
      makeUsageRecord({
        operationId: "op-1",
        modelId: "claude-sonnet-4-6",
        inputTokens: 100,
        cacheWriteTokens: 20,
        cacheReadTokens: 30,
        outputTokens: 50,
        costUsd: 0.02,
      }),
      makeUsageRecord({
        operationId: "op-2",
        modelId: "gpt-4.1",
        inputTokens: 100,
        cacheReadTokens: 30,
        outputTokens: 40,
        costUsd: 0.01,
      }),
      makeUsageRecord({
        operationId: "op-3",
        modelId: "deepseek-chat",
        inputTokens: 100,
        cacheReadTokens: 30,
        outputTokens: 10,
        costUsd: 0.005,
      }),
    ];

    const summary = UsageSummarySchema.parse(summarizeUsage(records));
    expect(summary.operationCount).toBe(3);
    expect(summary.inputTokens).toBe(350);
    expect(summary.outputTokens).toBe(100);
    expect(summary.totalTokens).toBe(450);
    expect(summary.cacheWriteTokens).toBe(20);
    expect(summary.cacheReadTokens).toBe(90);
    expect(summary.costUsd).toBeCloseTo(0.035);
    expect(summary.billingBases).toEqual([
      "anthropic-additive",
      "openai-subset",
      "deepseek-separate-fields",
    ]);
  });
});

describe("按项目/任务/日期汇总", () => {
  const records = [
    makeUsageRecord({
      operationId: "op-1",
      projectId: "project-a",
      slotId: "continue-prose",
      recordedAt: "2026-12-31T10:00:00.000Z",
      inputTokens: 100,
      outputTokens: 20,
    }),
    makeUsageRecord({
      operationId: "op-2",
      projectId: "project-a",
      slotId: "summary-extraction",
      recordedAt: "2026-12-31T11:00:00.000Z",
      inputTokens: 200,
      outputTokens: 30,
      priced: false,
      costUsd: 99,
    }),
    makeUsageRecord({
      operationId: "op-3",
      projectId: "project-b",
      slotId: "continue-prose",
      recordedAt: "2026-12-30T09:00:00.000Z",
      inputTokens: 50,
      outputTokens: 10,
    }),
  ];

  it("按项目、任务槽位与日期正确分组且未计价记录不计入成本", () => {
    const byProject = summarizeUsageByProject(records);
    expect(byProject.get("project-a")?.operationCount).toBe(2);
    expect(byProject.get("project-a")?.inputTokens).toBe(300);
    expect(byProject.get("project-a")?.costUsd).toBeCloseTo(0.01);
    expect(byProject.get("project-a")?.pricedOperationCount).toBe(1);
    expect(byProject.get("project-b")?.inputTokens).toBe(50);

    const bySlot = summarizeUsageBySlot(records);
    expect(bySlot.get("continue-prose")?.operationCount).toBe(2);
    expect(bySlot.get("summary-extraction")?.outputTokens).toBe(30);

    const byDate = summarizeUsageByDate(records);
    expect(byDate.get("2026-12-31")?.operationCount).toBe(2);
    expect(byDate.get("2026-12-30")?.inputTokens).toBe(50);
  });
});
