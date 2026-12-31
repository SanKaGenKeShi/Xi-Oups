import type { FormatPreset } from "../manuscript/format-preset";
import { escapeCsvCell } from "./fountain-exporter";
import type { ExportManuscript, ExportOptions } from "./export-options";
import { flattenExportEntries } from "./export-manuscript";
import { parsePresetScreenplayLines } from "./preset-line-parser";

export interface PresetMappedLine {
  elementId: string;
  fountainElementName: string;
  fdxParagraphType: string;
  text: string;
}

export interface PresetExportMappingResult {
  presetId: string;
  lines: PresetMappedLine[];
  csvContent: string;
  cssClassPrefix: string;
}

export function serializeCsvCell(cell: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  return escapeCsvCell(neutralized);
}

function serializeCsv(rows: string[][]): string {
  return rows.map((row) => row.map(serializeCsvCell).join(",")).join("\r\n") + "\r\n";
}

export function mapSceneLinesByPreset(
  sceneText: string,
  preset: FormatPreset,
  scenePathHint?: string,
): PresetMappedLine[] {
  const lines = parsePresetScreenplayLines(sceneText.replace(/\r\n?/g, "\n").split("\n"), preset, scenePathHint);
  return lines
    .filter((line) => line.text.trim().length > 0)
    .map((line) => ({
      elementId: line.elementId,
      fountainElementName: preset.exportMapping.fountainElementName[line.elementId] ?? line.elementId,
      fdxParagraphType: preset.exportMapping.fdxParagraphType[line.elementId] ?? line.elementId,
      text: line.text,
    }));
}

export function renderMappedLinesAsCsv(
  mappedLines: PresetMappedLine[],
  preset: FormatPreset,
  sceneTitle?: string,
): string {
  const columns = preset.exportMapping.csvColumns;
  if (columns.length === 0) {
    return serializeCsv([
      ["场景", "元素", "文本"],
      ...mappedLines.map((line) => [sceneTitle ?? "", line.elementId, line.text]),
    ]);
  }
  const includeSceneColumn = preset.mode === "storyboard" && sceneTitle !== undefined;
  const rows: string[][] = [
    [...(includeSceneColumn ? ["场景"] : []), ...columns.map((column) => column.columnName)],
  ];
  for (const mappedLine of mappedLines) {
    const row = columns.map((column) =>
      column.sourceElementId === mappedLine.elementId ? mappedLine.text : "",
    );
    if (includeSceneColumn && sceneTitle !== undefined) {
      rows.push([sceneTitle, ...row]);
    } else if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }
  return serializeCsv(rows);
}

export function exportByPresetMapping(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: Partial<ExportOptions> = {},
): PresetExportMappingResult {
  const entries = flattenExportEntries(
    manuscript,
    options.chapterTitleTemplate ?? "{act}/{sequence}/{scene}",
  );
  const lines: PresetMappedLine[] = [];
  const csvRows: string[][] = [];
  const columns = preset.exportMapping.csvColumns;
  const includeSceneColumn = preset.mode === "storyboard";
  if (columns.length > 0) {
    csvRows.push([
      ...(includeSceneColumn ? ["场景"] : []),
      ...columns.map((column) => column.columnName),
    ]);
  }

  for (const entry of entries) {
    if (entry.level !== "scene") {
      continue;
    }
    const mappedSceneLines = mapSceneLinesByPreset(entry.text, preset, entry.relativePath);
    lines.push(...mappedSceneLines);

    if (columns.length === 0) {
      continue;
    }
    for (const mappedLine of mappedSceneLines) {
      const row = columns.map((column) =>
        column.sourceElementId === mappedLine.elementId ? mappedLine.text : "",
      );
      csvRows.push(includeSceneColumn ? [entry.sceneTitle, ...row] : row);
    }
  }

  return {
    presetId: preset.presetId,
    lines,
    csvContent: columns.length > 0 ? serializeCsv(csvRows) : "",
    cssClassPrefix: preset.exportMapping.cssClassPrefix,
  };
}
