import type { DraftRecoveryCandidatePayload } from '../../platform/commands';

export type { DraftRecoveryCandidatePayload };

export const DRAFT_RECOVERY_STATUS_LABELS: Readonly<
  Record<DraftRecoveryCandidatePayload['status'], string>
> = {
  unchanged: '正文与标记一致',
  modified: '正文已改动',
  missing: '正文文件缺失',
  conflict: '标记或哈希冲突',
};

export interface DraftRecoveryReviewCallbacks {
  /** 采纳磁盘正文需由父层留档后单事务处理，本面板绝不自动覆写真源。 */
  readonly onAdoptDiskText?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onClearDirtyMarker?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onArchiveBeforeSnapshotRestore?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onInspectDraftRecovery?: (candidate: DraftRecoveryCandidatePayload) => void;
}

export interface DraftRecoveryReviewProps extends DraftRecoveryReviewCallbacks {
  readonly candidates: readonly DraftRecoveryCandidatePayload[];
  readonly contentSummaries?: Readonly<Record<string, string>>;
  readonly notice?: string | null;
  readonly disabled?: boolean;
}

export function draftRecoveryCandidateKey(candidate: DraftRecoveryCandidatePayload): string {
  return `${candidate.projectId}\u0000${candidate.sceneRelativePath}\u0000${candidate.markedAt}`;
}

export function summarizeDraftRecoveryCandidate(
  candidate: DraftRecoveryCandidatePayload,
  contentSummaries: Readonly<Record<string, string>> = {},
): string {
  const summary = contentSummaries[candidate.sceneRelativePath];
  if (summary !== undefined && summary.trim().length > 0) {
    return summary.trim();
  }
  if (candidate.currentHash === null) {
    return '磁盘正文缺失，无法核对正文摘要';
  }
  return candidate.currentHash === candidate.markerHash
    ? '磁盘正文哈希与脏标记一致，未检测到正文漂移'
    : '磁盘正文哈希与脏标记不同，须核对正文后再裁决';
}

export function canAdoptDiskText(candidate: DraftRecoveryCandidatePayload): boolean {
  return candidate.status === 'modified' || candidate.status === 'unchanged';
}
