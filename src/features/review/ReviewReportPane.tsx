import { useState } from 'react';
import {
  ReviewDimensionLabels,
  mapReviewIssueToSuggestion,
  type ReviewDimension,
  type ReviewIssue,
  type ReviewReport,
} from '../../core/ai/review-report';
import type { SuggestionBlock } from '../../core/diff/suggestion-block';
import { SEVERITY_LABELS } from './consistency-ui';
import './review-ui.css';

export interface ReviewReportPaneProps {
  readonly report: ReviewReport | null;
  readonly disabled?: boolean;
  readonly onIssueToSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onLocateIssue?: (issue: ReviewIssue) => void;
  readonly onSuppressIssue?: (suppressionKey: string) => void;
}

const DIMENSIONS: readonly ReviewDimension[] = [
  'motivation',
  'logic',
  'setting',
  'pacing',
  'dialogue',
  'viewpoint',
];

export function ReviewReportPane({
  report,
  disabled = false,
  onIssueToSuggestion,
  onLocateIssue,
  onSuppressIssue,
}: ReviewReportPaneProps) {
  const [selectedDimension, setSelectedDimension] = useState<ReviewDimension | 'all'>('all');

  if (report === null) {
    return (
      <section className="review-ui" aria-label="AI 综合审稿报告">
        <p className="review-ui__meta">暂无 AI 综合审稿报告；生成后可按六维查看问题并转为建议块。</p>
      </section>
    );
  }

  const filteredIssues = report.issues.filter(
    (issue) => selectedDimension === 'all' || issue.dimension === selectedDimension,
  );

  return (
    <section className="review-ui" aria-label="AI 综合审稿报告">
      <div className="review-ui__section-header">
        <h3>F7.5 六维审稿报告</h3>
        <span className="review-ui__meta xi-numeric">
          生成于 <span className="xi-numeric">{report.generatedAt}</span> · 问题 <span className="xi-numeric">{report.issues.length}</span> 条
        </span>
      </div>
      <p className="review-ui__meta">{report.summary}</p>

      <div className="review-ui__filters">
        <button
          type="button"
          aria-pressed={selectedDimension === 'all'}
          onClick={() => setSelectedDimension('all')}
        >
          全部维度（<span className="xi-numeric">{report.issues.length}</span>）
        </button>
        {DIMENSIONS.map((dimension) => {
          const issueCount = report.issues.filter((issue) => issue.dimension === dimension).length;
          return (
            <button
              type="button"
              key={dimension}
              aria-pressed={selectedDimension === dimension}
              onClick={() => setSelectedDimension(dimension)}
            >
              {ReviewDimensionLabels[dimension]}（<span className="xi-numeric">{issueCount}</span>）
            </button>
          );
        })}
      </div>

      <div className="review-ui__filters">
        {DIMENSIONS.map((dimension) => {
          const count = report.issues.filter((issue) => issue.dimension === dimension).length;
          return (
            <span className={`review-ui__badge${count === 0 ? ' review-ui__badge--info' : ' review-ui__badge--warning'}`} key={dimension}>
              {ReviewDimensionLabels[dimension]} <span className="xi-numeric">{count}</span>
            </span>
          );
        })}
      </div>

      {filteredIssues.length === 0 ? (
        <p className="review-ui__meta">当前维度无审稿问题</p>
      ) : (
        <ul className="review-ui__list">
          {filteredIssues.map((issue) => (
            <li className="review-ui__item" key={issue.issueId}>
              <div className="review-ui__item-header">
                <strong>
                  <span className={`review-ui__badge review-ui__badge--${issue.severity}`}>
                    {SEVERITY_LABELS[issue.severity]}
                  </span>{' '}
                  {ReviewDimensionLabels[issue.dimension]}
                </strong>
                <span className="review-ui__meta xi-numeric">
                  叙事锚点 {issue.narrativeAnchor} · 场景 <span className="xi-numeric">{issue.sceneId}</span>
                </span>
              </div>
              <p className="review-ui__meta">{issue.explanation}</p>
              {issue.excerpt.length > 0 && (
                <p className="review-ui__meta">原文节选：{issue.excerpt}</p>
              )}
              {issue.suggestedRevision.length > 0 && (
                <p className="review-ui__meta">建议改写：{issue.suggestedRevision}</p>
              )}
              <div className="review-ui__actions">
                {onLocateIssue !== undefined && (
                  <button type="button" disabled={disabled} onClick={() => onLocateIssue(issue)}>
                    定位原文
                  </button>
                )}
                {onSuppressIssue !== undefined && issue.suppressionKey !== null && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onSuppressIssue?.(issue.suppressionKey ?? '')}
                  >
                    有意如此
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled || onIssueToSuggestion === undefined || issue.suggestedRevision.length === 0}
                  onClick={() =>
                    onIssueToSuggestion?.(
                      mapReviewIssueToSuggestion(issue, `suggestion-${issue.issueId}`).suggestionBlock,
                    )
                  }
                >
                  问题转建议块
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
