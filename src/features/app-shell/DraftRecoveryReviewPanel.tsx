import { useState } from 'react';
import {
  DRAFT_RECOVERY_STATUS_LABELS,
  canAdoptDiskText,
  draftRecoveryCandidateKey,
  summarizeDraftRecoveryCandidate,
  type DraftRecoveryCandidatePayload,
  type DraftRecoveryReviewProps,
} from './draft-recovery-types';

/** 候选目录来自主进程真实数据目录的 list_draft_recovery_candidates，父层不得传 '.' 作为目录。 */
export const DRAFT_RECOVERY_DIRECTORY_NOTE =
  '候选目录来自主进程真实数据目录的 list_draft_recovery_candidates，不以 "." 代替项目数据目录。';

export function isPlaceholderDataDirectory(dataDirectory: string): boolean {
  return dataDirectory.trim() === '.' || dataDirectory.trim() === './';
}

export function summarizeCandidateContent(
  candidate: DraftRecoveryCandidatePayload,
  contentSummaries: Readonly<Record<string, string>> = {},
  dataDirectory?: string,
): string {
  const summary = summarizeDraftRecoveryCandidate(candidate, contentSummaries);
  const directoryHint =
    dataDirectory !== undefined && !isPlaceholderDataDirectory(dataDirectory)
      ? `数据目录：${dataDirectory}`
      : '数据目录：主进程真实数据目录';
  return `${directoryHint} · ${summary}`;
}

export function DraftRecoveryReviewPanel({
  candidates,
  contentSummaries = {},
  notice = null,
  disabled = false,
  onAdoptDiskText,
  onClearDirtyMarker,
  onArchiveBeforeSnapshotRestore,
  onInspectDraftRecovery,
}: DraftRecoveryReviewProps) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  return (
    <section className="interaction-pane" aria-label="草稿恢复核对">
      <header className="interaction-pane__header">
        <h3>草稿恢复核对</h3>
        <span className="interaction-pane__hint">
          {notice ?? `检测到 <span className="xi-numeric">${candidates.length}</span> 条未正常关闭的场景草稿标记`}
        </span>
      </header>
      <p className="interaction-pane__hint">{DRAFT_RECOVERY_DIRECTORY_NOTE}</p>

      {candidates.length === 0 ? (
        <p className="interaction-pane__hint">暂无待核对的草稿恢复候选</p>
      ) : (
        <ul className="review-queue-pane__list">
          {candidates.map((candidate) => {
            const candidateKey = draftRecoveryCandidateKey(candidate);
            const isExpanded = expandedKey === candidateKey;
            const adoptAllowed = canAdoptDiskText(candidate);
            return (
              <li key={candidateKey}>
                <div className="interaction-pane__header">
                  <strong>{candidate.sceneRelativePath}</strong>
                  <span className="interaction-pane__hint">
                    {DRAFT_RECOVERY_STATUS_LABELS[candidate.status]} · 标记时间 {candidate.markedAt}
                  </span>
                </div>
                <div className="interaction-pane__actions">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onInspectDraftRecovery?.(candidate)}
                  >
                    核对正文
                  </button>
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    disabled={disabled}
                    onClick={() => setExpandedKey((previous) =>
                      previous === candidateKey ? null : candidateKey,
                    )}
                  >
                    {isExpanded ? '收起哈希对比' : '展开哈希对比'}
                  </button>
                </div>
                {isExpanded && (
                  <div>
                    <p className="interaction-pane__hint">
                      候选状态：{DRAFT_RECOVERY_STATUS_LABELS[candidate.status]}
                    </p>
                    <p className="interaction-pane__hint">
                      磁盘哈希：<span className="xi-numeric">{candidate.currentHash ?? '缺失'}</span> · 标记哈希：
                      <span className="xi-numeric">{candidate.markerHash}</span>
                    </p>
                    <p className="interaction-pane__hint">
                      核对正文摘要：{summarizeCandidateContent(candidate, contentSummaries)}
                    </p>
                    <div className="interaction-pane__actions">
                      <button
                        type="button"
                        disabled={disabled || !adoptAllowed || onAdoptDiskText === undefined}
                        onClick={() => onAdoptDiskText?.(candidate)}
                      >
                        采纳磁盘正文
                      </button>
                      <button
                        type="button"
                        disabled={disabled || onClearDirtyMarker === undefined}
                        onClick={() => onClearDirtyMarker?.(candidate)}
                      >
                        清除脏标记
                      </button>
                      <button
                        type="button"
                        disabled={disabled || onArchiveBeforeSnapshotRestore === undefined}
                        onClick={() => onArchiveBeforeSnapshotRestore?.(candidate)}
                      >
                        回退快照前留档
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
