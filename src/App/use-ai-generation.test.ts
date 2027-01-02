import { describe, expect, it } from 'vitest';
import {
  AI_OPERATION_HISTORY_STORAGE_KEY,
  buildPromptFromContextSnapshot,
  loadAiOperationHistory,
  persistAiOperationHistory,
} from './use-ai-generation';
import type { LayeredContextSnapshot } from '../core/context/context-assembler';
import type { OperationHistoryEntry } from '../core/ai/operation-history';

const PROJECT_ID = '0198e5c0-0000-7000-8000-0000000000e1';

function createStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function makeHistoryEntry(errorMessage: string | null): OperationHistoryEntry {
  return {
    entryId: '0198e5c0-0000-7000-8000-0000000000e2',
    operationId: '0198e5c0-0000-7000-8000-0000000000e3',
    projectId: PROJECT_ID,
    rootOperationId: '0198e5c0-0000-7000-8000-0000000000e3',
    attemptNumber: 1,
    slotId: 'continue-prose',
    providerId: 'openai',
    modelId: 'gpt-test',
    snapshotId: 'snapshot-001',
    autonomyLevel: 'L1',
    status: 'failed',
    startedAt: '2027-01-02T08:00:00.000Z',
    finishedAt: '2027-01-02T08:00:03.000Z',
    usage: null,
    retryReason: null,
    parentOperationId: null,
    errorMessage,
    idempotencyKey: 'idempotency-e1',
  };
}

describe('F8.4/F8.10 AI 生成与调用历史主链路', () => {
  it('发送 prompt 严格由上下文快照的 includedSegments 与生成包同源构造', () => {
    const snapshot = {
      includedSegments: [
        { segmentId: 'layer-viewpoint-full-card', sourceLabel: '视点人物全卡', priority: 100, text: '沈砚，长安旧吏。', indivisible: true },
      ],
    } as LayeredContextSnapshot;
    const prompt = buildPromptFromContextSnapshot(snapshot, {
      systemPrompt: '任务：续写',
      wrappedManuscript: '<<<WRAP>>>沈砚推门<<<WRAP>>>',
    });
    expect(prompt).toBe('[视点人物全卡]\n沈砚，长安旧吏。\n任务：续写\n<<<WRAP>>>沈砚推门<<<WRAP>>>');
  });

  it('调用历史持久化往返自动脱敏，坏数据回退空历史且不落盘密钥', () => {
    const storage = createStorage();
    persistAiOperationHistory([
      makeHistoryEntry('Authorization: Bearer sk-abcdefgh12345678; x-api-key=sk-live98765432'),
    ], storage);
    const raw = storage.getItem(AI_OPERATION_HISTORY_STORAGE_KEY) ?? '';
    expect(raw).not.toContain('sk-abcdefgh12345678');
    expect(raw).not.toContain('sk-live98765432');
    const loaded = loadAiOperationHistory(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].errorMessage).toContain('[REDACTED]');

    storage.setItem(AI_OPERATION_HISTORY_STORAGE_KEY, '{broken json');
    expect(loadAiOperationHistory(storage)).toEqual([]);
  });
});
