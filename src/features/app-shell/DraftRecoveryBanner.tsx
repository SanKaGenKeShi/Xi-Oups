import type { DraftRecoveryCandidatePayload } from './draft-recovery-types';

export interface DraftRecoveryBannerProps {
  readonly notice?: string | null;
  readonly candidates: readonly DraftRecoveryCandidatePayload[];
  readonly isOpen: boolean;
  readonly onToggleOpen: () => void;
  readonly onInspectDraftRecovery?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onClearDraftMarker?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onRestoreDraftSnapshot?: (candidate: DraftRecoveryCandidatePayload) => void;
}

const draftRecoveryStatusLabels: Record<DraftRecoveryCandidatePayload['status'], string> = {
  unchanged: '正文与标记一致',
  modified: '正文已改动',
  missing: '正文文件缺失',
  conflict: '标记或哈希冲突',
};

export function DraftRecoveryBanner({
  notice,
  candidates,
  isOpen,
  onToggleOpen,
  onInspectDraftRecovery,
  onClearDraftMarker,
  onRestoreDraftSnapshot,
}: DraftRecoveryBannerProps) {
  if ((notice === null || notice === undefined) && candidates.length === 0) {
    return null;
  }
  return (
    <section className="app-shell__recovery" aria-label="草稿恢复">
      <div className="app-shell__recovery-bar">
        <span>
          {notice ?? `检测到 ${candidates.length} 条未正常关闭的场景草稿标记`}
        </span>
        <button
          className="app-shell__button"
          type="button"
          aria-expanded={isOpen}
          onClick={onToggleOpen}
        >
          {isOpen ? '收起草稿恢复' : '查看草稿恢复'}
        </button>
      </div>
      {isOpen && (
        <div className="app-shell__recovery-body">
          {candidates.length === 0 ? (
            <p className="app-shell__recovery-hint">
              候选列表尚未传入；请由主进程提供 list_draft_recovery_candidates 的结果后再核对正文。
            </p>
          ) : (
            <ul className="app-shell__recovery-list">
              {candidates.map((candidate) => {
                const candidateKey = `${candidate.projectId}\u0000${candidate.sceneRelativePath}\u0000${candidate.markedAt}`;
                return (
                  <li className="app-shell__recovery-item" key={candidateKey}>
                    <div className="app-shell__recovery-meta">
                      <span>项目：{candidate.projectId}</span>
                      <span>场景：{candidate.sceneRelativePath}</span>
                      <span>状态：{draftRecoveryStatusLabels[candidate.status]}</span>
                      <span>标记时间：{candidate.markedAt}</span>
                    </div>
                    <div className="app-shell__recovery-actions">
                      <button
                        className="app-shell__button"
                        type="button"
                        disabled={onInspectDraftRecovery === undefined}
                        onClick={() => onInspectDraftRecovery?.(candidate)}
                      >
                        核对正文
                      </button>
                      <button
                        className="app-shell__button"
                        type="button"
                        disabled={onClearDraftMarker === undefined}
                        onClick={() => onClearDraftMarker?.(candidate)}
                      >
                        清除标记
                      </button>
                      <button
                        className="app-shell__button"
                        type="button"
                        disabled={onRestoreDraftSnapshot === undefined}
                        onClick={() => onRestoreDraftSnapshot?.(candidate)}
                      >
                        回退到快照
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
