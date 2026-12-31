import { describe, expect, it } from "vitest";
import {
  AiOperationProgressSchema,
  AiOperationRequestSchema,
  AiOperationResultSchema,
  assertNoCredentialFields,
} from "./ai-task-contract";

const baseRequest = {
  operationId: "018f4c2a-0000-7000-8000-000000000001",
  projectId: "018f4c2a-0000-7000-8000-000000000002",
  slotId: "polish-prose",
  providerId: "anthropic",
  modelId: "claude-sonnet-4-6",
  snapshotId: "snap-001",
  autonomyLevel: "L1",
  idempotencyKey: "project-1:polish-prose:snap-001",
};

describe("AI 任务契约", () => {
  it("请求、进度与结果均通过 Zod v4 校验", () => {
    const request = AiOperationRequestSchema.parse(baseRequest);
    expect(request.streaming).toBe(true);
    expect(request.promptVariables).toEqual({});

    const progress = AiOperationProgressSchema.parse({
      operationId: request.operationId,
      slotId: request.slotId,
      status: "running",
      deltaText: "沈砚推开窗",
      accumulatedText: "沈砚推开窗",
      receivedAt: "2026-12-31T10:00:00.000Z",
    });
    expect(progress.usage).toBeNull();

    const result = AiOperationResultSchema.parse({
      operationId: request.operationId,
      slotId: request.slotId,
      snapshotId: request.snapshotId,
      providerId: request.providerId,
      modelId: request.modelId,
      status: "completed",
      outputText: "沈砚推开窗，夜雨声渐急。",
      usage: { inputTokens: 120, outputTokens: 18 },
      completedAt: "2026-12-31T10:00:05.000Z",
    });
    expect(result.usage.cacheReadTokens).toBe(0);
    expect(result.errorMessage).toBeNull();
  });

  it("契约不含 API key、Bearer 或 Authorization 字段", () => {
    expect(() => assertNoCredentialFields(baseRequest)).not.toThrow();
    expect(() => assertNoCredentialFields({ ...baseRequest, promptVariables: { sceneText: "沈砚" } })).not.toThrow();
    expect(() => assertNoCredentialFields({ ...baseRequest, apiKey: "sk-secret" })).toThrow();
    expect(() => assertNoCredentialFields({ ...baseRequest, headers: { Authorization: "Bearer x" } })).toThrow();
  });

  it("拒绝未知状态与非法 slotId", () => {
    expect(
      AiOperationProgressSchema.safeParse({
        ...baseRequest,
        status: "unknown",
        deltaText: "",
        accumulatedText: "",
        receivedAt: "2026-12-31T10:00:00.000Z",
      }).success,
    ).toBe(false);
    expect(AiOperationRequestSchema.safeParse({ ...baseRequest, slotId: "unknown-slot" }).success).toBe(false);
  });
});
