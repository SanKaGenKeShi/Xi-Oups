import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CheckInAdvancedDisplay,
  CheckInMilestonesDisplay,
  CheckInMilestonesPanel,
  CheckInStreakDisplay,
  CheckInStreakPanel,
  YearHeatmapDisplay,
  YearHeatmapPanel,
} from './check-in-advanced';
import {
  computeCheckInMilestones,
  computeStreakDays,
  computeYearHeatmapData,
  DEFAULT_CHECK_IN_MILESTONES,
  getHeatmapLevel,
  type DailyWritingRecord,
  type MilestoneDefinition,
} from './check-in-stats';

const today = new Date(2027, 0, 10);

function makeRecords(startDay: number, count: number, words = 600): DailyWritingRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(2027, 0, startDay + index);
    const isoDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { date: isoDate, words, minutes: 20 };
  });
}

describe('F10.2 打卡里程碑与热力图分级', () => {
  it('仅当前连续段授予里程碑，达成日期取连续段起点', () => {
    const records = makeRecords(4, 7, 600);
    const summary = computeCheckInMilestones(records, today);
    expect(summary.streakDays).toBe(7);
    expect(summary.reachedCount).toBe(2);
    expect(summary.milestones[0].achievedDate).toBe('2027-01-08');
    expect(summary.milestones[1].achievedDate).toBe('2027-01-04');
    expect(summary.milestones[2].reached).toBe(false);
  });

  it('中断后的历史连续段与未来日期不授予里程碑', () => {
    const records = [...makeRecords(1, 10, 600), { date: '2027-01-15', words: 999, minutes: 30 }];
    const summary = computeCheckInMilestones(records, today);
    expect(summary.streakDays).toBe(10);
    expect(summary.reachedCount).toBe(2);
    expect(summary.milestones[2].reached).toBe(false);
  });

  it('今日未打卡但连续段截至昨日时按昨日回溯并标记达成日期', () => {
    const records = makeRecords(7, 3, 600);
    const summary = computeCheckInMilestones(records, today);
    expect(summary.streakDays).toBe(3);
    expect(summary.milestones[0].achievedDate).toBe('2027-01-07');
  });

  it('支持自定义里程碑定义', () => {
    const definitions: readonly MilestoneDefinition[] = [
      { milestoneId: 'streak-2', label: '连续 2 天', targetDays: 2 },
    ];
    const summary = computeCheckInMilestones(makeRecords(9, 2, 600), today, definitions);
    expect(summary.reachedCount).toBe(1);
    expect(summary.milestones[0].achievedDate).toBe('2027-01-09');
    expect(DEFAULT_CHECK_IN_MILESTONES.length).toBe(4);
  });

  it('热力图按每日字数分级', () => {
    expect(getHeatmapLevel(0)).toBe(0);
    expect(getHeatmapLevel(1)).toBe(1);
    expect(getHeatmapLevel(500)).toBe(2);
    expect(getHeatmapLevel(1500)).toBe(3);
    expect(getHeatmapLevel(3000)).toBe(4);
  });
});

describe('F10.2 只读展示组件', () => {
  const records = makeRecords(4, 7, 600);

  it('展示连续天数、年度热力图与里程碑，不提供写入控件', () => {
    const html = renderToStaticMarkup(
      createElement(CheckInAdvancedDisplay, { dailyRecords: records, dailyGoalWords: 500, today }),
    );
    expect(html).toContain('当前连续');
    expect(html).toContain('7 天');
    expect(html).toContain('2027 年写作热力图');
    expect(html).toContain('data-date="2027-01-04"');
    expect(html).toContain('data-level="2"');
    expect(html).toContain('已达成 · 2027年1月4日');
    expect(html).toContain('达标天数（每日 500 字）');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<input');
  });

  it('派生组件与汇总组件一致，年度热力图可指定年份', () => {
    const streakHtml = renderToStaticMarkup(
      createElement(CheckInStreakPanel, { dailyRecords: records, dailyGoalWords: 500, today }),
    );
    const milestoneHtml = renderToStaticMarkup(
      createElement(CheckInMilestonesPanel, { dailyRecords: records, dailyGoalWords: 500, today }),
    );
    expect(streakHtml).toContain('7 天');
    expect(milestoneHtml).toContain('里程碑（已达成 2/4）');
    const yearHtml = renderToStaticMarkup(
      createElement(YearHeatmapPanel, { dailyRecords: records, dailyGoalWords: 500, year: 2028 }),
    );
    expect(yearHtml).toContain('2028 年写作热力图');
    expect(yearHtml).toContain('data-date="2028-12-31"');
  });
});

describe('F10.2 连续打卡/热力图/里程碑纯展示基元', () => {
  const records = makeRecords(4, 7, 600);
  const todayForStats = new Date(2027, 0, 10);

  it('基元组件只接收已计算数值，与汇总展示一致且不回写真源', () => {
    const streakHtml = renderToStaticMarkup(
      createElement(CheckInStreakDisplay, {
        streakDays: computeStreakDays(records, todayForStats),
        activeDays: 7,
        goalReachedDays: 7,
        dailyGoalWords: 500,
      }),
    );
    const heatmapData = computeYearHeatmapData(records, 2027);
    const heatmapHtml = renderToStaticMarkup(
      createElement(YearHeatmapDisplay, {
        year: 2027,
        cells: heatmapData.cells,
        activeDays: heatmapData.activeDays,
        totalWords: heatmapData.totalWords,
      }),
    );
    const summary = computeCheckInMilestones(records, todayForStats);
    const milestoneHtml = renderToStaticMarkup(
      createElement(CheckInMilestonesDisplay, {
        milestones: summary.milestones,
        streakDays: summary.streakDays,
      }),
    );
    expect(streakHtml).toContain('7 天');
    expect(heatmapHtml).toContain('data-date="2027-01-04"');
    expect(milestoneHtml).toContain('已达成 · 2027年1月4日');
    expect(streakHtml + heatmapHtml + milestoneHtml).not.toContain('<button');
    expect(streakHtml + heatmapHtml + milestoneHtml).not.toContain('<input');
  });

  it('紧凑模式各面板只渲染对应分区', () => {
    const streakHtml = renderToStaticMarkup(
      createElement(CheckInStreakPanel, { dailyRecords: records, dailyGoalWords: 500, today: todayForStats, compact: true }),
    );
    const heatmapHtml = renderToStaticMarkup(
      createElement(YearHeatmapPanel, { dailyRecords: records, dailyGoalWords: 500, today: todayForStats, year: 2027, compact: true }),
    );
    const milestoneHtml = renderToStaticMarkup(
      createElement(CheckInMilestonesPanel, { dailyRecords: records, dailyGoalWords: 500, today: todayForStats, compact: true }),
    );
    expect(streakHtml).toContain('连续打卡');
    expect(streakHtml).not.toContain('写作热力图');
    expect(heatmapHtml).toContain('2027 年写作热力图');
    expect(heatmapHtml).not.toContain('打卡里程碑');
    expect(milestoneHtml).toContain('里程碑（已达成 2/4）');
    expect(milestoneHtml).not.toContain('连续打卡');
  });
});
