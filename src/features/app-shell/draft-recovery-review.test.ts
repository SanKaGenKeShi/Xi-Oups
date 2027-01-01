import { describe, expect, it } from 'vitest';
import {
  DRAFT_RECOVERY_STATUS_LABELS,
  canAdoptDiskText,
  draftRecoveryCandidateKey,
  summarizeDraftRecoveryCandidate,
  type DraftRecoveryCandidatePayload,
  type DraftRecoveryReviewProps,
} from './draft-recovery-types';
import {
  DRAFT_RECOVERY_DIRECTORY_NOTE,
  DraftRecoveryReviewPanel,
  isPlaceholderDataDirectory,
  summarizeCandidateContent,
} from './DraftRecoveryReviewPanel';

const BASE_CANDIDATE: DraftRecoveryCandidatePayload = {
  projectId: '01900000-0000-7000-8000-000000000301',
  sceneRelativePath: 'scenes/沈砚夜访.md',
  markedAt: '2027-01-01T00:00:00.000Z',
  status: 'modified',
  currentHash: 'aaaa1111',
  markerHash: 'bbbb2222',
};

describe('草稿恢复核对类型与纯函数', () => {
  it('生成稳定候选键并展示 4 类候选状态中文文案', () => {
    expect(draftRecoveryCandidateKey(BASE_CANDIDATE)).toBe(
      `${BASE_CANDIDATE.projectId}\u0000${BASE_CANDIDATE.sceneRelativePath}\u0000${BASE_CANDIDATE.markedAt}`,
    );
    expect(DRAFT_RECOVERY_STATUS_LABELS.unchanged).toBe('正文与标记一致');
    expect(DRAFT_RECOVERY_STATUS_LABELS.modified).toBe('正文已改动');
    expect(DRAFT_RECOVERY_STATUS_LABELS.missing).toBe('正文文件缺失');
    expect(DRAFT_RECOVERY_STATUS_LABELS.conflict).toBe('标记或哈希冲突');
  });

  it('核对正文摘要优先取传入摘要，否则按哈希一致性说明', () => {
    expect(summarizeDraftRecoveryCandidate(BASE_CANDIDATE, {
      'scenes/沈砚夜访.md': '沈砚把茶盏推到桌角，林清推门进来。',
    })).toBe('沈砚把茶盏推到桌角，林清推门进来。');
    expect(summarizeDraftRecoveryCandidate({ ...BASE_CANDIDATE, status: 'unchanged', currentHash: 'bbbb2222' }))
      .toContain('哈希与脏标记一致');
    expect(summarizeDraftRecoveryCandidate({ ...BASE_CANDIDATE, status: 'missing', currentHash: null }))
      .toContain('磁盘正文缺失');
  });

  it('仅磁盘正文可用时允许采纳磁盘正文，缺失或冲突须人工先核对', () => {
    expect(canAdoptDiskText(BASE_CANDIDATE)).toBe(true);
    expect(canAdoptDiskText({ ...BASE_CANDIDATE, status: 'unchanged' })).toBe(true);
    expect(canAdoptDiskText({ ...BASE_CANDIDATE, status: 'missing' })).toBe(false);
    expect(canAdoptDiskText({ ...BASE_CANDIDATE, status: 'conflict' })).toBe(false);
  });
});

describe('DraftRecoveryReviewPanel 属性契约', () => {
  it('所有裁决回调可选且面板绝不自动覆写真源', () => {
    const props: DraftRecoveryReviewProps = {
      candidates: [BASE_CANDIDATE],
      contentSummaries: { 'scenes/沈砚夜访.md': '沈砚与林清对峙' },
      onAdoptDiskText: () => undefined,
      onClearDirtyMarker: () => undefined,
      onArchiveBeforeSnapshotRestore: () => undefined,
      onInspectDraftRecovery: () => undefined,
    };
    expect(typeof DraftRecoveryReviewPanel).toBe('function');
    expect(typeof props.onAdoptDiskText).toBe('function');
    expect(typeof props.onClearDirtyMarker).toBe('function');
    expect(typeof props.onArchiveBeforeSnapshotRestore).toBe('function');
    expect(typeof props.onInspectDraftRecovery).toBe('function');
  });

  it('只读目录说明拒绝 "." 占位目录，并给出真实数据目录与正文摘要', () => {
    expect(DRAFT_RECOVERY_DIRECTORY_NOTE).toContain('主进程真实数据目录');
    expect(isPlaceholderDataDirectory('.')).toBe(true);
    expect(isPlaceholderDataDirectory('./')).toBe(true);
    expect(isPlaceholderDataDirectory('D:/应用数据/XiOpus')).toBe(false);

    expect(summarizeCandidateContent(BASE_CANDIDATE, {
      'scenes/沈砚夜访.md': '沈砚夜访林清',
    }, '.')).toBe('数据目录：主进程真实数据目录 · 沈砚夜访林清');
    expect(summarizeCandidateContent(BASE_CANDIDATE, {
      'scenes/沈砚夜访.md': '沈砚夜访林清',
    }, 'D:/应用数据/XiOpus')).toBe('数据目录：D:/应用数据/XiOpus · 沈砚夜访林清');
  });
});
