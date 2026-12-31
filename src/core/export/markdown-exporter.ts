import {
  applyChineseLineBreakRules,
  resolveExportOptions,
  type ExportManuscript,
  type ExportOptions,
} from "./export-options";
import {
  buildAppendixLines,
  buildTableOfContentsLines,
  computeExportWordCount,
  flattenExportEntries,
} from "./export-manuscript";

const EOL = "\r\n";

function headingPrefix(level: "volume" | "chapter" | "scene", markdown: boolean): string {
  if (!markdown) {
    return "";
  }
  if (level === "volume") {
    return "# ";
  }
  return level === "chapter" ? "## " : "### ";
}

function formatSceneBody(text: string, lineBreakStyle: ExportOptions["lineBreakStyle"]): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  const paragraphs = normalized.split("\n");
  return paragraphs
    .map((paragraph) =>
      lineBreakStyle === "strict" ? applyChineseLineBreakRules(paragraph) : paragraph,
    )
    .join(EOL);
}

export function exportToTxt(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> = {},
): string {
  return exportPlainOrMarkdown(manuscript, options, false);
}

export function exportToMarkdown(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> = {},
): string {
  return exportPlainOrMarkdown(manuscript, options, true);
}

export function exportPlainOrMarkdown(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions>,
  markdown: boolean,
): string {
  const resolved = resolveExportOptions(options);
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const sections: string[] = [];

  sections.push(markdown ? `# ${resolved.title}` : resolved.title);
  if (resolved.author.trim().length > 0) {
    sections.push(`作者：${resolved.author}`);
  }

  if (resolved.includeToc) {
    sections.push(markdown ? "## 目录" : "目录");
    sections.push(buildTableOfContentsLines(entries, markdown).join(EOL));
  }

  for (const entry of entries) {
    if (entry.level === "scene") {
      const heading = headingPrefix("scene", markdown) + entry.displayTitle;
      sections.push(heading + EOL + formatSceneBody(entry.text, resolved.lineBreakStyle));
      continue;
    }
    if (resolved.includeToc || entry.level === "volume") {
      sections.push(headingPrefix(entry.level, markdown) + entry.displayTitle);
    }
  }

  if (resolved.includeAppendix) {
    sections.push(markdown ? "## 附录" : "附录");
    sections.push(buildAppendixLines(computeExportWordCount(manuscript)).join(EOL));
  }

  return sections.join(EOL + EOL) + EOL;
}
