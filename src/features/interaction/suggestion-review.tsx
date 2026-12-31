import { useMemo, useState } from "react";
import { computeChineseDiff, type ChineseDiffPart } from "../../core/diff/chinese-diff";
import {
  applyPartialSuggestion,
  type PartialAcceptance,
  type SuggestionBlock,
} from "../../core/diff/suggestion-block";

export interface SuggestionReviewActions {
  readonly onAccept: (suggestion: SuggestionBlock, acceptedText: string) => void;
  readonly onReject: (suggestion: SuggestionBlock) => void;
  readonly onPartialAccept: (
    suggestion: SuggestionBlock,
    acceptance: PartialAcceptance,
  ) => void;
  readonly onSaveDraft?: (suggestion: SuggestionBlock, draftText: string) => void;
}

export interface SuggestionReviewPaneProps extends SuggestionReviewActions {
  readonly suggestion: SuggestionBlock;
  readonly diffParts?: readonly ChineseDiffPart[];
  readonly initialDraftText?: string;
  readonly disabled?: boolean;
  readonly onLocalError?: (message: string) => void;
}

const DIFF_LABELS: Readonly<Record<ChineseDiffPart["kind"], string>> = {
  added: "新增",
  removed: "删除",
  unchanged: "未变",
};

export function SuggestionReviewPane({
  suggestion,
  diffParts,
  initialDraftText,
  disabled = false,
  onLocalError,
  onAccept,
  onReject,
  onPartialAccept,
  onSaveDraft,
}: SuggestionReviewPaneProps) {
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<readonly string[]>(() =>
    suggestion.segments.map((segment) => segment.segmentId),
  );
  const [draftText, setDraftText] = useState<string>(initialDraftText ?? suggestion.suggestedText);
  const [isEditingDraft, setIsEditingDraft] = useState(false);

  const parts = useMemo(
    () => diffParts ?? computeChineseDiff(suggestion.originalText, suggestion.suggestedText).parts,
    [diffParts, suggestion.originalText, suggestion.suggestedText],
  );

  const toggleSegment = (segmentId: string) => {
    setSelectedSegmentIds((previous) =>
      previous.includes(segmentId)
        ? previous.filter((candidate) => candidate !== segmentId)
        : [...previous, segmentId],
    );
  };

  const handlePartialAccept = () => {
    try {
      const acceptance = applyPartialSuggestion(suggestion, selectedSegmentIds);
      if (acceptance.status === "rejected") {
        onReject(suggestion);
        return;
      }
      onPartialAccept(suggestion, acceptance);
    } catch (error) {
      onLocalError?.(error instanceof Error ? error.message : "逐段部分采纳失败");
    }
  };

  const handleAcceptEditedDraft = () => {
    if (draftText.trim().length === 0) {
      onLocalError?.("编辑后的建议文本不能为空");
      return;
    }
    onAccept(suggestion, draftText);
  };

  return (
    <section className="interaction-pane suggestion-review-pane" aria-label="建议块审阅">
      <header className="interaction-pane__header">
        <h3>建议块审阅</h3>
        <span className="interaction-pane__hint">采纳前先留版本快照，绝不静默写入真源</span>
      </header>

      <div className="interaction-pane__section">
        <h4>原文与建议的中文词级差异</h4>
        <p className="suggestion-review-pane__diff" aria-label="中文词级 diff">
          {parts.map((part, index) => (
            <span
              className={`suggestion-review-pane__diff-part suggestion-review-pane__diff-part--${part.kind}`}
              data-diff-kind={part.kind}
              title={DIFF_LABELS[part.kind]}
              key={`${part.kind}-${index}`}
            >
              {part.text}
            </span>
          ))}
        </p>
      </div>

      {suggestion.segments.length > 0 && (
        <div className="interaction-pane__section">
          <h4>逐段部分采纳</h4>
          <ul className="suggestion-review-pane__segments">
            {suggestion.segments.map((segment) => (
              <li key={segment.segmentId}>
                <label>
                  <input
                    type="checkbox"
                    checked={selectedSegmentIds.includes(segment.segmentId)}
                    disabled={disabled}
                    onChange={() => toggleSegment(segment.segmentId)}
                  />
                  <span>
                    原文「{segment.originalText}」→ 建议「{segment.suggestedText}」
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={disabled}
            onClick={handlePartialAccept}
          >
            按所选片段部分采纳
          </button>
        </div>
      )}

      <div className="interaction-pane__section">
        <h4>编辑后采纳 / 存为草稿</h4>
        <textarea
          aria-label="编辑后的建议文本"
          rows={4}
          disabled={disabled}
          value={draftText}
          onChange={(event) => {
            setDraftText(event.target.value);
            setIsEditingDraft(true);
          }}
        />
        <div className="interaction-pane__actions">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAccept(suggestion, suggestion.suggestedText)}
          >
            采纳原文建议
          </button>
          <button type="button" disabled={disabled} onClick={handleAcceptEditedDraft}>
            编辑后采纳
          </button>
          <button type="button" disabled={disabled} onClick={() => onReject(suggestion)}>
            拒绝
          </button>
          <button
            type="button"
            disabled={disabled || !isEditingDraft || onSaveDraft === undefined}
            onClick={() => onSaveDraft?.(suggestion, draftText)}
          >
            存为草稿
          </button>
        </div>
      </div>
    </section>
  );
}
