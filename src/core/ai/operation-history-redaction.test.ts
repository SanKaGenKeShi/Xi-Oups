import { describe, expect, it } from "vitest";
import { appendOperationHistory, type OperationHistoryEntry } from "./operation-history";
import {
  redactOperationHistoryEntry,
  redactOperationHistoryText,
  reduceOperationHistory,
  summarizeOperationHistory,
} from "./operation-history-redaction";
import {
  createEmptyOperationHistoryStore,
  loadOperationHistoryStore,
  saveOperationHistoryEntries,
} from "./operation-history-persistence";

const PROJECT_ID = "0198e5c0-0000-7000-8000-0000000000d1";

function makeEntry(overrides: Record<string, unknown> = {}): OperationHistoryEntry {
  return {
    entryId: "0198e5c0-0000-7000-8000-0000000000d2",
    operationId: "0198e5c0-0000-7000-8000-0000000000d3",
    projectId: PROJECT_ID,
    rootOperationId: "0198e5c0-0000-7000-8000-0000000000d3",
    attemptNumber: 1,
    slotId: "continue-prose",
    providerId: "openai",
    modelId: "gpt-test",
    snapshotId: "xiopus-context-default",
    autonomyLevel: "L1",
    status: "failed",
    startedAt: "2027-01-02T08:00:00.000Z",
    finishedAt: "2027-01-02T08:00:05.000Z",
    usage: null,
    retryReason: null,
    parentOperationId: null,
    errorMessage: "request failed: Authorization: Bearer sk-abcdefgh12345678, x-api-key=sk-live98765432",
    idempotencyKey: "idempotency-001",
    ...overrides,
  } as OperationHistoryEntry;
}

describe("F8.10 调用历史纯归约与脱敏", () => {
  it("脱敏文本中的 Authorization、x-api-key 与 sk- 密钥", () => {
    const redacted = redactOperationHistoryText(
      "Authorization: Bearer sk-abcdefgh12345678; x-api-key=sk-live98765432",
    );
    expect(redacted).not.toContain("sk-abcdefgh12345678");
    expect(redacted).not.toContain("sk-live98765432");
    expect(redacted).toContain("[REDACTED]");
  });

  it("归约调用历史时按项目过滤、按状态与槽位汇总且所有条目脱敏", () => {
    const entries = appendOperationHistory([], makeEntry());
    const reduced = reduceOperationHistory(entries, {
      projectId: PROJECT_ID,
      rootOperationId: null,
      slotId: null,
      statuses: [],
      limit: 50,
    });
    expect(reduced).toHaveLength(1);
    expect(JSON.stringify(reduced)).not.toContain("sk-abcdefgh12345678");
    expect(JSON.stringify(reduced)).not.toContain("sk-live98765432");
    const summary = summarizeOperationHistory(entries, PROJECT_ID);
    expect(summary.total).toBe(1);
    expect(summary.byStatus.failed).toBe(1);
    expect(summary.bySlot["continue-prose"]).toBe(1);
  });

  it("持久化往返保留脱敏后的历史，坏数据回退空仓库，且绝不落盘凭据字段", () => {
    let persisted: unknown = createEmptyOperationHistoryStore();
    const persistence = {
      load: () => persisted,
      save: (store: ReturnType<typeof createEmptyOperationHistoryStore>) => {
        persisted = store;
      },
    };
    saveOperationHistoryEntries(persistence, [makeEntry()]);
    expect(JSON.stringify(persisted)).not.toContain("sk-abcdefgh12345678");
    const loaded = loadOperationHistoryStore(persistence);
    expect(loaded.entries).toHaveLength(1);
    expect(loaded.entries[0].errorMessage).not.toContain("sk-abcdefgh12345678");

    expect(loadOperationHistoryStore({ load: () => ({ version: 1, entries: [{ broken: true }] }) }))
      .toEqual(createEmptyOperationHistoryStore());
    expect(() => redactOperationHistoryEntry(makeEntry({ apiKey: "sk-should-not-pass" } as never))).toThrow();
  });
});
