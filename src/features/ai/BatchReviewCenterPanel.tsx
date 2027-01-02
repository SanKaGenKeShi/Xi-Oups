import { useMemo, useState } from 'react';
import type {
  AutomationReviewCategory,
  AutomationReviewQueueItem,
  AutomationReviewSeverity,
} from '../../core/automation/batch-review-queue';
import {
  AUTOMATION_REVIEW_CATEGORY_LABELS,
  AUTOMATION_REVIEW_SEVERITY_LABELS,
  countBatchReviewQueueByCategory,
  DEFAULT_BATCH_REVIEW_CENTER_FILTER,
  filterBatchReviewQueueItems,
  summarizeBatchReviewQueue,
  type BatchReviewCenterFilter,
} from './batch-review-center-ui';
import './ai-ui.css';

export interface BatchReviewCenterPanelProps {
  readonly items: readonly AutomationReviewQueueItem[];
  readonly disabled?: boolean;
  readonly onSelectItem?: (item: AutomationReviewQueueItem) => void;
}

export function BatchReviewCenterPanel({
  items,
  disabled = false,
  onSelectItem,
}: BatchReviewCenterPanelProps) {
  const [filter, setFilter] = useState<BatchReviewCenterFilter>(DEFAULT_BATCH_REVIEW_CENTER_FILTER);
  const counts = useMemo(() => countBatchReviewQueueByCategory(items), [items]);
  const summary = useMemo(() => summarizeBatchReviewQueue(items), [items]);
  const visibleItems = useMemo(() => filterBatchReviewQueueItems(items, filter), [items, filter]);

  return (
    <section className="ai-ui" aria-label="批量待办中心">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>F8.14 批量待办中心</h3>
          <span className={`ai-ui__badge${summary.high > 0 ? ' ai-ui__badge--over' : ' ai-ui__badge--within'}`}>
            待审 <span className="xi-numeric">{summary.total}</span> · 写真源拦截 <span className="xi-numeric">{summary.high}</span>
          </span>
        </div>
        <p className="ai-ui__hint">
          所有自动化候选与写真源动作均须人工裁决；本面板只做分类筛选与审阅导航，不写正文或角色卡真源。
        </p>
        <label>
          分类筛选
          <select
            aria-label="待办分类筛选"
            value={filter.category}
            onChange={(event) =>
              setFilter((previous) => ({
                ...previous,
                category: event.target.value as AutomationReviewCategory | 'all',
              }))
            }
          >
            <option value="all">全部分类</option>
            {(Object.keys(AUTOMATION_REVIEW_CATEGORY_LABELS) as AutomationReviewCategory[]).map(
              (category) => (
                <option key={category} value={category}>
                  {AUTOMATION_REVIEW_CATEGORY_LABELS[category]}（<span className="xi-numeric">{counts[category]}</span>）
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          严重级别
          <select
            aria-label="待办严重级别筛选"
            value={filter.severity}
            onChange={(event) =>
              setFilter((previous) => ({
                ...previous,
                severity: event.target.value as AutomationReviewSeverity | 'all',
              }))
            }
          >
            <option value="all">全部级别</option>
            {(Object.keys(AUTOMATION_REVIEW_SEVERITY_LABELS) as AutomationReviewSeverity[]).map(
              (severity) => (
                <option key={severity} value={severity}>
                  {AUTOMATION_REVIEW_SEVERITY_LABELS[severity]}
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          关键词
          <input
            type="text"
            aria-label="待办关键词筛选"
            value={filter.searchText}
            onChange={(event) =>
              setFilter((previous) => ({ ...previous, searchText: event.target.value }))
            }
          />
        </label>
      </div>

      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h4>待裁决条目（<span className="xi-numeric">{visibleItems.length}</span> / <span className="xi-numeric">{items.length}</span>）</h4>
        </div>
        {visibleItems.length === 0 ? (
          <p className="ai-ui__hint">当前筛选下没有待审条目</p>
        ) : (
          <ul className="ai-ui__list">
            {visibleItems.map((item) => (
              <li className="ai-ui__item" key={item.itemId}>
                <div className="ai-ui__item-header">
                  <strong>{AUTOMATION_REVIEW_CATEGORY_LABELS[item.category]} · {item.actionKind}</strong>
                  <span className={`ai-ui__badge${item.severity === 'high' ? ' ai-ui__badge--over' : ' ai-ui__badge--within'}`}>
                    {AUTOMATION_REVIEW_SEVERITY_LABELS[item.severity]}
                  </span>
                </div>
                <p className="ai-ui__hint">{item.reviewNote}</p>
                <p className="ai-ui__hint">
                  来源事件：<span className="xi-numeric">{item.sourceEventType}</span> · 规则：<span className="xi-numeric">{item.ruleId ?? '无'}</span>
                </p>
                <div className="ai-ui__actions">
                  <button
                    type="button"
                    disabled={disabled || onSelectItem === undefined}
                    onClick={() => onSelectItem?.(item)}
                  >
                    移交人工审阅
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
