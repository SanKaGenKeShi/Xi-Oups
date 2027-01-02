import { useState } from 'react';
import type { BookScanMode, BookScanReport } from '../../core/consistency/book-scan';
import type { RuleSetting } from '../../core/consistency/rule-settings';
import type { ConsistencyIssue, RuleSeverity, SceneTimelineEntry } from '../../core/consistency/rule-engine';
import { ConsistencyIssueList } from './ConsistencyIssueList';
import { RuleSettingsPanel } from './RuleSettingsPanel';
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
  readonly onScanBook?: (mode: BookScanMode) => void;
  readonly bookScanReport?: BookScanReport | null;
  readonly ruleSettings?: readonly RuleSetting[];
  readonly onToggleRule?: (ruleId: string, enabled: boolean) => void;
  readonly onChangeRuleSeverity?: (ruleId: string, severity: RuleSetting['severity']) => void;
  readonly onRestoreRuleSuppressedKey?: (ruleId: string, suppressionKey: string) => void;
  readonly disabled?: boolean;
}

const SEVERITIES: readonly RuleSeverity[] = ['error', 'warning', 'info'];

export function describeBookScanMode(mode: BookScanMode): string {
  return mode === 'light' ? '实时轻量扫描' : '全书批量扫描';
}

export function ReviewPanel({
  issues,
  scenes,
  suppressedKeys,
  onLocateOriginal,
  onLocateIssue,
  onSuppressIssues,
  onRestoreSuppressedKey,
  onScanBook,
  bookScanReport,
  ruleSettings,
  onToggleRule,
  onChangeRuleSeverity,
  onRestoreRuleSuppressedKey,
  disabled = false,
}: ReviewPanelProps) {
  const [activeView, setActiveView] = useState<'issues' | 'rules' | 'summary'>('issues');
  const [bookScanMode, setBookScanMode] = useState<BookScanMode>('full');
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
        {ruleSettings !== undefined && (
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'rules'}
            onClick={() => setActiveView('rules')}
          >
            规则配置（<span className="xi-numeric">{ruleSettings.filter((setting) => setting.enabled).length}</span>）
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'summary'}
          onClick={() => setActiveView('summary')}
        >
          规则概览
        </button>
      </div>

      {onScanBook !== undefined && (
        <div className="review-ui__actions" aria-label="全书扫描">
          <label>
            扫描模式
            <select
              aria-label="全书扫描模式"
              value={bookScanMode}
              onChange={(event) => setBookScanMode(event.target.value as BookScanMode)}
            >
              <option value="light">{describeBookScanMode('light')}</option>
              <option value="full">{describeBookScanMode('full')}</option>
            </select>
          </label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onScanBook(bookScanMode)}
          >
            {describeBookScanMode(bookScanMode)}
          </button>
          <span className="review-ui__meta">
            问题列表由扫描结果传入，正文真源不会被扫描改动。
          </span>
        </div>
      )}

      {bookScanReport !== undefined && bookScanReport !== null && (
        <p className="review-ui__meta" aria-label="全书扫描进度">
          {describeBookScanMode(bookScanReport.progress.mode)}：
          <span className="xi-numeric">{bookScanReport.progress.totalScenes}</span> 场景 ·
          错误 <span className="xi-numeric">{bookScanReport.counts.error}</span> /
          警告 <span className="xi-numeric">{bookScanReport.counts.warning}</span> /
          提示 <span className="xi-numeric">{bookScanReport.counts.info}</span> ·
          已处理 <span className="xi-numeric">{bookScanReport.progress.processedBatches}</span>/
          <span className="xi-numeric">{bookScanReport.progress.totalBatches}</span> 批
        </p>
      )}

      {activeView === 'rules' && ruleSettings !== undefined ? (
        <RuleSettingsPanel
          settings={ruleSettings}
          onToggleRule={onToggleRule}
          onChangeSeverity={onChangeRuleSeverity}
          onRestoreSuppressedKey={onRestoreRuleSuppressedKey}
          disabled={disabled}
        />
      ) : activeView === 'issues' ? (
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
