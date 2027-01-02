import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createBeforeAutosaveSnapshot, deriveIncrementalFactQueueItems } from './use-review-derivations';
import type { ConsistencyIssue } from '../core/consistency/rule-engine';

Object.assign(globalThis, {
  window: {
    __TAURI_INTERNALS__: undefined as Record<string, unknown> | undefined,
    __TAURI_EVENT_PLUGIN_INTERNALS__: undefined as Record<string, unknown> | undefined,
    crypto: globalThis.crypto,
  },
});

function issue(ruleId: string, characterId: string | null = '01950000-0000-7000-8000-000000000001'): ConsistencyIssue {
  return {
    ruleId,
    severity: 'error',
    title: '一致性问题',
    message: '待确认事实候选',
    narrativeOrder: 3,
    sceneId: '01950000-0000-7000-8000-000000000002',
    characterId,
    suppressionKey: `candidate:${ruleId}`,
    evidence: {},
  };
}

describe('F2.12 incremental fact derivation from consistency issues', () => {
  it('maps real rule IDs to pending fact candidates without writing truth source', () => {
    const candidates = deriveIncrementalFactQueueItems([
      issue('f7.1.name-alias-spelling'),
      issue('f7.1.deceased-appearance'),
      issue('f7.1.time-inversion'),
      issue('f7.2.knowledge-boundary'),
      issue('f7.1.item-possession-conflict'),
      issue('f7.3.overdue-foreshadow'),
    ]);

    expect(candidates.map((item) => item.incrementalFact?.kind)).toEqual([
      'identity-addition',
      'card-contradiction',
      'anchored-state-change',
      'anchored-state-change',
    ]);
    expect(candidates.every((item) => item.incrementalFact?.characterId !== undefined)).toBe(true);
    expect(candidates.every((item) => item.incrementalFact?.narrativeAnchor?.narrativeOrder === 3)).toBe(true);
    expect(candidates.every((item) => item.reviewNote?.includes('人工确认'))).toBe(true);
  });

  it('excludes issues without a bound character', () => {
    const candidates = deriveIncrementalFactQueueItems([
      issue('f7.1.deceased-appearance', null),
      issue('f7.1.name-alias-spelling'),
    ]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].incrementalFact?.kind).toBe('identity-addition');
  });
});

beforeEach(() => clearMocks());
afterEach(() => clearMocks());

describe('F9.1 before_autosave snapshot helper', () => {
  it('creates a before_autosave snapshot with the current scene id and reports it', async () => {
    const projectId = '01950000-0000-7000-8000-000000000001';
    const sceneId = '01950000-0000-7000-8000-000000000002';
    const snapshotId = '01950000-0000-7000-8000-000000000003';
    const commands: string[] = [];
    mockIPC((command, args) => {
      commands.push(command);
      expect(args).toMatchObject({
        projectDirectory: 'D:/文稿/长夜录',
        projectId,
        sceneId,
        reason: 'before_autosave',
      });
      return {
        snapshot_id: snapshotId,
        content_hash: 'a'.repeat(64),
        deduplicated: false,
        created_at: '2027-01-01T00:00:00Z',
      };
    }, { shouldMockEvents: true });

    let statusText: string | null = null;
    const created = await createBeforeAutosaveSnapshot({
      project: {
        projectId,
        title: '长夜录',
        creationMode: 'novel',
        projectDirectory: 'D:/文稿/长夜录',
        formatPresetId: 'novel-default',
        updatedAt: null,
      },
      sceneId,
      setSnapshotStatusText: (updater) => {
        statusText = typeof updater === 'function' ? updater(statusText) : updater;
      },
    });
    expect(created).toBe(true);
    expect(commands).toEqual(['create_snapshot']);
    expect(statusText).toContain(snapshotId);
  });

  it('does not call IPC when no project or scene is active', async () => {
    const commands: string[] = [];
    mockIPC((command) => {
      commands.push(command);
      return {};
    }, { shouldMockEvents: true });
    expect(await createBeforeAutosaveSnapshot({
      project: null,
      sceneId: '01950000-0000-7000-8000-000000000002',
      setSnapshotStatusText: () => {},
    })).toBe(false);
    expect(commands).toEqual([]);
  });
});
