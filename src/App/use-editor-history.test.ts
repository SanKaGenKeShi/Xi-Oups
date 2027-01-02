import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { checkAutosaveConflict, clearDraftRecoveryMarker } from './use-editor-history';
import type { DraftRecoveryCandidatePayload } from '../features/app-shell/draft-recovery-types';

Object.assign(globalThis, {
  window: {
    __TAURI_INTERNALS__: undefined as Record<string, unknown> | undefined,
    __TAURI_EVENT_PLUGIN_INTERNALS__: undefined as Record<string, unknown> | undefined,
    crypto: globalThis.crypto,
  },
});

const projectDirectory = 'D:/文稿/长夜录';
const sceneRelativePath = 'scenes/0001-沈砚与林清·初遇.md';
const contentHash = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6';

const project = {
  projectId: '01950000-0000-7000-8000-000000000001',
  title: '长夜录',
  creationMode: 'novel',
  projectDirectory,
  formatPresetId: 'novel-default',
  updatedAt: null,
} as const;

const candidate: DraftRecoveryCandidatePayload = {
  projectId: project.projectId,
  sceneRelativePath,
  markerHash: contentHash,
  markedAt: '2027-01-01T00:00:00Z',
  status: 'modified',
  currentHash: null,
};

beforeEach(() => clearMocks());
afterEach(() => clearMocks());

describe('F5.2/F12.6 autosave conflict guard and dirty marker clearing', () => {
  it('blocks autosave when disk hash differs from loaded baseline', async () => {
    const commands: string[] = [];
    mockIPC((command) => {
      commands.push(command);
      return [{
        projectDirectory,
        relativePath: sceneRelativePath,
        expectedContentHash: contentHash,
        observedContentHash: 'b'.repeat(64),
        status: 'modified',
      }];
    }, { shouldMockEvents: true });

    const result = await checkAutosaveConflict({
      project,
      sceneRelativePath,
      expectedContentHash: contentHash,
    });
    expect(result.allowed).toBe(false);
    expect(result.reasonText).toContain(sceneRelativePath);
    expect(result.reasonText).toContain('已阻断自动保存');
    expect(commands).toEqual(['check_external_scene_changes']);
  });

  it('allows autosave when disk hash matches baseline', async () => {
    mockIPC((command) => {
      expect(command).toBe('check_external_scene_changes');
      return [{
        projectDirectory,
        relativePath: sceneRelativePath,
        expectedContentHash: contentHash,
        observedContentHash: contentHash,
        status: 'unchanged',
      }];
    }, { shouldMockEvents: true });

    const result = await checkAutosaveConflict({
      project,
      sceneRelativePath,
      expectedContentHash: contentHash,
    });
    expect(result).toEqual({ allowed: true, reasonText: null });
  });

  it('clears dirty marker and removes only the matching recovery candidate', async () => {
    const commands: string[] = [];
    mockIPC((command, args) => {
      commands.push(command);
      expect(args).toEqual({ sceneRelativePath });
      return true;
    }, { shouldMockEvents: true });

    const otherCandidate: DraftRecoveryCandidatePayload = {
      ...candidate,
      sceneRelativePath: 'scenes/0002-林清·独白.md',
    };
    let candidates: readonly DraftRecoveryCandidatePayload[] = [candidate, otherCandidate];
    let statusText: string | null = null;
    const cleared = await clearDraftRecoveryMarker(
      candidate,
      (updater) => {
        candidates = typeof updater === 'function' ? updater(candidates) : updater;
      },
      (updater) => {
        statusText = typeof updater === 'function' ? updater(statusText) : updater;
      },
    );
    expect(cleared).toBe(true);
    expect(commands).toEqual(['clear_dirty_marker']);
    expect(candidates).toEqual([otherCandidate]);
    expect(statusText).toContain(sceneRelativePath);
  });
});
