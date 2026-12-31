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
  const wordsByDate = new Map<string, number>();
  for (const record of records) {
    if (ISO_DATE_PATTERN.test(record.date)) {
      wordsByDate.set(record.date, (wordsByDate.get(record.date) ?? 0) + Math.max(0, record.words));
    }
  }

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

/** 年度热力图按自然年逐日展开，中文日期用于悬浮提示；零记录返回完整年份零值格。 */
export function computeYearHeatmapData(
  records: readonly DailyWritingRecord[],
  year: number = new Date().getFullYear(),
): YearHeatmapData {
  const wordsByDate = new Map<string, number>();
  for (const record of records) {
    if (ISO_DATE_PATTERN.test(record.date)) {
      wordsByDate.set(record.date, (wordsByDate.get(record.date) ?? 0) + Math.max(0, record.words));
    }
  }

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
