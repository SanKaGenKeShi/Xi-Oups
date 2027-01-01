import { useState } from "react";
import {
  validateIncrementalFact,
  type IncrementalFact,
} from "../../core/consistency/incremental-fact-validator";
import type { PartialAcceptance, SuggestionBlock } from "../../core/diff/suggestion-block";
import { SuggestionReviewPane } from "./suggestion-review";

export type ReviewRiskLevel = "high" | "low";

export type ReviewQueueCandidateKind =
  | "suggestion"
  | "incremental-fact"
  | "summary"
  | "act-title"
  | "identity-fact";

export interface ReviewQueueSummaryCandidate {
  readonly summaryId: string;
  readonly text: string;
  readonly sourceSceneTitle?: string;
}

export interface ReviewQueueActTitleCandidate {
  readonly actId: string;
  readonly title: string;
  readonly previousTitle?: string;
}

export interface ReviewQueueIdentityFactCandidate {
  readonly candidateId: string;
  readonly characterId: string;
  readonly claim: string;
  readonly anchorSceneTitle?: string;
  readonly incrementalFact?: IncrementalFact;
}

export interface ReviewQueueItem {
  readonly itemId: string;
  readonly riskLevel: ReviewRiskLevel;
  readonly candidateKind?: ReviewQueueCandidateKind;
  readonly sourceSceneTitle?: string;
  readonly sourceActTitle?: string;
  readonly suggestion?: SuggestionBlock;
  readonly incrementalFact?: IncrementalFact;
  readonly summaryCandidate?: ReviewQueueSummaryCandidate;
  readonly actTitleCandidate?: ReviewQueueActTitleCandidate;
  readonly identityFactCandidate?: ReviewQueueIdentityFactCandidate;
  readonly reviewNote?: string;
}

export interface ReviewQueueActions {
  readonly onAcceptSuggestion?: (suggestion: SuggestionBlock, acceptedText: string) => void;
  readonly onRejectSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onPartialAcceptSuggestion?: (
    suggestion: SuggestionBlock,
    acceptance: PartialAcceptance,
  ) => void;
  readonly onAcceptFact?: (fact: IncrementalFact) => void;
  readonly onRejectFact?: (fact: IncrementalFact) => void;
  readonly onAcceptSummary?: (candidate: ReviewQueueSummaryCandidate) => void;
  readonly onRejectSummary?: (candidate: ReviewQueueSummaryCandidate) => void;
  readonly onAcceptActTitle?: (candidate: ReviewQueueActTitleCandidate) => void;
  readonly onRejectActTitle?: (candidate: ReviewQueueActTitleCandidate) => void;
  readonly onAcceptIdentityFact?: (candidate: ReviewQueueIdentityFactCandidate) => void;
  readonly onRejectIdentityFact?: (candidate: ReviewQueueIdentityFactCandidate) => void;
  readonly onBatchApproveLowRisk?: (itemIds: readonly string[]) => void;
}

export interface ReviewQueuePaneProps extends ReviewQueueActions {
  readonly items: readonly ReviewQueueItem[];
  readonly disabled?: boolean;
}

const FACT_KIND_LABELS: Readonly<Record<string, string>> = {
  "identity-addition": "新增身份事实",
  "anchored-state-change": "带叙事锚点的状态变更",
  "card-contradiction": "与卡面矛盾",
};

function describeItem(item: ReviewQueueItem): string {
  if (item.suggestion !== undefined) {
    return `建议块：${item.suggestion.originalText} → ${item.suggestion.suggestedText}`;
  }
  if (item.incrementalFact !== undefined) {
    const kindLabel = FACT_KIND_LABELS[item.incrementalFact.kind] ?? item.incrementalFact.kind;
    return `卡片增量事实（${kindLabel}）：${item.incrementalFact.claim}`;
  }
  if (item.summaryCandidate !== undefined) {
    return `摘要候选：${item.summaryCandidate.text}`;
  }
  if (item.actTitleCandidate !== undefined) {
    const previous = item.actTitleCandidate.previousTitle;
    return previous === undefined
      ? `卷名候选：${item.actTitleCandidate.title}`
      : `卷名候选：${previous} → ${item.actTitleCandidate.title}`;
  }
  if (item.identityFactCandidate !== undefined) {
    return `身份事实候选：${item.identityFactCandidate.claim}`;
  }
  return item.reviewNote ?? "待确认条目";
}

export function ReviewQueuePane({
  items,
  disabled = false,
  onAcceptSuggestion,
  onRejectSuggestion,
  onPartialAcceptSuggestion,
  onAcceptFact,
  onRejectFact,
  onAcceptSummary,
  onRejectSummary,
  onAcceptActTitle,
  onRejectActTitle,
  onAcceptIdentityFact,
  onRejectIdentityFact,
  onBatchApproveLowRisk,
}: ReviewQueuePaneProps) {
  const [selectedLowRiskIds, setSelectedLowRiskIds] = useState<readonly string[]>([]);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [showLowRiskDetails, setShowLowRiskDetails] = useState(false);

  const highRiskItems = items.filter((item) => item.riskLevel === "high");
  const lowRiskItems = items.filter((item) => item.riskLevel === "low");
  const selectedLowRiskSet = new Set(selectedLowRiskIds);

  const toggleLowRiskSelection = (itemId: string) => {
    setSelectedLowRiskIds((previous) =>
      previous.includes(itemId)
        ? previous.filter((candidate) => candidate !== itemId)
        : [...previous, itemId],
    );
  };

  const approveSelectedLowRisk = () => {
    const approvedIds = lowRiskItems
      .filter((item) => selectedLowRiskSet.has(item.itemId))
      .map((item) => item.itemId);
    if (approvedIds.length === 0) {
      return;
    }
    onBatchApproveLowRisk?.(approvedIds);
    setSelectedLowRiskIds((previous) => previous.filter((itemId) => !approvedIds.includes(itemId)));
  };

  const renderFactActions = (fact: IncrementalFact) => {
    const decision = validateIncrementalFact(fact);
    return (
      <div>
        <p className="interaction-pane__hint">
          {decision.status === "accept" ? "仅经人工确认后才回写角色卡" : decision.reason}
        </p>
        <div className="interaction-pane__actions">
          <button
            type="button"
            disabled={disabled || decision.status === "reject" || onAcceptFact === undefined}
            onClick={() => onAcceptFact?.(fact)}
          >
            确认回写角色卡
          </button>
          <button
            type="button"
            disabled={disabled || onRejectFact === undefined}
            onClick={() => onRejectFact?.(fact)}
          >
            拒绝
          </button>
        </div>
      </div>
    );
  };

  const renderCandidateActions = (item: ReviewQueueItem) => {
    if (item.summaryCandidate !== undefined) {
      const candidate = item.summaryCandidate;
      return (
        <div className="interaction-pane__actions">
          <button
            type="button"
            disabled={disabled || onAcceptSummary === undefined}
            onClick={() => onAcceptSummary?.(candidate)}
          >
            确认摘要
          </button>
          <button
            type="button"
            disabled={disabled || onRejectSummary === undefined}
            onClick={() => onRejectSummary?.(candidate)}
          >
            拒绝
          </button>
        </div>
      );
    }
    if (item.actTitleCandidate !== undefined) {
      const candidate = item.actTitleCandidate;
      return (
        <div className="interaction-pane__actions">
          <button
            type="button"
            disabled={disabled || onAcceptActTitle === undefined}
            onClick={() => onAcceptActTitle?.(candidate)}
          >
            确认卷名
          </button>
          <button
            type="button"
            disabled={disabled || onRejectActTitle === undefined}
            onClick={() => onRejectActTitle?.(candidate)}
          >
            拒绝
          </button>
        </div>
      );
    }
    if (item.identityFactCandidate !== undefined) {
      const candidate = item.identityFactCandidate;
      return (
        <div className="interaction-pane__actions">
          <button
            type="button"
            disabled={disabled || onAcceptIdentityFact === undefined}
            onClick={() => onAcceptIdentityFact?.(candidate)}
          >
            确认身份事实
          </button>
          <button
            type="button"
            disabled={disabled || onRejectIdentityFact === undefined}
            onClick={() => onRejectIdentityFact?.(candidate)}
          >
            拒绝
          </button>
        </div>
      );
    }
    return null;
  };

  return (
    <section className="interaction-pane review-queue-pane" aria-label="待确认队列">
      <header className="interaction-pane__header">
        <h3>待确认队列</h3>
        <span className="interaction-pane__hint">
          汇总建议块与卡片增量事实，正文真源与角色卡绝不静默改动
        </span>
      </header>

      <div className="interaction-pane__section">
        <div className="interaction-pane__header">
          <h4>高风险 · 逐条确认</h4>
          <span className="interaction-pane__badge interaction-pane__badge--high">
            高风险 <span className="xi-numeric">{highRiskItems.length}</span>
          </span>
        </div>
        {highRiskItems.length === 0 ? (
          <p className="interaction-pane__hint">暂无高风险待确认条目</p>
        ) : (
          <ul className="review-queue-pane__list">
            {highRiskItems.map((item) => (
              <li key={item.itemId}>
                <p>
                  {item.sourceActTitle !== undefined && <strong>{item.sourceActTitle} · </strong>}
                  {item.sourceSceneTitle !== undefined && <strong>{item.sourceSceneTitle}：</strong>}
                  {describeItem(item)}
                </p>
                {item.suggestion !== undefined && (
                  <div className="interaction-pane__actions">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        setExpandedItemId((previous) =>
                          previous === item.itemId ? null : item.itemId,
                        )
                      }
                    >
                      {expandedItemId === item.itemId ? "收起建议块" : "展开审阅建议块"}
                    </button>
                    <button
                      type="button"
                      disabled={disabled || onAcceptSuggestion === undefined}
                      onClick={() =>
                        onAcceptSuggestion?.(item.suggestion!, item.suggestion!.suggestedText)
                      }
                    >
                      确认采纳
                    </button>
                    <button
                      type="button"
                      disabled={disabled || onRejectSuggestion === undefined}
                      onClick={() => onRejectSuggestion?.(item.suggestion!)}
                    >
                      拒绝
                    </button>
                  </div>
                )}
                {item.incrementalFact !== undefined && renderFactActions(item.incrementalFact)}
                {renderCandidateActions(item)}
                {item.suggestion !== undefined && expandedItemId === item.itemId && (
                  <SuggestionReviewPane
                    suggestion={item.suggestion}
                    disabled={disabled}
                    onAccept={onAcceptSuggestion ?? (() => undefined)}
                    onReject={onRejectSuggestion ?? (() => undefined)}
                    onPartialAccept={onPartialAcceptSuggestion ?? (() => undefined)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="interaction-pane__section">
        <div className="interaction-pane__header">
          <h4>低风险 · 批量过</h4>
          <span className="interaction-pane__badge interaction-pane__badge--low">
            低风险 <span className="xi-numeric">{lowRiskItems.length}</span>
          </span>
        </div>
        {lowRiskItems.length === 0 ? (
          <p className="interaction-pane__hint">暂无低风险待确认条目</p>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={showLowRiskDetails}
              onClick={() => setShowLowRiskDetails((previous) => !previous)}
            >
              {showLowRiskDetails ? (
                "收起低风险明细"
              ) : (
                <>
                  展开低风险明细（<span className="xi-numeric">{lowRiskItems.length}</span> 条）
                </>
              )}
            </button>
            {showLowRiskDetails && (
              <ul className="review-queue-pane__list">
                {lowRiskItems.map((item) => (
                  <li key={item.itemId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selectedLowRiskSet.has(item.itemId)}
                        disabled={disabled}
                        onChange={() => toggleLowRiskSelection(item.itemId)}
                      />
                      <span>
                        {item.sourceActTitle !== undefined && <strong>{item.sourceActTitle} · </strong>}
                        {describeItem(item)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div className="interaction-pane__actions">
              <button
                type="button"
                disabled={disabled || selectedLowRiskIds.length === 0}
                onClick={approveSelectedLowRisk}
              >
                批量确认所选（<span className="xi-numeric">{selectedLowRiskIds.length}</span>）
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
