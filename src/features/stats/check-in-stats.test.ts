import { describe, expect, it } from "vitest";
import {
  computeStreakDays,
  computeYearHeatmapData,
  formatChineseDate,
  formatLocalIsoDate,
  type DailyWritingRecord,
} from "./check-in-stats";

describe("F10.2 连续打卡与年度热力图", () => {
  const today = new Date(2027, 0, 1);

  it("中文日期与本地日历日格式化正确，零记录生成完整自然年零值格", () => {
    expect(formatLocalIsoDate(today)).toBe("2027-01-01");
    expect(formatChineseDate("2027-01-01")).toBe("2027年1月1日");
    expect(formatChineseDate("非法日期")).toBe("非法日期");

    const heatmap = computeYearHeatmapData([], 2027);
    expect(heatmap.cells.length).toBe(365);
    expect(heatmap.cells[0].date).toBe("2027-01-01");
    expect(heatmap.cells[0].label).toBe("2027年1月1日");
    expect(heatmap.cells[364].date).toBe("2027-12-31");
    expect(heatmap.activeDays).toBe(0);
    expect(heatmap.totalWords).toBe(0);
    expect(heatmap.cells.every((cell) => cell.words === 0)).toBe(true);
  });

  it("闰年热力图为 366 天并按日期汇总同日多次打卡", () => {
    const records: DailyWritingRecord[] = [
      { date: "2028-02-29", words: 500, minutes: 20 },
      { date: "2028-02-29", words: 300, minutes: 10 },
      { date: "2027-02-28", words: 999, minutes: 40 },
    ];
    const heatmap = computeYearHeatmapData(records, 2028);
    expect(heatmap.cells.length).toBe(366);
    expect(heatmap.activeDays).toBe(1);
    expect(heatmap.totalWords).toBe(800);
    expect(heatmap.cells.find((cell) => cell.date === "2028-02-29")?.words).toBe(800);
    expect(heatmap.cells.find((cell) => cell.date === "2028-02-29")?.label).toBe("2028年2月29日");
  });

  it("连续天数从今日向前逐日回溯，零字数日期中断", () => {
    const records: DailyWritingRecord[] = [
      { date: "2026-12-29", words: 100, minutes: 5 },
      { date: "2026-12-30", words: 200, minutes: 10 },
      { date: "2026-12-31", words: 300, minutes: 15 },
      { date: "2027-01-01", words: 400, minutes: 20 },
    ];
    expect(computeStreakDays(records, today)).toBe(4);
    expect(computeStreakDays([], today)).toBe(0);
  });

  it("今日未打卡但昨日有记录时按昨日回溯，若昨日也为空则不续接", () => {
    const records: DailyWritingRecord[] = [
      { date: "2026-12-30", words: 100, minutes: 5 },
      { date: "2026-12-31", words: 250, minutes: 12 },
      { date: "2027-01-01", words: 0, minutes: 0 },
    ];
    expect(computeStreakDays(records, today)).toBe(2);
    expect(computeStreakDays([{ date: "2026-12-30", words: 100, minutes: 5 }], today)).toBe(0);
  });

  it("未来日期与非法日期不影响连续天数与热力图汇总", () => {
    const records: DailyWritingRecord[] = [
      { date: "2027-01-02", words: 900, minutes: 30 },
      { date: "不是日期", words: 900, minutes: 30 },
    ];
    expect(computeStreakDays(records, today)).toBe(0);
    const heatmap = computeYearHeatmapData(records, 2027);
    expect(heatmap.totalWords).toBe(900);
    expect(heatmap.activeDays).toBe(1);
    expect(heatmap.cells.find((cell) => cell.date === "2027-01-02")?.words).toBe(900);
  });
});
