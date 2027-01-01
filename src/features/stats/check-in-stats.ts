export interface DailyWritingRecord {
  readonly date: string;
  readonly words: number;
  readonly minutes: number;
}

export interface YearHeatmapCell {
  readonly date: string;
  readonly label: string;
  readonly words: number;
}

export interface YearHeatmapData {
  readonly year: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly cells: readonly YearHeatmapCell[];
  readonly activeDays: number;
  readonly totalWords: number;
}

export interface MilestoneDefinition {
  readonly milestoneId: string;
  readonly label: string;
  readonly targetDays: number;
}

export interface MilestoneStatus extends MilestoneDefinition {
  readonly reached: boolean;
  readonly achievedDate?: string;
}

export interface CheckInMilestoneSummary {
  readonly streakDays: number;
  readonly milestones: readonly MilestoneStatus[];
  readonly reachedCount: number;
}

export const DEFAULT_CHECK_IN_MILESTONES: readonly MilestoneDefinition[] = [
  { milestoneId: "streak-3", label: "连续 3 天", targetDays: 3 },
  { milestoneId: "streak-7", label: "连续 7 天", targetDays: 7 },
  { milestoneId: "streak-30", label: "连续 30 天", targetDays: 30 },
  { milestoneId: "streak-100", label: "连续 100 天", targetDays: 100 },
];

export const HEATMAP_WORD_LEVELS = [0, 1, 500, 1500, 3000] as const;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 本地日历日字符串避免 UTC 偏移把深夜写作算到前一天。 */
export function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatChineseDate(dateText: string): string {
  const matched = ISO_DATE_PATTERN.exec(dateText);
  if (matched === null) {
    return dateText;
  }
  return `${Number(matched[1])}年${Number(matched[2])}月${Number(matched[3])}日`;
}

/** 连续天数从当日或昨日的有效打卡向前回溯，未来日期与零字数日期均不续接。 */
export function computeStreakDays(
  records: readonly DailyWritingRecord[],
  today: Date = new Date(),
): number {
  const wordsByDate = aggregateWordsByDate(records);
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayIso = formatLocalIsoDate(cursor);
  if ((wordsByDate.get(todayIso) ?? 0) <= 0) {
    cursor.setDate(cursor.getDate() - 1);
    if ((wordsByDate.get(formatLocalIsoDate(cursor)) ?? 0) <= 0) {
      return 0;
    }
  }

  let streakDays = 0;
  while ((wordsByDate.get(formatLocalIsoDate(cursor)) ?? 0) > 0) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streakDays;
}

function aggregateWordsByDate(records: readonly DailyWritingRecord[]): Map<string, number> {
  const wordsByDate = new Map<string, number>();
  for (const record of records) {
    if (ISO_DATE_PATTERN.test(record.date)) {
      wordsByDate.set(record.date, (wordsByDate.get(record.date) ?? 0) + Math.max(0, record.words));
    }
  }
  return wordsByDate;
}

/** 年度热力图按自然年逐日展开，中文日期用于悬浮提示；零记录返回完整年份零值格。 */
export function computeYearHeatmapData(
  records: readonly DailyWritingRecord[],
  year: number = new Date().getFullYear(),
): YearHeatmapData {
  const wordsByDate = aggregateWordsByDate(records);
  const cells: YearHeatmapCell[] = [];
  const cursor = new Date(year, 0, 1);
  while (cursor.getFullYear() === year) {
    const date = formatLocalIsoDate(cursor);
    const words = wordsByDate.get(date) ?? 0;
    cells.push({ date, label: formatChineseDate(date), words });
    cursor.setDate(cursor.getDate() + 1);
  }

  let activeDays = 0;
  let totalWords = 0;
  for (const cell of cells) {
    if (cell.words > 0) {
      activeDays += 1;
      totalWords += cell.words;
    }
  }

  return {
    year,
    startDate: formatLocalIsoDate(new Date(year, 0, 1)),
    endDate: formatLocalIsoDate(new Date(year, 11, 31)),
    cells,
    activeDays,
    totalWords,
  };
}

export function getHeatmapLevel(words: number): number {
  let level = 0;
  for (let index = 1; index < HEATMAP_WORD_LEVELS.length; index += 1) {
    if (words >= HEATMAP_WORD_LEVELS[index]) {
      level = index;
    }
  }
  return level;
}

/** 中断的连续段不授予里程碑；达成日期取该连续段起点，未来日期不计入。 */
export function computeCheckInMilestones(
  records: readonly DailyWritingRecord[],
  today: Date = new Date(),
  definitions: readonly MilestoneDefinition[] = DEFAULT_CHECK_IN_MILESTONES,
): CheckInMilestoneSummary {
  const wordsByDate = aggregateWordsByDate(records);
  const todayCursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayIso = formatLocalIsoDate(todayCursor);
  const anchor = new Date(todayCursor.getFullYear(), todayCursor.getMonth(), todayCursor.getDate());
  if ((wordsByDate.get(todayIso) ?? 0) <= 0) {
    anchor.setDate(anchor.getDate() - 1);
  }
  const streakDates: string[] = [];
  while ((wordsByDate.get(formatLocalIsoDate(anchor)) ?? 0) > 0) {
    streakDates.push(formatLocalIsoDate(anchor));
    anchor.setDate(anchor.getDate() - 1);
  }
  streakDates.reverse();

  const streakDays = streakDates.length;
  const milestones = definitions.map((definition) => {
    const reached = streakDays >= definition.targetDays;
    return {
      ...definition,
      reached,
      ...(reached ? { achievedDate: streakDates[streakDays - definition.targetDays] } : {}),
    };
  });

  return {
    streakDays,
    milestones,
    reachedCount: milestones.filter((milestone) => milestone.reached).length,
  };
}
