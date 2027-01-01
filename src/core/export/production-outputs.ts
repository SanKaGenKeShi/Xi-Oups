import type { FormatPreset } from "../manuscript/format-preset";
import { calculateSceneDuration } from "../manuscript/screenplay-duration";
import type { NodeStatus } from "../workspace/project-model";
import { flattenExportEntries } from "./export-manuscript";
import { escapeHtmlText, exportToHtml } from "./html-exporter";
import { resolveExportOptions, type ExportManuscript, type ExportOptions } from "./export-options";
import {
  buildPrintableDocument,
  type PdfPrintFlowOptions,
  type PrintableDocument,
} from "./pdf-print-flow";
import { parsePresetScreenplayLines } from "./preset-line-parser";

export interface ProductionSceneMeta {
  sceneId: string;
  viewpoint?: string;
  status?: NodeStatus;
  shootDay?: string;
  location?: string;
  narrativeOrder?: number;
}

export interface ProductionOptions extends Partial<ExportOptions> {
  secondsPerPage?: number;
  sceneMeta?: Readonly<Record<string, ProductionSceneMeta>>;
  sceneOrder?: readonly string[];
}

export interface SceneListRow {
  narrativeOrder: number;
  sceneId: string;
  sceneTitle: string;
  heading: string;
  viewpoint: string;
  status: NodeStatus;
  estimatedPages: number;
  estimatedSeconds: number;
  estimatedMinutes: number;
}

export interface DialogueStatRow {
  characterName: string;
  dialogueLines: number;
  dialogueCharacters: number;
}

export interface SceneListResult {
  rows: SceneListRow[];
  totalPages: number;
  totalSeconds: number;
}

export interface DialogueStatsResult {
  rows: DialogueStatRow[];
  totalDialogueLines: number;
  totalDialogueCharacters: number;
}

export interface CallSheetGroup {
  shootDay: string;
  scenes: SceneListRow[];
  estimatedSeconds: number;
  estimatedPages: number;
}

export interface CallSheetResult {
  projectTitle: string;
  groups: CallSheetGroup[];
  plainText: string;
  printableHtml: string;
}

const STATUS_LABELS: Readonly<Record<NodeStatus, string>> = {
  concept: "构思",
  draft: "草稿",
  first_draft_complete: "一稿完成",
  revising: "修订中",
  needs_patch: "待补",
  finalized: "定稿",
  discarded: "废弃",
};

export function formatNodeStatusLabel(status: NodeStatus): string {
  return STATUS_LABELS[status];
}

function orderedSceneEntries(
  manuscript: ExportManuscript,
  options: ProductionOptions,
): ReturnType<typeof flattenExportEntries> {
  const resolved = resolveExportOptions(options);
  const sceneEntries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate).filter(
    (entry) => entry.level === "scene",
  );
  if (options.sceneOrder === undefined || options.sceneOrder.length === 0) {
    return sceneEntries;
  }
  const rank = new Map<string, number>();
  options.sceneOrder.forEach((sceneId, index) => rank.set(sceneId, index));
  return [...sceneEntries].sort((left, right) => {
    const leftRank =
      rank.get(left.relativePath ?? "") ??
      rank.get(left.sceneTitle) ??
      rank.get(left.anchorId) ??
      Number.MAX_SAFE_INTEGER;
    const rightRank =
      rank.get(right.relativePath ?? "") ??
      rank.get(right.sceneTitle) ??
      rank.get(right.anchorId) ??
      Number.MAX_SAFE_INTEGER;
    return leftRank - rightRank;
  });
}

function resolveSceneMeta(
  meta: Readonly<Record<string, ProductionSceneMeta>> | undefined,
  sceneId: string,
  title: string,
  relativePath: string | undefined,
  narrativeOrder: number,
): ProductionSceneMeta | undefined {
  if (meta === undefined) {
    return undefined;
  }
  return (
    meta[sceneId] ??
    meta[`scene:${narrativeOrder}`] ??
    meta[String(narrativeOrder)] ??
    meta[title] ??
    meta[relativePath ?? ""]
  );
}

/** 场景清单按叙事顺序汇总场次标题、估算页数/时长、视点与状态；时长直接复用格式预设系数。 */
export function buildSceneList(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: ProductionOptions = {},
): SceneListResult {
  const sceneEntries = orderedSceneEntries(manuscript, options);
  const rows: SceneListRow[] = sceneEntries.map((entry, index) => {
    const narrativeOrder = index + 1;
    const lines = entry.text.replace(/\r\n?/g, "\n").split("\n");
    const classified = parsePresetScreenplayLines(lines, preset, entry.relativePath);
    const headingLine = classified.find(
      (line) =>
        (line.elementId === "sceneHeading" || line.elementId === "shotNumber") &&
        line.text.trim().length > 0,
    );
    const duration = calculateSceneDuration(
      { sceneId: entry.anchorId, lines },
      preset,
      {
        secondsPerPage: options.secondsPerPage,
        classifyLine: (line) =>
          classified.find((item) => item.text === line)?.elementId ??
          preset.lineElements[0].elementId,
      },
    );
    const meta = resolveSceneMeta(
      options.sceneMeta,
      entry.anchorId,
      entry.sceneTitle,
      entry.relativePath,
      narrativeOrder,
    );
    return {
      narrativeOrder,
      sceneId: entry.anchorId,
      sceneTitle: entry.sceneTitle,
      heading: headingLine?.text.trim() ?? entry.displayTitle,
      viewpoint: meta?.viewpoint ?? "未指定",
      status: meta?.status ?? "draft",
      estimatedPages: duration.pages,
      estimatedSeconds: duration.seconds,
      estimatedMinutes: duration.minutes,
    };
  });

  return {
    rows,
    totalPages: rows.reduce((sum, row) => sum + row.estimatedPages, 0),
    totalSeconds: rows.reduce((sum, row) => sum + row.estimatedSeconds, 0),
  };
}

/** 按角色统计台词行数与字数；台词行来自预设行元素分类的 dialogue 元素。 */
export function buildDialogueStats(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: ProductionOptions = {},
): DialogueStatsResult {
  const stats = new Map<string, DialogueStatRow>();
  const sceneEntries = orderedSceneEntries(manuscript, options);

  for (const entry of sceneEntries) {
    const lines = entry.text.replace(/\r\n?/g, "\n").split("\n");
    const classified = parsePresetScreenplayLines(lines, preset, entry.relativePath);
    for (let index = 0; index < classified.length; index += 1) {
      const line = classified[index];
      const isDialogueLine =
        line.elementId === "dialogue" ||
        (line.elementId === "action" &&
          classified[index - 1]?.elementId === "character" &&
          line.text.trim().length > 0);
      if (!isDialogueLine) continue;
      const previous = classified[index - 1];
      const characterName =
        previous?.elementId === "character" && previous.text.trim().length > 0
          ? previous.text.trim().replace(/^@/, "")
          : "未标注角色";
      const current = stats.get(characterName) ?? {
        characterName,
        dialogueLines: 0,
        dialogueCharacters: 0,
      };
      current.dialogueLines += 1;
      current.dialogueCharacters += line.text.replace(/\s/g, "").length;
      stats.set(characterName, current);
    }
  }

  const rows = [...stats.values()].sort(
    (left, right) =>
      right.dialogueLines - left.dialogueLines ||
      left.characterName.localeCompare(right.characterName, "en"),
  );
  return {
    rows,
    totalDialogueLines: rows.reduce((sum, row) => sum + row.dialogueLines, 0),
    totalDialogueCharacters: rows.reduce((sum, row) => sum + row.dialogueCharacters, 0),
  };
}

/** 拍摄通告单按天/场次分组，纯文本与可打印 HTML 均交给现有导出落盘链路。 */
export function buildCallSheet(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: ProductionOptions = {},
): CallSheetResult {
  const sceneList = buildSceneList(manuscript, preset, options);
  const sceneEntries = orderedSceneEntries(manuscript, options);
  const resolved = resolveExportOptions(options);
  const grouped = new Map<string, SceneListRow[]>();

  for (const row of sceneList.rows) {
    const meta = resolveSceneMeta(
      options.sceneMeta,
      row.sceneId,
      row.sceneTitle,
      sceneEntries[row.narrativeOrder - 1]?.relativePath,
      row.narrativeOrder,
    );
    const shootDay = meta?.shootDay ?? "待排期";
    const bucket = grouped.get(shootDay) ?? [];
    bucket.push(row);
    grouped.set(shootDay, bucket);
  }

  const groups: CallSheetGroup[] = [...grouped.entries()].map(([shootDay, scenes]) => ({
    shootDay,
    scenes,
    estimatedSeconds: scenes.reduce((sum, row) => sum + row.estimatedSeconds, 0),
    estimatedPages: scenes.reduce((sum, row) => sum + row.estimatedPages, 0),
  }));

  const textLines: string[] = [`拍摄通告单：${resolved.title}`];
  if (resolved.author.trim().length > 0) {
    textLines.push(`编剧：${resolved.author}`);
  }
  for (const group of groups) {
    textLines.push(`拍摄日：${group.shootDay}`);
    for (const row of group.scenes) {
      textLines.push(
        `  ${row.narrativeOrder}. ${row.heading}｜视点：${row.viewpoint}｜状态：${formatNodeStatusLabel(row.status)}｜约 ${row.estimatedPages.toFixed(2)} 页 / ${row.estimatedMinutes.toFixed(1)} 分钟`,
      );
    }
  }

  const printableHtml = exportToHtml(
    {
      volumes: [
        {
          volumeId: "call-sheet-volume",
          title: `拍摄通告单：${resolved.title}`,
          chapters: groups.map((group, index) => ({
            chapterId: `call-sheet-day-${index + 1}`,
            title: `拍摄日：${escapeHtmlText(group.shootDay)}`,
            scenes: group.scenes.map((row) => ({
              sceneId: row.sceneId,
              title: row.heading,
              text: `视点：${row.viewpoint}｜状态：${formatNodeStatusLabel(row.status)}｜约 ${row.estimatedPages.toFixed(2)} 页 / ${row.estimatedMinutes.toFixed(1)} 分钟`,
            })),
          })),
        },
      ],
    },
    { ...options, format: "pdf-html", includeToc: false, includeAppendix: false },
  );

  return {
    projectTitle: resolved.title,
    groups,
    plainText: textLines.join("\n") + "\n",
    printableHtml,
  };
}

/**
 * 打印预览仅把通告单排版结果交给系统打印另存为 PDF，不产出 PDF 字节，也不自动触发打印。
 */
export function buildCallSheetPrintPreview(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: ProductionOptions & PdfPrintFlowOptions = {},
): PrintableDocument {
  const callSheet = buildCallSheet(manuscript, preset, options);
  const printable = buildPrintableDocument(manuscript, preset, {
    ...options,
    format: "pdf-html",
    documentTitle: options.documentTitle ?? `拍摄通告单：${callSheet.projectTitle}`,
  });
  return {
    ...printable,
    html: callSheet.printableHtml,
    callContract: {
      ...printable.callContract,
      htmlDocument: callSheet.printableHtml,
    },
  };
}
