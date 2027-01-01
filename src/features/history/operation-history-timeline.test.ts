import { describe, expect, it } from 'vitest';
import { EventLogEntrySchema } from '../../core/model/log-schema';
import type { EventLogEntry } from '../../core/model/log-schema';
import type { OperationHistoryEntry } from '../../core/ai/operation-history';
import {
  buildOperationTimelineRows,
  filterOperationTimelineRows,
  sanitizeTimelineSummary,
} from './operation-history-timeline';

const ENTITY_ID = '01900000-0000-7000-8000-000000000121';
const EVENT_ONE = '01900000-0000-7000-8000-000000000122';
const EVENT_TWO = '01900000-0000-7000-8000-000000000123';
const ENTRY_OPERATION = '01900000-0000-7000-8000-000000000124';

function createEvent(overrides: Partial<EventLogEntry> = {}): EventLogEntry {
  return EventLogEntrySchema.parse({
    id: EVENT_ONE,
    entityId: ENTITY_ID,
    entityType: 'character-card',
    version: 3,
    occurredAt: '2027-01-01T08:00:00.000Z',
    source: 'human',
    autonomyLevel: 'L0',
    adoptionStatus: 'not_applicable',
    sourceOperationId: null,
    summary: '修改角色卡：沈砚',
    ...overrides,
  });
}

function createOperation(): OperationHistoryEntry {
  return {
    entryId: ENTRY_OPERATION,
    operationId: 'op-001',
    projectId: 'project-001',
    rootOperationId: 'op-001',
    attemptNumber: 1,
    slotId: 'long-form-review',
    providerId: 'openai',
    modelId: 'gpt-test',
    snapshotId: 'snap-001',
    autonomyLevel: 'L1',
    status: 'completed',
    startedAt: '2027-01-01T08:05:00.000Z',
    finishedAt: '2027-01-01T08:06:00.000Z',
    usage: {
      inputTokens: 100,
      outputTokens: 50,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      costUsd: 0,
    },
    retryReason: null,
    parentOperationId: null,
    errorMessage: null,
    idempotencyKey: 'project-001:rule-001:op-001',
  };
}

describe('sanitizeTimelineSummary', () => {
  it('脱敏误入摘要的密钥与请求头，保留正常中文摘要', () => {
    expect(sanitizeTimelineSummary('修改角色卡：沈砚')).toBe('修改角色卡：沈砚');
    expect(
      sanitizeTimelineSummary('Authorization: Bearer sk-secret-value'),
    ).toBe('[已脱敏]');
    expect(sanitizeTimelineSummary('api_key=abc123 与 x-api-key: xyz')).toBe(
      '[已脱敏] 与 [已脱敏]',
    );
  });
});

describe('buildOperationTimelineRows', () => {
  it('展示版本号、来源、采纳状态与简要摘要，按时间倒序合并操作历史', () => {
    const eventOne = createEvent();
    const eventTwo = createEvent({
      id: EVENT_TWO,
      version: 4,
      occurredAt: '2027-01-01T07:00:00.000Z',
      source: 'ai',
      autonomyLevel: 'L1',
      adoptionStatus: 'accepted',
      sourceOperationId: 'op-001',
      summary: 'AI 建议：采纳场景卡更新',
    });
    const rows = buildOperationTimelineRows([eventOne, eventTwo], [createOperation()]);
    expect(rows).toHaveLength(3);
    expect(rows[0].rowId).toBe('operation:01900000-0000-7000-8000-000000000124');
    expect(rows[1].version).toBe(3);
    expect(rows[1].source).toBe('human');
    expect(rows[1].adoptionStatus).toBe('not_applicable');
    expect(rows[2].version).toBe(4);
    expect(rows[2].source).toBe('ai');
    expect(rows[2].adoptionStatus).toBe('accepted');
    expect(rows[2].summary).toBe('AI 建议：采纳场景卡更新');
  });

  it('拒绝非法事件日志结构，且不展示密钥或请求头字段', () => {
    const rows = buildOperationTimelineRows(
      [{ ...createEvent(), version: -1 } as unknown as EventLogEntry],
      [createOperation()],
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('sk-');
    expect(JSON.stringify(rows)).not.toContain('Authorization');
    expect(JSON.stringify(rows)).not.toContain('api_key');
  });
});

describe('filterOperationTimelineRows', () => {
  it('按人工/AI 来源筛选且保留只读排序', () => {
    const rows = buildOperationTimelineRows(
      [
        createEvent(),
        createEvent({
          id: EVENT_TWO,
          source: 'ai',
          occurredAt: '2027-01-01T09:00:00.000Z',
        }),
      ],
      [createOperation()],
    );
    expect(filterOperationTimelineRows(rows, 'human').map((row) => row.version)).toEqual([3]);
    expect(filterOperationTimelineRows(rows, 'ai').map((row) => row.source)).toEqual(['ai']);
    expect(filterOperationTimelineRows(rows, 'all')).toHaveLength(3);
  });
});
