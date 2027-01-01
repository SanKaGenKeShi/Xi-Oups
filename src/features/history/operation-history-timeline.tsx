import { useState } from 'react';
import { EventLogEntrySchema } from '../../core/model/log-schema';
import type { AdoptionStatus, EventLogEntry } from '../../core/model/log-schema';
import type { OperationHistoryEntry } from '../../core/ai/operation-history';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import '../review/review-ui.css';

const SOURCE_LABELS: Record<EventLogEntry['source'], string> = {
  human: '人工',
  ai: 'AI',
};

const ADOPTION_LABELS: Record<AdoptionStatus, string> = {
  pending: '待确认',
  accepted: '已采纳',
  rejected: '已拒绝',
  edited: '编辑后采纳',
  not_applicable: '不适用',
};

const OPERATION_STATUS_LABELS: Record<OperationHistoryEntry['status'], string> = {
  queued: '排队中',
  running: '运行中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

export type OperationHistoryTimelineFilter = 'all' | 'human' | 'ai';

export interface OperationHistoryTimelineProps {
  readonly eventLogEntries?: readonly EventLogEntry[];
  readonly operationHistory?: readonly OperationHistoryEntry[];
  readonly sourceFilter?: OperationHistoryTimelineFilter;
  readonly showOperationHistory?: boolean;
  readonly disabled?: boolean;
}

export interface OperationHistoryTimelineRow {
  readonly rowId: string;
  readonly occurredAt: string;
  readonly version: number | null;
  readonly source: EventLogEntry['source'] | 'ai-operation';
  readonly autonomyLevel: AutonomyLevel | null;
  readonly adoptionStatus: AdoptionStatus | null;
  readonly summary: string;
  readonly entityType: string | null;
}

const SENSITIVE_PATTERN = /(?:api[_-]?key|authorization|bearer|secret|token|password|cookie|x-api-key)\s*[:=]\s*(?:bearer\s+)?\S+/gi;

/** 事件摘要与操作历史均不承载密钥；对外部传入摘要做脱敏以防日志误带凭据。 */
export function sanitizeTimelineSummary(summary: string): string {
  return summary.replace(SENSITIVE_PATTERN, '[已脱敏]');
}

export function buildOperationTimelineRows(
  eventLogEntries: readonly EventLogEntry[],
  operationHistory: readonly OperationHistoryEntry[],
): OperationHistoryTimelineRow[] {
  const validatedEvents = eventLogEntries
    .map((entry) => EventLogEntrySchema.safeParse(entry))
    .filter((result) => result.success)
    .map((result) => result.data);

  const eventRows: OperationHistoryTimelineRow[] = validatedEvents.map((entry) => ({
    rowId: `event:${entry.id}`,
    occurredAt: entry.occurredAt,
    version: entry.version,
    source: entry.source,
    autonomyLevel: entry.autonomyLevel,
    adoptionStatus: entry.adoptionStatus,
    summary: sanitizeTimelineSummary(entry.summary),
    entityType: entry.entityType,
  }));

  const operationRows: OperationHistoryTimelineRow[] = operationHistory.map((entry) => ({
    rowId: `operation:${entry.entryId}`,
    occurredAt: entry.startedAt,
    version: null,
    source: 'ai-operation',
    autonomyLevel: entry.autonomyLevel,
    adoptionStatus: null,
    summary: sanitizeTimelineSummary(
      `${entry.slotId} · ${OPERATION_STATUS_LABELS[entry.status]} · 第 ${entry.attemptNumber} 次尝试`,
    ),
    entityType: 'ai-operation',
  }));

  return [...eventRows, ...operationRows].sort((first, second) =>
    second.occurredAt.localeCompare(first.occurredAt) ||
    (first.version ?? 0) - (second.version ?? 0) ||
    first.rowId.localeCompare(second.rowId),
  );
}

export function filterOperationTimelineRows(
  rows: readonly OperationHistoryTimelineRow[],
  sourceFilter: OperationHistoryTimelineFilter,
): OperationHistoryTimelineRow[] {
  if (sourceFilter === 'all') {
    return [...rows];
  }
  return rows.filter((row) => row.source === sourceFilter);
}

export function OperationHistoryTimeline({
  eventLogEntries = [],
  operationHistory = [],
  sourceFilter = 'all',
  showOperationHistory = true,
  disabled = false,
}: OperationHistoryTimelineProps) {
  const [localSourceFilter, setLocalSourceFilter] =
    useState<OperationHistoryTimelineFilter>(sourceFilter);
  const activeFilter = sourceFilter === 'all' ? localSourceFilter : sourceFilter;
  const allRows = buildOperationTimelineRows(
    eventLogEntries,
    showOperationHistory ? operationHistory : [],
  );
  const visibleRows = filterOperationTimelineRows(allRows, activeFilter);

  return (
    <section className="feature-panel" aria-label="操作历史与事件日志时间线">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">操作历史</h2>
        <p className="feature-panel__scope">F9.3 事件日志时间线（只读）</p>
      </header>

      <div className="workspace-panel__smart-views" aria-label="来源筛选">
        {(['all', 'human', 'ai'] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            disabled={disabled}
            aria-pressed={activeFilter === filter}
            onClick={() => setLocalSourceFilter(filter)}
          >
            {filter === 'all' ? '全部' : SOURCE_LABELS[filter]}
          </button>
        ))}
      </div>

      {visibleRows.length === 0 ? (
        <p className="feature-panel__scope">暂无操作记录</p>
      ) : (
        <ol aria-label="操作时间线">
          {visibleRows.map((row) => (
            <li key={row.rowId}>
              <span>{row.occurredAt}</span>
              {row.version !== null && <span>版本 {row.version}</span>}
              <span>
                {row.source === 'ai-operation'
                  ? 'AI 调用'
                  : SOURCE_LABELS[row.source]}
              </span>
              {row.autonomyLevel !== null && <span>{row.autonomyLevel}</span>}
              {row.adoptionStatus !== null && (
                <span>{ADOPTION_LABELS[row.adoptionStatus]}</span>
              )}
              <span>{row.summary}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
