import { useMemo, useState } from 'react';
import {
  buildParallelDraftPreviewPlan,
  validateParallelDraftOffsets,
  type ParallelDraftBranch,
  type ParallelDraftPreviewPlan,
  type ParallelDraftWorkspace,
} from '../../core/manuscript/parallel-draft';
import '../editor/feature-ui.css';

export interface ParallelDraftPanelProps {
  readonly workspace?: ParallelDraftWorkspace;
  readonly baseContent?: string;
  readonly onAdoptDraft?: (branchId: string, preview: ParallelDraftPreviewPlan) => void;
}

const BRANCH_STATUS_LABELS: Readonly<Record<ParallelDraftBranch['status'], string>> = {
  draft: '草稿',
  comparing: '对照中',
  selected: '已选定',
  discarded: '已放弃',
};

/** 平行草稿只呈现只读预览；采纳必须由父层人工裁决并先留快照，绝不自动写回真源。 */
export function ParallelDraftPanel({
  workspace,
  baseContent = '',
  onAdoptDraft,
}: ParallelDraftPanelProps) {
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);

  const plan = useMemo(() => {
    if (workspace === undefined) {
      return null;
    }
    return buildParallelDraftPreviewPlan(workspace, baseContent);
  }, [workspace, baseContent]);

  const branchesByID = useMemo(
    () => new Map((workspace?.branches ?? []).map((branch) => [branch.branchId, branch])),
    [workspace],
  );

  if (workspace === undefined || plan === null) {
    return (
      <section className="xi-feature-panel" aria-label="平行草稿">
        <header className="xi-feature-panel__header">
          <h2 className="xi-feature-panel__title">平行草稿</h2>
          <p className="xi-feature-panel__scope">F9.4 只读分支预览 · 不改写正文真源</p>
        </header>
        <p className="xi-feature-note">传入工作区与基线正文后显示分支预览。</p>
      </section>
    );
  }

  const activeBranchId = selectedBranchId ?? plan.branchIds[0] ?? null;
  const activePreview = plan.branchPreviews.find((preview) => preview.branchId === activeBranchId) ?? null;
  const activeBranch = activeBranchId === null ? undefined : branchesByID.get(activeBranchId);
  const offsetValidation =
    activeBranch === undefined
      ? null
      : validateParallelDraftOffsets(
          baseContent,
          activeBranch.utf16Range.startOffset,
          activeBranch.utf16Range.endOffset,
        );

  return (
    <section className="xi-feature-panel" aria-label="平行草稿">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">平行草稿</h2>
        <p className="xi-feature-panel__scope">F9.4 只读分支预览 · 不改写正文真源</p>
      </header>

      <div className="xi-feature-toolbar" role="status" aria-label="只读约束">
        <span className="xi-feature-badge">只读预览</span>
        <span className="xi-feature-badge">不可覆盖真源</span>
        <span className="xi-feature-badge xi-feature-badge--warning">采纳前必须留版本快照</span>
      </div>

      {plan.branchPreviews.length === 0 ? (
        <p className="xi-feature-note">当前场景暂无平行草稿分支。</p>
      ) : (
        <>
          <section className="xi-feature-section" aria-label="分支列表">
            <h3 className="xi-feature-section__title">分支列表</h3>
            <ul className="xi-feature-list">
              {plan.branchPreviews.map((preview) => {
                const branch = branchesByID.get(preview.branchId);
                return (
                  <li key={preview.branchId}>
                    <button
                      className={`xi-feature-button${activeBranchId === preview.branchId ? ' xi-feature-button--active' : ''}`}
                      type="button"
                      aria-pressed={activeBranchId === preview.branchId}
                      onClick={() => setSelectedBranchId(preview.branchId)}
                    >
                      {preview.branchId}
                    </button>
                    {branch !== undefined && ` · ${BRANCH_STATUS_LABELS[branch.status]}`}
                    {branch !== undefined && (
                      <span className="xi-feature-badge xi-numeric">
                        UTF-16 {preview.utf16Range.startOffset}–{preview.utf16Range.endOffset}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {activePreview !== null && activeBranch !== undefined && (
            <section className="xi-feature-section" aria-label="替换预览">
              <h3 className="xi-feature-section__title">替换预览</h3>
              <div className="xi-feature-toolbar">
                <span className="xi-feature-badge xi-numeric">
                  原文区间 {activePreview.utf16Range.startOffset}–{activePreview.utf16Range.endOffset}
                </span>
                <span className="xi-feature-badge xi-numeric">锚点 {activePreview.utf16Range.anchorHash}</span>
                <span className="xi-feature-badge xi-numeric">
                  +{activeBranch.diffSummary.insertedCharacters} / -{activeBranch.diffSummary.deletedCharacters}
                </span>
              </div>
              {offsetValidation !== null && !offsetValidation.valid && (
                <div className="xi-feature-alert" role="alert">
                  {offsetValidation.issues.map((issue) => (
                    <p key={issue.kind} style={{ margin: 0 }}>
                      {issue.message}
                    </p>
                  ))}
                </div>
              )}
              <h4 className="xi-feature-section__title">原文片段</h4>
              <pre className="xi-feature-note">{activePreview.originalText}</pre>
              <h4 className="xi-feature-section__title">替换后全文预览</h4>
              <pre className="xi-feature-note">{activePreview.previewText}</pre>
              {onAdoptDraft !== undefined && (
                <div className="xi-feature-actions">
                  <button
                    className="xi-feature-button"
                    type="button"
                    disabled={offsetValidation !== null && !offsetValidation.valid}
                    onClick={() => onAdoptDraft(activePreview.branchId, plan)}
                  >
                    采纳草稿（先留快照，交人工裁决）
                  </button>
                </div>
              )}
            </section>
          )}

          <p className="xi-feature-section__hint">
            只读标记：canOverwriteSourceOfTruth={String(plan.canOverwriteSourceOfTruth)}；
            requiresSnapshotBeforeAdoption={String(plan.requiresSnapshotBeforeAdoption)}。
          </p>
        </>
      )}
    </section>
  );
}
