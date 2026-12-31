import { useState } from 'react';
import type { ConsistencyIssue, RuleSeverity, SceneTimelineEntry } from '../../core/consistency/rule-engine';
import {
  DEFAULT_CONSISTENCY_FILTER,
  SEVERITY_LABELS,
  deduplicateSuppressionKeys,
  filterConsistencyIssues,
  formatSceneLabel,
  type ConsistencyFilter,
} from './consistency-ui';
import './review-ui.css';

export interface ConsistencyIssueListProps {
  readonly issues: readonly ConsistencyIssue[];
  readonly scenes: readonly SceneTimelineEntry[];
  readonly suppressedKeys: readonly string[];
  readonly onLocateOriginal: (issue: ConsistencyIssue) => void;
  readonly onSuppressIssue: (suppressionKeys: readonly string[]) => void;
  readonly onRestoreSuppressedKey?: (suppressionKey: string) => void;
  readonly disabled?: boolean;
}

const SEVERITIES: readonly RuleSeverity[] = ['error', 'warning', 'info'];

export function ConsistencyIssueList({
  issues,
  scenes,
  suppressedKeys,
  onLocateOriginal,
  onSuppressIssue,
  onRestoreSuppressedKey,
  disabled = false,
}: ConsistencyIssueListProps) {
  const [filter, setFilter] = useState<ConsistencyFilter>(DEFAULT_CONSISTENCY_FILTER);
  const [showSuppressed, setShowSuppressed] = useState(false);

  const ruleIds = [...new Set(issues.map((issue) => issue.ruleId))].sort();
  const visibleIssues = filterConsistencyIssues(issues, filter, scenes);
  const suppressedIssueKeys = new Set(suppressedKeys);

  const handleSuppress = (issue: ConsistencyIssue) => {
    onSuppressIssue(deduplicateSuppressionKeys([issue.suppressionKey], suppressedKeys));
  };

  return (
    <section className="review-ui" aria-label="一致性问题清单">
      <div className="review-ui__filters">
        <label>
          级别
          <select
            aria-label="按级别筛选"
            value={filter.severity}
            onChange={(event) =>
              setFilter((previous) => ({
                ...previous,
                severity: event.target.value as ConsistencyFilter['severity'],
              }))
            }
          >
            <option value="all">全部级别</option>
            {SEVERITIES.map((severity) => (
              <option key={severity} value={severity}>
                {SEVERITY_LABELS[severity]}
              </option>
            ))}
          </select>
        </label>
        <label>
          场景
          <select
            aria-label="按场景筛选"
            value={filter.sceneId}
            onChange={(event) =>
              setFilter((previous) => ({ ...previous, sceneId: event.target.value }))
            }
          >
            <option value="all">全部场景</option>
            {scenes.map((scene) => (
              <option key={scene.sceneId} value={scene.sceneId}>
                {formatSceneLabel(scene.sceneId, scene.narrativeOrder, scenes)}
              </option>
            ))}
          </select>
        </label>
        <label>
          规则
          <select
            aria-label="按规则筛选"
            value={filter.ruleId}
            onChange={(event) =>
              setFilter((previous) => ({ ...previous, ruleId: event.target.value }))
            }
          >
            <option value="all">全部规则</option>
            {ruleIds.map((ruleId) => (
              <option key={ruleId} value={ruleId}>
                {ruleId}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setFilter(DEFAULT_CONSISTENCY_FILTER)}>
          重置筛选
        </button>
      </div>

      <p className="review-ui__meta">
        共 <span className="xi-numeric">{visibleIssues.length}</span> 条待处理 · 已抑制 <span className="xi-numeric">{suppressedKeys.length}</span> 处「有意如此」
        {onRestoreSuppressedKey !== undefined && (
          <>
            {' '}
            <button type="button" onClick={() => setShowSuppressed((previous) => !previous)}>
              {showSuppressed ? '收起抑制列表' : '查看并恢复抑制'}
            </button>
          </>
        )}
      </p>

      {showSuppressed && onRestoreSuppressedKey !== undefined && (
        <ul className="review-ui__list" aria-label="已抑制问题实例">
          {suppressedKeys.map((key) => (
            <li className="review-ui__item" key={key}>
              <code>{key}</code>
              <div className="review-ui__actions">
                <button type="button" disabled={disabled} onClick={() => onRestoreSuppressedKey(key)}>
                  恢复此问题
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {visibleIssues.length === 0 ? (
        <p className="review-ui__meta">当前筛选条件下无一致性问题</p>
      ) : (
        <ul className="review-ui__list">
          {visibleIssues.map((issue) => (
            <li className="review-ui__item" key={issue.suppressionKey}>
              <div className="review-ui__item-header">
                <strong>
                  <span className={`review-ui__badge review-ui__badge--${issue.severity}`}>
                    {SEVERITY_LABELS[issue.severity]}
                  </span>{' '}
                  {issue.title}
                </strong>
                <span className="review-ui__meta xi-numeric">
                  {formatSceneLabel(issue.sceneId, issue.narrativeOrder, scenes)}
                </span>
              </div>
              <p className="review-ui__meta xi-numeric">{issue.message}</p>
              <p className="review-ui__meta">规则 {issue.ruleId} · 抑制键 {issue.suppressionKey}</p>
              <div className="review-ui__actions">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onLocateOriginal(issue)}
                >
                  定位原文
                </button>
                <button
                  type="button"
                  disabled={disabled || suppressedIssueKeys.has(issue.suppressionKey)}
                  onClick={() => handleSuppress(issue)}
                >
                  有意如此（抑制此实例）
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
