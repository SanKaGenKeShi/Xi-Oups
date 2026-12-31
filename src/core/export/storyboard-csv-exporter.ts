import type { FormatPreset } from "../manuscript/format-preset";
import { escapeCsvCell } from "./fountain-exporter";
import { classifyScreenplayScene } from "./fountain-exporter";
import { flattenExportEntries } from "./export-manuscript";
import { resolveExportOptions, type ExportManuscript, type ExportOptions } from "./export-options";

export const STORYBOARD_CSV_UTF8_BOM = "\uFEFF";

/** 表格软件会把 = + - @ 开头的单元格当公式执行，前置单引号使其保持为文本。 */
export function escapeStoryboardCsvCell(cell: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  return escapeCsvCell(neutralized);
}

export function serializeStoryboardCsv(rows: string[][], includeBom: boolean): string {
  const body = rows.map((row) => row.map(escapeStoryboardCsvCell).join(",")).join("\r\n") + "\r\n";
  return (includeBom ? STORYBOARD_CSV_UTF8_BOM : "") + body;
}

export interface StoryboardCsvOptions extends Partial<ExportOptions> {
  includeBom?: boolean;
}

/** 列名与来源列全部来自 preset.exportMapping.csvColumns，不按模式硬编码分支。 */
export function exportStoryboardTableCsv(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: StoryboardCsvOptions = {},
): string {
  const resolved = resolveExportOptions(options);
  const includeBom = options.includeBom ?? true;
  const columns = preset.exportMapping.csvColumns;
  if (columns.length === 0) {
    return serializeStoryboardCsv([["场景", "元素", "文本"]], includeBom);
  }
  const sceneColumnName = preset.levelLabels.scene;
  const rows: string[][] = [[sceneColumnName, ...columns.map((column) => column.columnName)]];
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);

  for (const entry of entries) {
    if (entry.level !== "scene") {
      continue;
    }
    const classified = classifyScreenplayScene(
      {
        title: entry.sceneTitle,
        relativePath: entry.relativePath,
        lines: entry.text.replace(/\r\n?/g, "\n").split("\n"),
      },
      preset,
    );
    const grouped = new Map<string, string[]>();
    for (const line of classified) {
      if (line.text.trim().length === 0) {
        continue;
      }
      const bucket = grouped.get(line.elementId) ?? [];
      bucket.push(line.text.trim());
      grouped.set(line.elementId, bucket);
    }

    for (const [elementId, values] of grouped.entries()) {
      if (!columns.some((column) => column.sourceElementId === elementId)) {
        continue;
      }
      for (const value of values) {
        rows.push([
          entry.sceneTitle,
          ...columns.map((column) => (column.sourceElementId === elementId ? value : "")),
        ]);
      }
    }
  }

  return serializeStoryboardCsv(rows, includeBom);
}
