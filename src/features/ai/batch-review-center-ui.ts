import {
  AUTOMATION_REVIEW_CATEGORIES,
  AUTOMATION_REVIEW_SEVERITIES,
  compareAutomationReviewSeverity,
  type AutomationReviewCategory,
  type AutomationReviewQueueItem,
  type AutomationReviewSeverity,
} from "../../core/automation/batch-review-queue";

export const AUTOMATION_REVIEW_CATEGORY_LABELS: Readonly<Record<AutomationReviewCategory, string>> = {
  automation_candidate: '自动化候选',
  write_gate: '写真源拦截',
  ai_suggestion: 'AI 建议采纳',
  card_change: '角色卡变更',
  review_issue: '审稿问题',
};

export const AUTOMATION_REVIEW_SEVERITY_LABELS: Readonly<Record<AutomationReviewSeverity, string>> = {
  info: '提示',
  warning: '警示',
  high: '高危',
};

export interface BatchReviewCenterFilter {
  readonly category: AutomationReviewCategory | 'all';
  readonly severity: AutomationReviewSeverity | 'all';
  readonly searchText: string;
}

export const DEFAULT_BATCH_REVIEW_CENTER_FILTER: BatchReviewCenterFilter = {
  category: 'all',
  severity: 'all',
  searchText: '',
};

export function filterBatchReviewQueueItems(
  items: readonly AutomationReviewQueueItem[],
  filter: BatchReviewCenterFilter,
): readonly AutomationReviewQueueItem[] {
  const needle = filter.searchText.trim();
  return items
    .filter((item) => {
      if (filter.category !== 'all' && item.category !== filter.category) return false;
      if (filter.severity !== 'all' && item.severity !== filter.severity) return false;
      if (needle.length > 0 && !`${item.actionKind} ${item.reviewNote} ${item.sourceEventType}`.includes(needle)) {
        return false;
      }
      return true;
    })
    .sort((left, right) => {
      const bySeverity = compareAutomationReviewSeverity(right.severity, left.severity);
      return bySeverity !== 0 ? bySeverity : (left.itemId < right.itemId ? -1 : left.itemId > right.itemId ? 1 : 0);
    });
}

export function countBatchReviewQueueByCategory(
  items: readonly AutomationReviewQueueItem[],
): Readonly<Record<AutomationReviewCategory, number>> {
  const counts: Record<AutomationReviewCategory, number> = {
    automation_candidate: 0,
    write_gate: 0,
    ai_suggestion: 0,
    card_change: 0,
    review_issue: 0,
  };
  for (const item of items) {
    counts[item.category] += 1;
  }
  return counts;
}

export function summarizeBatchReviewQueue(items: readonly AutomationReviewQueueItem[]): {
  readonly total: number;
  readonly high: number;
  readonly categories: readonly AutomationReviewCategory[];
  readonly severities: readonly AutomationReviewSeverity[];
} {
  const counts = countBatchReviewQueueByCategory(items);
  return {
    total: items.length,
    high: items.filter((item) => item.severity === 'high').length,
    categories: AUTOMATION_REVIEW_CATEGORIES.filter((category) => counts[category] > 0),
    severities: AUTOMATION_REVIEW_SEVERITIES.filter((severity) =>
      items.some((item) => item.severity === severity),
    ),
  };
}
