import { useState } from 'react';
import { PacingCurveChart, type PacingPoint } from '../visualization';
import '../editor/feature-ui.css';

export interface WordCountBreakdown {
  readonly total: number;
  readonly prose: number;
  readonly dialogue: number;
  readonly narration: number;
  readonly annotation: number;
}

export interface DailyWritingRecord {
  readonly date: string;
  readonly words: number;
  readonly minutes: number;
}

/** 字数按场景纯文本计数，中文按字、英文按词，排除标点与空白；勿混用 FTS 派生文本。 */
export interface WordCountMetrics {
  readonly chineseCharacters: number;
  readonly englishWords: number;
  readonly excludingPunctuation: number;
  readonly paragraphCount: number;
}

export interface WordCountReport {
  readonly reportText: string;
  readonly generatedAt: string;
  readonly metrics: WordCountMetrics;
  readonly breakdown: WordCountBreakdown;
  readonly dailyGoalWords: number;
  readonly dailyGoalMinutes?: number;
  readonly streakDays: number;
}

export interface DailyGoalState {
  readonly words: number;
  readonly minutes?: number;
}

export interface LengthComparisonSegment {
  readonly label: string;
  readonly words: number;
}

export interface StatsPanelProps {
  readonly wordCounts: WordCountBreakdown;
  readonly dailyGoalWords: number;
  readonly dailyGoalMinutes?: number;
  readonly dailyRecords: readonly DailyWritingRecord[];
  readonly pacingPoints?: readonly PacingPoint[];
  readonly onDailyGoalChange: (goal: { words: number; minutes?: number }) => void;
  readonly onOpenPacingCurve?: () => void;
  readonly wordCountMetrics?: WordCountMetrics;
  readonly lengthComparison?: readonly LengthComparisonSegment[];
  readonly savedDailyGoal?: DailyGoalState;
  readonly onExportWordCountReport?: (report: WordCountReport) => void;
}

const HEATMAP_DAYS = 84;
const CHINESE_CHARACTER_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g;
const ENGLISH_WORD_PATTERN = /[A-Za-z0-9]+(?:['\u2019-][A-Za-z0-9]+)*/g;
const PUNCTUATION_AND_SPACE_PATTERN = /[\p{P}\p{S}\s]/gu;

export function computeWordCountMetrics(text: string): WordCountMetrics {
  const chineseMatches = text.match(CHINESE_CHARACTER_PATTERN);
  const englishMatches = text.match(ENGLISH_WORD_PATTERN);
  const normalizedParagraphs = text.replace(/\r\n?/g, '\n').split('\n');
  const paragraphCount = normalizedParagraphs.filter((line) => line.trim().length > 0).length;
  return {
    chineseCharacters: chineseMatches?.length ?? 0,
    englishWords: englishMatches?.length ?? 0,
    excludingPunctuation: text.replace(PUNCTUATION_AND_SPACE_PATTERN, '').length,
    paragraphCount,
  };
}

export function estimateReadingMinutes(words: number): number {
  return Math.ceil(words / 300);
}

export function buildWordCountReport(input: {
  readonly metrics: WordCountMetrics;
  readonly breakdown: WordCountBreakdown;
  readonly dailyGoalWords: number;
  readonly dailyGoalMinutes?: number;
  readonly streakDays: number;
  readonly generatedAt: string;
}): WordCountReport {
  const lines = [
    'XiOpus 字数统计报表',
    `生成时间：${input.generatedAt}`,
    `中文字符：${input.metrics.chineseCharacters}`,
    `英文词：${input.metrics.englishWords}`,
    `排除标点：${input.metrics.excludingPunctuation}`,
    `段落数：${input.metrics.paragraphCount}`,
    `阅读时长（按每分钟 300 字估算）：${estimateReadingMinutes(input.metrics.excludingPunctuation)} 分钟`,
    `正文总字数：${input.breakdown.total}`,
    `对白：${input.breakdown.dialogue}`,
    `叙述：${input.breakdown.narration}`,
    `批注：${input.breakdown.annotation}`,
    `每日字数目标：${input.dailyGoalWords}`,
    ...(input.dailyGoalMinutes === undefined ? [] : [`每日时长目标：${input.dailyGoalMinutes} 分钟`]),
    `连续打卡：${input.streakDays} 天`,
  ];
  return {
    reportText: `${lines.join('\n')}\n`,
    generatedAt: input.generatedAt,
    metrics: input.metrics,
    breakdown: input.breakdown,
    dailyGoalWords: input.dailyGoalWords,
    dailyGoalMinutes: input.dailyGoalMinutes,
    streakDays: input.streakDays,
  };
}

function formatChineseDate(dateText: string): string {
  const [year, month, day] = dateText.split('-');
  if (year === undefined || month === undefined || day === undefined) {
    return dateText;
  }
  return `${year}年${Number(month)}月${Number(day)}日`;
}

export function StatsPanel({
  wordCounts,
  dailyGoalWords,
  dailyGoalMinutes,
  dailyRecords,
  pacingPoints = [],
  onDailyGoalChange,
  onOpenPacingCurve,
  wordCountMetrics,
  lengthComparison,
  savedDailyGoal,
  onExportWordCountReport,
}: StatsPanelProps) {
  const [isPacingVisible, setIsPacingVisible] = useState(false);
  const persistedGoalWords = savedDailyGoal?.words ?? dailyGoalWords;
  const persistedGoalMinutes = savedDailyGoal?.minutes ?? dailyGoalMinutes;
  const [goalInput, setGoalInput] = useState(String(persistedGoalWords));
  const [minutesInput, setMinutesInput] = useState(String(persistedGoalMinutes ?? ''));

  const latestRecord = dailyRecords[dailyRecords.length - 1];
  const todayWords = latestRecord?.words ?? 0;
  const goalRatio = persistedGoalWords > 0 ? Math.min(100, (todayWords / persistedGoalWords) * 100) : 0;
  let streakDays = 0;
  for (let index = dailyRecords.length - 1; index >= 0; index -= 1) {
    if (dailyRecords[index].words <= 0) {
      break;
    }
    streakDays += 1;
  }

  const recordsByDate = new Map(dailyRecords.map((record) => [record.date, record.words]));
  const heatmapCells = Array.from({ length: HEATMAP_DAYS }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (HEATMAP_DAYS - 1 - index));
    const isoDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { date: isoDate, words: recordsByDate.get(isoDate) ?? 0 };
  });

  const derivedMetrics: WordCountMetrics = wordCountMetrics ?? {
    chineseCharacters: wordCounts.total,
    englishWords: 0,
    excludingPunctuation: wordCounts.total,
    paragraphCount: 0,
  };
  const readingMinutes = estimateReadingMinutes(derivedMetrics.excludingPunctuation);
  const comparisonSegments = lengthComparison ?? [
    { label: '对白', words: wordCounts.dialogue },
    { label: '叙述', words: wordCounts.narration },
    { label: '批注', words: wordCounts.annotation },
  ];
  const maxComparisonWords = Math.max(
    1,
    ...comparisonSegments.map((segment) => Math.max(0, segment.words)),
  );

  const handleSaveGoal = () => {
    const parsedWords = Number(goalInput);
    if (!Number.isFinite(parsedWords) || parsedWords <= 0) {
      return;
    }
    const parsedMinutes = minutesInput.trim().length === 0 ? undefined : Number(minutesInput);
    if (parsedMinutes !== undefined && (!Number.isFinite(parsedMinutes) || parsedMinutes <= 0)) {
      return;
    }
    onDailyGoalChange({ words: Math.round(parsedWords), minutes: parsedMinutes });
  };

  const handleExportReport = () => {
    onExportWordCountReport?.(buildWordCountReport({
      metrics: derivedMetrics,
      breakdown: wordCounts,
      dailyGoalWords: persistedGoalWords,
      dailyGoalMinutes: persistedGoalMinutes,
      streakDays,
      generatedAt: new Date().toISOString(),
    }));
  };

  const handleTogglePacing = () => {
    const nextVisible = !isPacingVisible;
    setIsPacingVisible(nextVisible);
    onOpenPacingCurve?.();
  };

  return (
    <section
      className="xi-feature-panel"
      aria-label="统计与进度"
      data-word-count-source={wordCountMetrics === undefined ? 'breakdown-fallback' : 'scene-text'}
      data-goal-persisted={savedDailyGoal === undefined ? 'false' : 'true'}
      data-report-export-enabled={onExportWordCountReport === undefined ? 'false' : 'true'}
    >
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">统计与进度</h2>
        <p className="xi-feature-panel__scope">F10 统计与进度</p>
      </header>

      <section className="xi-feature-section" aria-label="字数统计">
        <h3 className="xi-feature-section__title">字数统计（按场景/章/卷/全书）</h3>
        <div className="xi-feature-grid">
          <div className="xi-feature-card">
            <span>正文总字数</span>
            <strong className="xi-numeric">{wordCounts.total.toLocaleString('zh-CN')} 字</strong>
          </div>
          <div className="xi-feature-card">
            <span>对白</span>
            <strong className="xi-numeric">{wordCounts.dialogue.toLocaleString('zh-CN')} 字</strong>
          </div>
          <div className="xi-feature-card">
            <span>叙述</span>
            <strong className="xi-numeric">{wordCounts.narration.toLocaleString('zh-CN')} 字</strong>
          </div>
          <div className="xi-feature-card">
            <span>批注</span>
            <strong className="xi-numeric">{wordCounts.annotation.toLocaleString('zh-CN')} 字</strong>
          </div>
        </div>
        <div className="xi-feature-grid" aria-label="三口径字数">
          <div className="xi-feature-card">
            <span>中文字符</span>
            <strong className="xi-numeric">{derivedMetrics.chineseCharacters.toLocaleString('zh-CN')}</strong>
          </div>
          <div className="xi-feature-card">
            <span>英文词</span>
            <strong className="xi-numeric">{derivedMetrics.englishWords.toLocaleString('zh-CN')}</strong>
          </div>
          <div className="xi-feature-card">
            <span>排除标点</span>
            <strong className="xi-numeric">{derivedMetrics.excludingPunctuation.toLocaleString('zh-CN')}</strong>
          </div>
          <div className="xi-feature-card">
            <span>段落数</span>
            <strong className="xi-numeric">{derivedMetrics.paragraphCount.toLocaleString('zh-CN')}</strong>
          </div>
          <div className="xi-feature-card">
            <span>阅读时长（每分钟 300 字估算）</span>
            <strong className="xi-numeric">{readingMinutes} 分钟</strong>
          </div>
        </div>
        <p className="xi-feature-section__hint">散文模式正文 <span className="xi-numeric">{wordCounts.prose.toLocaleString('zh-CN')}</span> 字</p>
        <div className="xi-feature-toolbar">
          <button
            className="xi-feature-button"
            type="button"
            disabled={onExportWordCountReport === undefined}
            onClick={handleExportReport}
          >
            导出字数报表
          </button>
          {onExportWordCountReport === undefined && (
            <span className="xi-feature-section__hint">未提供落盘回调时仅展示统计，不导出文件</span>
          )}
        </div>
      </section>

      <section className="xi-feature-section" aria-label="篇幅对比">
        <h3 className="xi-feature-section__title">篇幅对比条</h3>
        {comparisonSegments.map((segment) => (
          <div key={segment.label} className="xi-feature-progress" role="progressbar" aria-label={`篇幅对比：${segment.label}`} aria-valuenow={segment.words} aria-valuemin={0} aria-valuemax={maxComparisonWords}>
            <div className="xi-feature-progress__fill" style={{ width: `${(Math.max(0, segment.words) / maxComparisonWords) * 100}%` }} />
          </div>
        ))}
        <ul>
          {comparisonSegments.map((segment) => (
            <li key={segment.label}>
              {segment.label}：<span className="xi-numeric">{segment.words.toLocaleString('zh-CN')}</span> 字
            </li>
          ))}
        </ul>
      </section>

      <section className="xi-feature-section" aria-label="每日目标与打卡">
        <h3 className="xi-feature-section__title">每日目标与打卡</h3>
        <div className="xi-feature-toolbar">
          <label htmlFor="xi-stats-goal-words">每日字数目标</label>
          <input
            id="xi-stats-goal-words"
            className="xi-feature-input xi-numeric"
            type="number"
            min={1}
            value={goalInput}
            onChange={(event) => setGoalInput(event.target.value)}
          />
          <label htmlFor="xi-stats-goal-minutes">每日时长目标（分钟）</label>
          <input
            id="xi-stats-goal-minutes"
            className="xi-feature-input xi-numeric"
            type="number"
            min={1}
            value={minutesInput}
            onChange={(event) => setMinutesInput(event.target.value)}
          />
          <button className="xi-feature-button" type="button" onClick={handleSaveGoal}>
            保存目标
          </button>
          <span className="xi-feature-badge xi-numeric">连续 {streakDays} 天</span>
        </div>
        <p className="xi-feature-section__hint">
          {latestRecord === undefined
            ? `目标 ${persistedGoalWords.toLocaleString('zh-CN')} 字`
            : `${formatChineseDate(latestRecord.date)}：${todayWords.toLocaleString('zh-CN')} / ${persistedGoalWords.toLocaleString('zh-CN')} 字 · ${latestRecord.minutes} 分钟`}
        </p>
        <div
          className="xi-feature-progress"
          role="progressbar"
          aria-label="每日字数进度"
          aria-valuenow={Math.round(goalRatio)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="xi-feature-progress__fill" style={{ width: `${goalRatio}%` }} />
        </div>

        <div className="xi-feature-heatmap" aria-label="年度热力图">
          <h4 className="xi-feature-section__title">年度热力图（近 {HEATMAP_DAYS} 天）</h4>
          <div className="xi-feature-heatmap__grid">
            {heatmapCells.map((cell) => (
              <span
                key={cell.date}
                className={`xi-feature-heatmap__cell${cell.words > 0 ? ' xi-feature-heatmap__cell--filled' : ''}`}
                title={`${formatChineseDate(cell.date)}：${cell.words} 字`}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="xi-feature-section" aria-label="节奏曲线">
        <div className="xi-feature-toolbar">
          <h3 className="xi-feature-section__title">节奏曲线入口</h3>
          <button
            className={`xi-feature-button${isPacingVisible ? ' xi-feature-button--active' : ''}`}
            type="button"
            aria-expanded={isPacingVisible}
            onClick={handleTogglePacing}
          >
            {isPacingVisible ? '收起节奏曲线' : '查看节奏曲线'}
          </button>
        </div>
        {isPacingVisible && <PacingCurveChart points={[...pacingPoints]} />}
      </section>

      <p className="xi-feature-note">结构健康度含篇幅分布、视角占比、角色出场均衡与张力曲线，均为统计视图，不回写真源。</p>
    </section>
  );
}
