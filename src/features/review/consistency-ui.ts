import type { RuleSeverity } from '../../core/consistency/rule-engine';
import type { ConsistencyIssue, SceneTimelineEntry } from '../../core/consistency/rule-engine';

export const SEVERITY_LABELS: Readonly<Record<RuleSeverity, string>> = {
  error: '错误',
  warning: '警告',
  info: '提示',
};

export const SEVERITY_ORDER: Readonly<Record<RuleSeverity, number>> = {
  error: 0,
  warning: 1,
  info: 2,
};

export interface ConsistencyFilter {
  readonly severity: RuleSeverity | 'all';
  readonly sceneId: string | 'all';
  readonly ruleId: string | 'all';
}

export const DEFAULT_CONSISTENCY_FILTER: Readonly<ConsistencyFilter> = {
  severity: 'all',
  sceneId: 'all',
  ruleId: 'all',
};

export function deduplicateSuppressionKeys(
  keys: readonly string[],
  existingKeys: readonly string[] = [],
): readonly string[] {
  const seen = new Set<string>(existingKeys);
  const unique: string[] = [];
  for (const key of keys) {
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(key);
    }
  }
  return unique;
}

export function applySuppressionKeys(
  issues: readonly ConsistencyIssue[],
  suppressedKeys: readonly string[],
): readonly ConsistencyIssue[] {
  const suppressed = new Set(suppressedKeys);
  return issues.filter((issue) => !suppressed.has(issue.suppressionKey));
}

export function filterConsistencyIssues(
  issues: readonly ConsistencyIssue[],
  filter: ConsistencyFilter,
  scenes: readonly SceneTimelineEntry[] = [],
): readonly ConsistencyIssue[] {
  const sceneNameById = new Map(scenes.map((scene) => [scene.sceneId, scene]));
  return issues
    .filter((issue) => filter.severity === 'all' || issue.severity === filter.severity)
    .filter((issue) => {
      if (filter.sceneId === 'all') {
        return true;
      }
      if (issue.sceneId === filter.sceneId) {
        return true;
      }
      const scene = sceneNameById.get(filter.sceneId);
      return scene !== undefined && issue.narrativeOrder === scene.narrativeOrder && issue.sceneId === null;
    })
    .filter((issue) => filter.ruleId === 'all' || issue.ruleId === filter.ruleId)
    .sort(
      (left, right) =>
        SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity] ||
        left.narrativeOrder - right.narrativeOrder ||
        (left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0),
    );
}

export function formatSceneLabel(
  sceneId: string | null,
  narrativeOrder: number,
  scenes: readonly SceneTimelineEntry[],
): string {
  const matched = sceneId === null ? undefined : scenes.find((scene) => scene.sceneId === sceneId);
  if (matched !== undefined) {
    return `叙事顺序 ${matched.narrativeOrder}`;
  }
  return `叙事顺序 ${narrativeOrder}`;
}
