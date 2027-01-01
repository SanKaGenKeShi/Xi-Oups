import { useMemo } from 'react';
import {
  computeCheckInMilestones,
  computeYearHeatmapData,
  formatChineseDate,
  getHeatmapLevel,
  type DailyWritingRecord,
  type MilestoneDefinition,
} from './check-in-stats';
import './check-in-advanced.css';

export interface CheckInAdvancedDisplayProps {
  readonly dailyRecords: readonly DailyWritingRecord[];
  readonly dailyGoalWords: number;
  readonly today?: Date;
  readonly milestoneDefinitions?: readonly MilestoneDefinition[];
}

export interface CheckInStreakPanelProps extends CheckInAdvancedDisplayProps {}

export interface YearHeatmapPanelProps extends CheckInAdvancedDisplayProps {
  readonly year?: number;
}

export interface CheckInMilestonesPanelProps extends CheckInAdvancedDisplayProps {}

function useMilestoneSummary(
  dailyRecords: readonly DailyWritingRecord[],
  today: Date | undefined,
  definitions: readonly MilestoneDefinition[] | undefined,
) {
  const effectiveToday = today ?? new Date();
  const effectiveDefinitions = definitions;
  return useMemo(
    () =>
      effectiveDefinitions === undefined
        ? computeCheckInMilestones(dailyRecords, effectiveToday)
        : computeCheckInMilestones(dailyRecords, effectiveToday, effectiveDefinitions),
    [dailyRecords, effectiveToday, effectiveDefinitions],
  );
}

/** 只读展示连续打卡天数与年度热力图；数据由 App.tsx 传入，不回写真源。 */
export function CheckInAdvancedDisplay({
  dailyRecords,
  dailyGoalWords,
  today,
  milestoneDefinitions,
}: CheckInAdvancedDisplayProps) {
  const effectiveToday = today ?? new Date();
  const effectiveYear = effectiveToday.getFullYear();
  const milestoneSummary = useMilestoneSummary(dailyRecords, today, milestoneDefinitions);
  const heatmap = useMemo(
    () => computeYearHeatmapData(dailyRecords, effectiveYear),
    [dailyRecords, effectiveYear],
  );
  const goalReachedDays = useMemo(() => {
    const goal = Math.max(0, dailyGoalWords);
    if (goal <= 0) {
      return 0;
    }
    return heatmap.cells.filter((cell) => cell.words >= goal).length;
  }, [heatmap.cells, dailyGoalWords]);

  const leadingBlanks = new Date(effectiveYear, 0, 1).getDay();
  const trailingBlanks = (7 - ((leadingBlanks + heatmap.cells.length) % 7)) % 7;

  return (
    <div className="xi-checkin-advanced" aria-label="写作目标打卡进阶统计">
      <section className="xi-checkin-advanced__section" aria-label="连续打卡天数">
        <h3 className="xi-checkin-advanced__title">连续打卡</h3>
        <div className="xi-checkin-advanced__summary">
          <div className="xi-checkin-advanced__metric">
            <span className="xi-checkin-advanced__metric-label">当前连续</span>
            <strong className="xi-checkin-advanced__metric-value">{milestoneSummary.streakDays} 天</strong>
          </div>
          <div className="xi-checkin-advanced__metric">
            <span className="xi-checkin-advanced__metric-label">年度活跃天数</span>
            <strong className="xi-checkin-advanced__metric-value">{heatmap.activeDays} 天</strong>
          </div>
          <div className="xi-checkin-advanced__metric">
            <span className="xi-checkin-advanced__metric-label">达标天数（每日 {dailyGoalWords} 字）</span>
            <strong className="xi-checkin-advanced__metric-value">{goalReachedDays} 天</strong>
          </div>
        </div>
      </section>

      <section className="xi-checkin-advanced__section" aria-label="年度热力图">
        <h3 className="xi-checkin-advanced__title">{effectiveYear} 年写作热力图</h3>
        <div
          className="xi-checkin-advanced__heatmap-grid"
          role="img"
          aria-label={`${effectiveYear} 年写作热力图，活跃 ${heatmap.activeDays} 天，共 ${heatmap.totalWords} 字`}
        >
          {Array.from({ length: leadingBlanks }, (_, index) => (
            <span key={`leading-${index}`} className="xi-checkin-advanced__heatmap-cell xi-checkin-advanced__heatmap-cell--outside" />
          ))}
          {heatmap.cells.map((cell) => {
            const level = getHeatmapLevel(cell.words);
            return (
              <span
                key={cell.date}
                className="xi-checkin-advanced__heatmap-cell"
                data-date={cell.date}
                data-level={level}
                title={`${cell.label}：${cell.words} 字`}
              />
            );
          })}
          {Array.from({ length: trailingBlanks }, (_, index) => (
            <span key={`trailing-${index}`} className="xi-checkin-advanced__heatmap-cell xi-checkin-advanced__heatmap-cell--outside" />
          ))}
        </div>
        <div className="xi-checkin-advanced__legend">
          <span>少</span>
          <span className="xi-checkin-advanced__heatmap-cell" data-level="0" />
          <span className="xi-checkin-advanced__heatmap-cell" data-level="1" />
          <span className="xi-checkin-advanced__heatmap-cell" data-level="2" />
          <span className="xi-checkin-advanced__heatmap-cell" data-level="3" />
          <span className="xi-checkin-advanced__heatmap-cell" data-level="4" />
          <span>多</span>
          <span>活跃 {heatmap.activeDays} 天 · {heatmap.totalWords.toLocaleString('zh-CN')} 字</span>
        </div>
      </section>

      <section className="xi-checkin-advanced__section" aria-label="打卡里程碑">
        <h3 className="xi-checkin-advanced__title">里程碑（已达成 {milestoneSummary.reachedCount}/{milestoneSummary.milestones.length}）</h3>
        <ul className="xi-checkin-advanced__milestones">
          {milestoneSummary.milestones.map((milestone) => (
            <li
              key={milestone.milestoneId}
              className={`xi-checkin-advanced__milestone${milestone.reached ? ' xi-checkin-advanced__milestone--reached' : ''}`}
              data-reached={milestone.reached ? 'true' : 'false'}
            >
              <span className="xi-checkin-advanced__milestone-label">{milestone.label}</span>
              <span className="xi-checkin-advanced__milestone-state">
                {milestone.reached && milestone.achievedDate !== undefined
                  ? `已达成 · ${formatChineseDate(milestone.achievedDate)}`
                  : `还差 ${Math.max(0, milestone.targetDays - milestoneSummary.streakDays)} 天`}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function CheckInStreakPanel(props: CheckInStreakPanelProps) {
  return CheckInAdvancedDisplay(props);
}

export function YearHeatmapPanel({ year, ...props }: YearHeatmapPanelProps) {
  const effectiveToday = props.today ?? new Date();
  const displayToday = year === undefined ? effectiveToday : new Date(year, 11, 31);
  return <CheckInAdvancedDisplay {...props} today={displayToday} />;
}

export function CheckInMilestonesPanel(props: CheckInMilestonesPanelProps) {
  return CheckInAdvancedDisplay(props);
}
