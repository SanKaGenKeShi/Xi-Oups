import { describe, expect, it } from "vitest";
import {
  appendOperationHistory,
  buildRetryOperationParams,
  OperationHistoryEntrySchema,
  queryOperationHistory,
  type OperationHistoryEntry,
} from "./operation-history";

function makeEntry(overrides: Partial<OperationHistoryEntry> = {}): OperationHistoryEntry {
  return OperationHistoryEntrySchema.parse({
    entryId: "0198e5c0-0000-7000-8000-000000000101",
    operationId: "018f4c2a-0000-7000-8000-000000000001",
    projectId: "project-changyelu",
    rootOperationId: "018f4c2a-0000-7000-8000-000000000001",
    attemptNumber: 1,
    slotId: "continue-prose",
    providerId: "anthropic",
    modelId: "claude-sonnet-4-6",
    snapshotId: "snapshot-001",
    autonomyLevel: "L1",
    status: "failed",
    startedAt: "2026-12-31T10:00:00.000Z",
    finishedAt: "2026-12-31T10:00:05.000Z",
    usage: null,
    retryReason: "structured_output_invalid",
    parentOperationId: null,
    errorMessage: "结构化输出校验失败",
    idempotencyKey: "project-changyelu:continue-prose:snapshot-001",
    ...overrides,
  });
}

describe("F8.10 调用历史与重试记录", () => {
  it("追加拒绝重复 operationId，按项目/根调用/槽位/状态查询并按时间倒序", () => {
    const first = makeEntry();
    const second = makeEntry({
      entryId: "0198e5c0-0000-7000-8000-000000000102",
      operationId: "018f4c2a-0000-7000-8000-000000000002",
      rootOperationId: first.rootOperationId,
      attemptNumber: 2,
      status: "completed",
      startedAt: "2026-12-31T10:01:00.000Z",
      retryReason: "user_regenerate",
      parentOperationId: first.operationId,
      errorMessage: null,
    });
    const otherProject = makeEntry({
      entryId: "0198e5c0-0000-7000-8000-000000000103",
      operationId: "018f4c2a-0000-7000-8000-000000000003",
      projectId: "project-other",
    });

    const history = appendOperationHistory(appendOperationHistory([], first), second);
    expect(() => appendOperationHistory(history, first)).toThrow(/operationId/);
    expect(appendOperationHistory(history, otherProject)).toHaveLength(3);

    const results = queryOperationHistory([...history, otherProject], {
      projectId: "project-changyelu",
      rootOperationId: first.rootOperationId,
      slotId: "continue-prose",
      statuses: ["failed", "completed"],
      limit: 50,
    });
    expect(results.map((entry) => entry.operationId)).toEqual([second.operationId, first.operationId]);
  });

  it("构建重试参数并保留快照与幂等键，切模型时记录 model_switch", () => {
    const failed = makeEntry();
    const retry = buildRetryOperationParams(failed, "018f4c2a-0000-7000-8000-000000000009", "network_error");
    expect(retry.attemptNumber).toBe(2);
    expect(retry.parentOperationId).toBe(failed.operationId);
    expect(retry.snapshotId).toBe(failed.snapshotId);
    expect(retry.idempotencyKey).toBe(failed.idempotencyKey);
    expect(retry.retryReason).toBe("network_error");
    expect(JSON.stringify(retry)).not.toContain("apiKey");

    const switched = buildRetryOperationParams(
      failed,
      "018f4c2a-0000-7000-8000-000000000010",
      "rate_limited",
      { providerId: "deepseek", modelId: "deepseek-chat" },
    );
    expect(switched.providerId).toBe("deepseek");
    expect(switched.modelId).toBe("deepseek-chat");
    expect(switched.retryReason).toBe("model_switch");
  });

  it("成功条目与达到重试上限的条目拒绝再次重试", () => {
    const succeeded = makeEntry({ status: "completed", errorMessage: null, retryReason: null });
    expect(() => buildRetryOperationParams(succeeded, "018f4c2a-0000-7000-8000-000000000020", "user_regenerate"))
      .toThrow(/失败或已取消/);

    const thirdAttempt = makeEntry({ attemptNumber: 3 });
    expect(() => buildRetryOperationParams(thirdAttempt, "018f4c2a-0000-7000-8000-000000000021", "network_error"))
      .toThrow(/上限/);
  });
});
