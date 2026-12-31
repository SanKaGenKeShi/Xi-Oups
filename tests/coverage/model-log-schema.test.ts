import { describe, expect, it } from "vitest";
import {
  AdoptionStatusSchema,
  AutonomyLevelSchema,
  EventLogEntrySchema,
  EventSourceSchema,
  UsageBucketSchema,
  UsageRecordSchema,
} from "../../src/core/model/log-schema";

const EVENT_ID = "01a2ccbe-d775-71e8-aee1-db1abfe3dbcf";
const ENTITY_ID = "01a2ccbe-d779-745b-b2d1-f060eed9416e";

describe("src/core/model 事件日志与用量 schema", () => {
  it("记录人工来源、自主度与采纳状态的事件日志默认值", () => {
    const entry = EventLogEntrySchema.parse({
      id: EVENT_ID,
      entityId: ENTITY_ID,
      entityType: "character",
      version: 1,
      occurredAt: "2026-12-31T10:00:00Z",
      source: "human",
      summary: "人工确认角色卡变更",
    });

    expect(entry.autonomyLevel).toBe("L0");
    expect(entry.adoptionStatus).toBe("not_applicable");
    expect(entry.sourceOperationId).toBeNull();
    expect(EventSourceSchema.options).toContain("ai");
    expect(AdoptionStatusSchema.options).toContain("accepted");
    expect(AutonomyLevelSchema.options).toEqual(["L0", "L1", "L2", "L3", "L4"]);
  });

  it("记录三桶缓存用量与计费价格来源", () => {
    const bucket = UsageBucketSchema.parse({ inputTokens: 12, outputTokens: 8 });
    const record = UsageRecordSchema.parse({
      id: EVENT_ID,
      operationId: "operation-1",
      providerId: "openai",
      modelId: "gpt-4.1",
      recordedAt: "2026-12-31T10:00:00Z",
      cacheWriteTokens: 3,
      cacheReadTokens: 4,
      costUsd: 0.001,
      priced: true,
      priceSource: "builtin",
    });

    expect(bucket).toEqual({ inputTokens: 12, outputTokens: 8 });
    expect(record.autonomyLevel).toBe("L1");
    expect(record.priceSource).toBe("builtin");
    expect(record.inputTokens).toBe(0);
  });
});
