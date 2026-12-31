import { useState } from 'react';
import type { ConsistencyIssue, RuleSeverity, SceneTimelineEntry } from '../../core/consistency/rule-engine';
import { ConsistencyIssueList } from './ConsistencyIssueList';
import './review-ui.css';

export interface IssueLocationPayload {
  readonly sceneId: string | null;
  readonly narrativeOrder: number;
  readonly suppressionKey: string;
  readonly issue: ConsistencyIssue;
}

export interface ReviewPanelProps {
  readonly issues: readonly ConsistencyIssue[];
  readonly scenes: readonly SceneTimelineEntry[];
  readonly suppressedKeys: readonly string[];
  readonly onLocateOriginal: (issue: ConsistencyIssue) => void;
  readonly onLocateIssue?: (location: IssueLocationPayload) => void;
  readonly onSuppressIssues: (suppressionKeys: readonly string[]) => void;
  readonly onRestoreSuppressedKey?: (suppressionKey: string) => void;
  readonly disabled?: boolean;
}

const SEVERITIES: readonly RuleSeverity[] = ['error', 'warning', 'info'];

export function ReviewPanel({
  issues,
  scenes,
  suppressedKeys,
  onLocateOriginal,
  onLocateIssue,
  onSuppressIssues,
  onRestoreSuppressedKey,
  disabled = false,
}: ReviewPanelProps) {
  const [activeView, setActiveView] = useState<'issues' | 'summary'>('issues');
  const counts = SEVERITIES.map((severity) => ({
    severity,
    count: issues.filter((issue) => issue.severity === severity).length,
  }));
  const sceneNodesById = new Map(scenes.map((scene) => [scene.sceneId, scene]));

  const handleLocateOriginal = (issue: ConsistencyIssue) => {
    const resolvedScene = issue.sceneId === null ? undefined : sceneNodesById.get(issue.sceneId);
    const location: IssueLocationPayload = {
      // 一致性问题可能没有 sceneId；此时按叙事顺序回退到对应场景表项。
      sceneId: issue.sceneId ?? resolvedScene?.sceneId ?? null,
      narrativeOrder: resolvedScene?.narrativeOrder ?? issue.narrativeOrder,
      suppressionKey: issue.suppressionKey,
      issue,
    };
    onLocateIssue?.(location);
    onLocateOriginal(issue);
  };

  return (
    <section className="review-ui" aria-label="审稿与一致性">
      <div className="review-ui__actions" role="tablist" aria-label="审稿视图">
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'issues'}
          onClick={() => setActiveView('issues')}
        >
          一致性问题清单（<span className="xi-numeric">{issues.length}</span>）
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'summary'}
          onClick={() => setActiveView('summary')}
        >
          规则概览
        </button>
      </div>

      {activeView === 'issues' ? (
        <ConsistencyIssueList
          issues={issues}
          scenes={scenes}
          suppressedKeys={suppressedKeys}
          onLocateOriginal={handleLocateOriginal}
          onSuppressIssue={onSuppressIssues}
          onRestoreSuppressedKey={onRestoreSuppressedKey}
          disabled={disabled}
        />
      ) : (
        <div className="history-ui__section">
          <h3>当前检查结果</h3>
          <p className="review-ui__meta">
            {counts.map((entry) => (
              <span key={entry.severity}>
                {entry.severity} <span className="xi-numeric">{entry.count}</span>{' · '}
              </span>
            ))}
            已抑制 <span className="xi-numeric">{suppressedKeys.length}</span>
          </p>
          <p className="review-ui__meta">
            待确认队列汇总 AI 建议块与卡片增量事实；采纳结果须经人工裁决，绝不静默改正文或角色卡。
          </p>
        </div>
      )}
    </section>
  );
}
