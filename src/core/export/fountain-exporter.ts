import type { FormatPreset } from "../manuscript/format-preset";
import { parsePresetScreenplayLines } from "./preset-line-parser";
import {
  applyChineseLineBreakRules,
  resolveExportOptions,
  type ExportManuscript,
  type ExportOptions,
} from "./export-options";
import { flattenExportEntries } from "./export-manuscript";

export interface ScreenplayLine {
  elementId: string;
  text: string;
}

export interface ScreenplaySceneInput {
  title: string;
  relativePath?: string;
  lines: string[];
}

const FOUNTAIN_FORCED_CHARACTER_PREFIX = "@";

export function escapeCsvCell(cell: string): string {
  const normalized = cell.replace(/\r\n?/g, "\n");
  if (/[",，\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

function neutralizeSpreadsheetFormula(cell: string): string {
  if (/^[=+\-@\t\r]/.test(cell)) {
    return `'${cell}`;
  }
  return cell;
}

export function serializeCsv(rows: string[][]): string {
  return (
    rows
      .map((row) => row.map((cell) => escapeCsvCell(neutralizeSpreadsheetFormula(cell))).join(","))
      .join("\r\n") + "\r\n"
  );
}

export function classifyScreenplayScene(
  scene: ScreenplaySceneInput,
  preset: FormatPreset,
): ScreenplayLine[] {
  return parsePresetScreenplayLines(scene.lines, preset, scene.relativePath);
}

function applyUppercaseRule(text: string, preset: FormatPreset, elementId: string): string {
  const element = preset.lineElements.find((candidate) => candidate.elementId === elementId);
  if (element?.uppercaseRule !== "always") {
    return text;
  }
  return /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(text) ? text : text.toUpperCase();
}

function needsCharacterPrefix(line: string, elementId: string, preset: FormatPreset): boolean {
  if (elementId !== "character") {
    return false;
  }
  return !/^[A-Z][A-Z\s.'-]*$/.test(applyUppercaseRule(line, preset, elementId));
}

function renderFountainLine(
  line: ScreenplayLine,
  preset: FormatPreset,
  lineBreakStyle: ExportOptions["lineBreakStyle"],
): string {
  if (line.text.trim().length === 0) {
    return "";
  }
  let outputText = applyUppercaseRule(line.text, preset, line.elementId);
  if (lineBreakStyle === "strict") {
    outputText = applyChineseLineBreakRules(outputText);
  }

  if (line.elementId === "transition" && !outputText.trim().endsWith("#")) {
    return `${outputText} #`;
  }
  if (line.elementId === "character") {
    return needsCharacterPrefix(outputText, line.elementId, preset)
      ? `${FOUNTAIN_FORCED_CHARACTER_PREFIX}${outputText}`
      : outputText;
  }
  return outputText;
}

export function exportToFountain(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: Partial<ExportOptions> = {},
): string {
  const resolved = resolveExportOptions(options);
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const sections: string[] = [
    `Title: ${resolved.title}`,
    ...(resolved.author.trim().length > 0 ? [`Credit: ${resolved.author}`] : []),
    "",
  ];

  if (resolved.includeToc) {
    sections.push("# 目录");
    for (const entry of entries) {
      sections.push(entry.level === "scene" ? `- ${entry.displayTitle}` : entry.displayTitle);
    }
    sections.push("");
  }

  for (const entry of entries) {
    if (entry.level !== "scene") {
      sections.push(`# ${entry.displayTitle}`);
      sections.push("");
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
    const rendered = classified
      .map((line) => renderFountainLine(line, preset, resolved.lineBreakStyle))
      .join("\n");
    sections.push(rendered.trimEnd());
    sections.push("");
  }

  if (resolved.includeAppendix) {
    const totalWords = entries
      .filter((entry) => entry.level === "scene")
      .reduce((sum, entry) => sum + entry.text.replace(/\s/g, "").length, 0);
    sections.push("# 附录");
    sections.push(`全书字数：${totalWords}`);
  }

  return sections.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

export function exportStoryboardCsv(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: Partial<ExportOptions> = {},
): string {
  const resolved = resolveExportOptions(options);
  const columns = preset.exportMapping.csvColumns;
  if (columns.length === 0) {
    return serializeCsv([["场景"]]);
  }
  const includeSceneColumn = preset.mode === "storyboard";
  const columnNames = [
    ...(includeSceneColumn ? ["场景"] : []),
    ...columns.map((column) => column.columnName),
  ];
  const rows: string[][] = [columnNames];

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
    const fieldValues = new Map<string, string[]>();
    for (const line of classified) {
      if (line.text.trim().length === 0) {
        continue;
      }
      const bucket = fieldValues.get(line.elementId) ?? [];
      bucket.push(line.text.trim());
      fieldValues.set(line.elementId, bucket);
    }

    for (const [elementId, values] of fieldValues.entries()) {
      if (!columns.some((column) => column.sourceElementId === elementId)) {
        continue;
      }
      for (const value of values) {
        const row = columns.map((column) =>
          column.sourceElementId === elementId ? value : "",
        );
        rows.push(includeSceneColumn ? [entry.sceneTitle, ...row] : row);
      }
    }
  }

  return serializeCsv(rows);
}
