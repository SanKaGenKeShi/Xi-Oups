import { memo, useMemo } from 'react';
import { buildDurationAxisView, type DurationAxisView, type DurationAxisViewInput } from './duration-axis-view';
import './visualization.css';

export interface DurationAxisPanelProps extends DurationAxisViewInput {
  title?: string;
}

function formatClock(totalSeconds: number): string {
  const roundedSeconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(roundedSeconds / 3600);
  const minutes = Math.floor((roundedSeconds % 3600) / 60);
  const seconds = roundedSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export const DurationAxisPanel = memo(function DurationAxisPanel({
  title = '全片 / 单集时长与叙事双轴对照',
  duration,
  timelineEvents,
  axisContext,
  episodeOrderById,
}: DurationAxisPanelProps) {
  const view: DurationAxisView = useMemo(
    () => buildDurationAxisView({ duration, timelineEvents, axisContext, episodeOrderById }),
    [duration, timelineEvents, axisContext, episodeOrderById],
  );

  return (
    <section className="xi-duration-axis-panel" aria-label={title}>
      <h4 className="xi-visualization-title">{title}</h4>
      <div className="xi-duration-axis-panel__summary">
        <span>总时长 {formatClock(view.totalSeconds)}</span>
        <span>分钟 {view.totalMinutes.toFixed(2)}</span>
        <span>页数 {view.totalPages.toFixed(2)}</span>
        <span>倒叙场次 {view.comparison.flashbackEventIds.length}</span>
        <span>倒叙时长 {formatClock(view.flashbackSeconds)}</span>
      </div>
      <table className="xi-duration-axis-panel__table">
        <thead>
          <tr>
            <th>场景</th>
            <th>集</th>
            <th>时长</th>
            <th>页数</th>
            <th>叙事顺序</th>
            <th>故事时间</th>
            <th>双轴关系</th>
          </tr>
        </thead>
        <tbody>
          {view.rows.map((row) => (
            <tr key={row.sceneId}>
              <td>{row.sceneId}</td>
              <td>{row.episodeId ?? '—'}</td>
              <td>{formatClock(row.seconds)}</td>
              <td>{row.pages.toFixed(2)}</td>
              <td>{row.narrativeRank ?? '—'}</td>
              <td>{row.storyTimeRank ?? '未定时'}</td>
              <td>
                {row.isFlashback === true
                  ? '倒叙'
                  : row.isFlashback === false
                    ? '顺叙'
                    : row.axisRelation === 'overlap'
                      ? '区间相交'
                      : '无对照'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {view.anchorCycles.length > 0 && (
        <p className="xi-visualization-notice">故事时间锚点存在 {view.anchorCycles.length} 处成环，相关场次未参与故事轴排序。</p>
      )}
    </section>
  );
});
