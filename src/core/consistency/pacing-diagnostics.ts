import { z } from "zod";

export const PacingSceneInputSchema = z.object({
  sceneId: z.string().min(1),
  chapterLabel: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  text: z.string().default(""),
  tension: z.number().int().min(1).max(5).nullable().default(null),
  viewpointCharacterId: z.string().nullable().default(null),
});
export type PacingSceneInput = z.input<typeof PacingSceneInputSchema>;

export const PacingThresholdsSchema = z
  .object({
    minChapterWords: z.number().int().nonnegative().default(300),
    maxChapterWords: z.number().int().nonnegative().default(6000),
    maxSceneChangesPerChapter: z.number().int().nonnegative().default(4),
    minDialogueRatio: z.number().min(0).max(1).default(0.2),
    maxDialogueRatio: z.number().min(0).max(1).default(0.75),
    minTensionSwing: z.number().min(0).max(4).default(1),
    maxClimaxInterval: z.number().int().positive().default(6),
  })
  .refine((thresholds) => thresholds.minChapterWords <= thresholds.maxChapterWords, {
    message: "minChapterWords 不能大于 maxChapterWords",
    path: ["maxChapterWords"],
  })
  .refine((thresholds) => thresholds.minDialogueRatio <= thresholds.maxDialogueRatio, {
    message: "minDialogueRatio 不能大于 maxDialogueRatio",
    path: ["maxDialogueRatio"],
  });
export type PacingThresholds = z.infer<typeof PacingThresholdsSchema>;

export const DEFAULT_PACING_THRESHOLDS: PacingThresholds = PacingThresholdsSchema.parse({});

export const PacingPointSchema = z.object({
  label: z.string().min(1),
  wordCount: z.number().int().nonnegative().optional(),
  tension: z.number().min(1).max(5).optional(),
  sceneChanges: z.number().int().nonnegative().optional(),
  dialogueRatio: z.number().min(0).max(100).optional(),
});
export type PacingPoint = z.infer<typeof PacingPointSchema>;

export const PacingDiagnosticCodeSchema = z.enum([
  "chapter_too_short",
  "chapter_too_long",
  "scene_switch_dense",
  "dialogue_ratio_low",
  "dialogue_ratio_high",
  "flat_tension",
  "climax_gap_long",
]);
export type PacingDiagnosticCode = z.infer<typeof PacingDiagnosticCodeSchema>;

export const PacingDiagnosticSeveritySchema = z.enum(["warning", "info"]);
export type PacingDiagnosticSeverity = z.infer<typeof PacingDiagnosticSeveritySchema>;

export const PacingDiagnosticSchema = z.object({
  code: PacingDiagnosticCodeSchema,
  severity: PacingDiagnosticSeveritySchema,
  chapterLabel: z.string().min(1),
  sceneId: z.string().nullable().default(null),
  message: z.string().min(1),
  measuredValue: z.number(),
  thresholdValue: z.number(),
});
export type PacingDiagnostic = z.infer<typeof PacingDiagnosticSchema>;

export const PacingReportSchema = z.object({
  pacingPoints: z.array(PacingPointSchema),
  diagnostics: z.array(PacingDiagnosticSchema),
  chapterCount: z.number().int().nonnegative(),
  sceneCount: z.number().int().nonnegative(),
  averageWordsPerChapter: z.number().nonnegative(),
  averageDialogueRatio: z.number().min(0).max(1),
  climaxIntervals: z.array(z.number().int().positive()),
});
export type PacingReport = z.infer<typeof PacingReportSchema>;

const CJK_CHARACTER = /[\u3400-\u9fff]/;
const LATIN_ALPHANUMERIC = /[A-Za-z0-9]/;
const DIALOGUE_LINE = /^[^\n:：]{1,24}[:：].+$/;
const NARRATIVE_SEPARATOR = /\r?\n\s*\r?\n/;

/** 中文按字、英文按词计数，标点与空白不计入篇幅，与 F10.1 字数口径保持一致。 */
export function countNarrativeWords(text: string): number {
  let count = 0;
  let latinRun = 0;
  for (const character of text) {
    if (CJK_CHARACTER.test(character)) {
      if (latinRun > 0) {
        count += 1;
        latinRun = 0;
      }
      count += 1;
    } else if (LATIN_ALPHANUMERIC.test(character)) {
      latinRun += 1;
    } else if (latinRun > 0) {
      count += 1;
      latinRun = 0;
    }
  }
  return count + (latinRun > 0 ? 1 : 0);
}

export function countDialogueLines(text: string): number {
  return text
    .split(/\r?\n/)
    .filter((line) => DIALOGUE_LINE.test(line.trim())).length;
}

/** 场景内的空行分段视为场景内节拍切换；场景间的切换按章节内场景数减一另计。 */
export function countSceneChanges(text: string): number {
  const paragraphs = text.trim().length === 0 ? [] : text.trim().split(NARRATIVE_SEPARATOR);
  return Math.max(0, paragraphs.length - 1);
}

export function computeDialogueRatio(text: string): number {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    return 0;
  }
  const dialogueLines = lines.filter((line) => DIALOGUE_LINE.test(line.trim())).length;
  return dialogueLines / lines.length;
}

interface ChapterAccumulator {
  chapterLabel: string;
  sceneIds: string[];
  wordCount: number;
  dialogueLines: number;
  totalLines: number;
  sceneChanges: number;
  tensionSum: number;
  tensionCount: number;
}

function makeDiagnostic(
  code: PacingDiagnosticCode,
  severity: PacingDiagnosticSeverity,
  chapterLabel: string,
  sceneId: string | null,
  message: string,
  measuredValue: number,
  thresholdValue: number,
): PacingDiagnostic {
  return PacingDiagnosticSchema.parse({
    code,
    severity,
    chapterLabel,
    sceneId,
    message,
    measuredValue,
    thresholdValue,
  });
}

/**
 * 节奏诊断只依据文本与场景卡张力求值，不修改正文；
 * 张力起伏以相邻章节平均张力差衡量，高潮间隔以达到 5 的章节间距衡量。
 */
export function diagnosePacing(
  scenes: readonly PacingSceneInput[],
  thresholds: PacingThresholds = DEFAULT_PACING_THRESHOLDS,
): PacingReport {
  const parsedScenes = z.array(PacingSceneInputSchema).parse(scenes);
  const parsedThresholds = PacingThresholdsSchema.parse(thresholds);
  const orderedScenes = [...parsedScenes].sort(
    (left, right) => left.narrativeOrder - right.narrativeOrder ||
    (left.sceneId < right.sceneId ? -1 : left.sceneId > right.sceneId ? 1 : 0),
  );

  const chapters = new Map<string, ChapterAccumulator>();
  for (const scene of orderedScenes) {
    let chapter = chapters.get(scene.chapterLabel);
    if (!chapter) {
      chapter = {
        chapterLabel: scene.chapterLabel,
        sceneIds: [],
        wordCount: 0,
        dialogueLines: 0,
        totalLines: 0,
        sceneChanges: 0,
        tensionSum: 0,
        tensionCount: 0,
      };
      chapters.set(scene.chapterLabel, chapter);
    }
    chapter.sceneIds.push(scene.sceneId);
    chapter.wordCount += countNarrativeWords(scene.text);
    chapter.dialogueLines += countDialogueLines(scene.text);
    chapter.totalLines += scene.text.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
    chapter.sceneChanges += 1 + countSceneChanges(scene.text);
    if (scene.tension !== null) {
      chapter.tensionSum += scene.tension;
      chapter.tensionCount += 1;
    }
  }

  const orderedChapters = [...chapters.values()];
  const diagnostics: PacingDiagnostic[] = [];
  const pacingPoints: PacingPoint[] = [];
  const averageTensionPerChapter: number[] = [];
  const climaxChapterIndexes: number[] = [];
  let totalDialogueRatio = 0;

  for (const chapter of orderedChapters) {
    const dialogueRatio =
      chapter.totalLines === 0 ? 0 : chapter.dialogueLines / chapter.totalLines;
    totalDialogueRatio += dialogueRatio;
    const averageTension =
      chapter.tensionCount === 0 ? undefined : chapter.tensionSum / chapter.tensionCount;
    averageTensionPerChapter.push(averageTension ?? 0);
    if (averageTension === 5) {
      climaxChapterIndexes.push(pacingPoints.length);
    }

    pacingPoints.push({
      label: chapter.chapterLabel,
      wordCount: chapter.wordCount,
      tension: averageTension,
      sceneChanges: chapter.sceneChanges,
      dialogueRatio: Math.round(dialogueRatio * 1000) / 10,
    });

    const firstSceneId = chapter.sceneIds[0] ?? null;
    if (chapter.wordCount < parsedThresholds.minChapterWords) {
      diagnostics.push(
        makeDiagnostic(
          "chapter_too_short",
          "info",
          chapter.chapterLabel,
          firstSceneId,
          `章节「${chapter.chapterLabel}」字数 ${chapter.wordCount} 低于下限 ${parsedThresholds.minChapterWords}`,
          chapter.wordCount,
          parsedThresholds.minChapterWords,
        ),
      );
    }
    if (chapter.wordCount > parsedThresholds.maxChapterWords) {
      diagnostics.push(
        makeDiagnostic(
          "chapter_too_long",
          "warning",
          chapter.chapterLabel,
          firstSceneId,
          `章节「${chapter.chapterLabel}」字数 ${chapter.wordCount} 超过上限 ${parsedThresholds.maxChapterWords}`,
          chapter.wordCount,
          parsedThresholds.maxChapterWords,
        ),
      );
    }
    if (chapter.sceneChanges > parsedThresholds.maxSceneChangesPerChapter) {
      diagnostics.push(
        makeDiagnostic(
          "scene_switch_dense",
          "warning",
          chapter.chapterLabel,
          firstSceneId,
          `章节「${chapter.chapterLabel}」场景切换 ${chapter.sceneChanges} 次，超过上限 ${parsedThresholds.maxSceneChangesPerChapter}`,
          chapter.sceneChanges,
          parsedThresholds.maxSceneChangesPerChapter,
        ),
      );
    }
    if (chapter.totalLines > 0 && dialogueRatio < parsedThresholds.minDialogueRatio) {
      diagnostics.push(
        makeDiagnostic(
          "dialogue_ratio_low",
          "info",
          chapter.chapterLabel,
          firstSceneId,
          `章节「${chapter.chapterLabel}」对白占比 ${(dialogueRatio * 100).toFixed(1)}% 低于下限 ${(parsedThresholds.minDialogueRatio * 100).toFixed(1)}%`,
          Math.round(dialogueRatio * 1000) / 10,
          Math.round(parsedThresholds.minDialogueRatio * 1000) / 10,
        ),
      );
    }
    if (chapter.totalLines > 0 && dialogueRatio > parsedThresholds.maxDialogueRatio) {
      diagnostics.push(
        makeDiagnostic(
          "dialogue_ratio_high",
          "info",
          chapter.chapterLabel,
          firstSceneId,
          `章节「${chapter.chapterLabel}」对白占比 ${(dialogueRatio * 100).toFixed(1)}% 超过上限 ${(parsedThresholds.maxDialogueRatio * 100).toFixed(1)}%`,
          Math.round(dialogueRatio * 1000) / 10,
          Math.round(parsedThresholds.maxDialogueRatio * 1000) / 10,
        ),
      );
    }
  }

  for (let index = 1; index < averageTensionPerChapter.length; index += 1) {
    const swing = Math.abs(averageTensionPerChapter[index] - averageTensionPerChapter[index - 1]);
    if (swing < parsedThresholds.minTensionSwing) {
      diagnostics.push(
        makeDiagnostic(
          "flat_tension",
          "info",
          orderedChapters[index].chapterLabel,
          orderedChapters[index].sceneIds[0] ?? null,
          `章节「${orderedChapters[index].chapterLabel}」与前一章张力起伏仅 ${swing.toFixed(1)}，低于阈值 ${parsedThresholds.minTensionSwing}`,
          Math.round(swing * 10) / 10,
          parsedThresholds.minTensionSwing,
        ),
      );
    }
  }

  const climaxIntervals: number[] = [];
  for (let index = 1; index < climaxChapterIndexes.length; index += 1) {
    const interval = climaxChapterIndexes[index] - climaxChapterIndexes[index - 1];
    climaxIntervals.push(interval);
    if (interval > parsedThresholds.maxClimaxInterval) {
      diagnostics.push(
        makeDiagnostic(
          "climax_gap_long",
          "warning",
          orderedChapters[climaxChapterIndexes[index]].chapterLabel,
          orderedChapters[climaxChapterIndexes[index]].sceneIds[0] ?? null,
          `两次张力高潮相隔 ${interval} 章，超过上限 ${parsedThresholds.maxClimaxInterval}`,
          interval,
          parsedThresholds.maxClimaxInterval,
        ),
      );
    }
  }

  const chapterCount = orderedChapters.length;
  return PacingReportSchema.parse({
    pacingPoints,
    diagnostics,
    chapterCount,
    sceneCount: orderedScenes.length,
    averageWordsPerChapter:
      chapterCount === 0 ? 0 : orderedChapters.reduce((sum, chapter) => sum + chapter.wordCount, 0) / chapterCount,
    averageDialogueRatio: chapterCount === 0 ? 0 : totalDialogueRatio / chapterCount,
    climaxIntervals,
  });
}
