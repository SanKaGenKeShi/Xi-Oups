import type { FormatPreset } from "../manuscript/format-preset";
import { classifyScreenplayScene } from "./fountain-exporter";
import { flattenExportEntries } from "./export-manuscript";
import { resolveExportOptions, type ExportManuscript, type ExportOptions } from "./export-options";

/** Final Draft 的 FDX 段落类型由格式预设的 exportMapping.fdxParagraphType 声明。 */
const FDX_DOCUMENT_TYPE = "FinalDraft";
const FDX_VERSION = "11";
const FDX_SCRIPT_NAME_ELEMENT = "ScriptName";
const FDX_AUTHOR_ELEMENT = "Author";
const FDX_PARAGRAPH_ELEMENT = "Paragraph";
const FDX_TYPE_ATTRIBUTE = "Type";
const FDX_TEXT_ELEMENT = "Text";
const FDX_CONTENT_ELEMENT = "Content";
const FDX_SCENE_HEADING_TYPE = "Scene Heading";
const FDX_DEFAULT_PARAGRAPH_TYPE = "General";

export function escapeFdxText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

/** FDX 的 Type 属性只使用预设映射值中的安全词表字符，避免 XML 属性注入。 */
export function sanitizeFdxParagraphType(paragraphType: string): string {
  const cleaned = paragraphType.replace(/[<>&"'\r\n]/g, "").trim();
  return cleaned.length > 0 ? cleaned : FDX_DEFAULT_PARAGRAPH_TYPE;
}

function renderFdxParagraph(paragraphType: string, text: string): string {
  return (
    `    <${FDX_PARAGRAPH_ELEMENT} ${FDX_TYPE_ATTRIBUTE}="${sanitizeFdxParagraphType(paragraphType)}">` +
    `<${FDX_TEXT_ELEMENT}><${FDX_CONTENT_ELEMENT}>${escapeFdxText(text)}</${FDX_CONTENT_ELEMENT}></${FDX_TEXT_ELEMENT}>` +
    `</${FDX_PARAGRAPH_ELEMENT}>`
  );
}

/** 场景标题的段落类型同样取自预设映射，缺失时才回退到 FDX 通用场景标题名。 */
export function exportToFdx(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: Partial<ExportOptions> = {},
): string {
  const resolved = resolveExportOptions(options);
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const paragraphLines: string[] = [];

  if (resolved.includeToc) {
    const tocType = sanitizeFdxParagraphType(
      preset.exportMapping.fdxParagraphType.sceneHeading ?? FDX_SCENE_HEADING_TYPE,
    );
    paragraphLines.push(renderFdxParagraph(tocType, "目录"));
    for (const entry of entries) {
      if (entry.level === "volume" || entry.level === "chapter") {
        paragraphLines.push(renderFdxParagraph(tocType, entry.displayTitle));
      }
    }
  }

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
    for (const line of classified) {
      if (line.text.trim().length === 0) {
        continue;
      }
      const paragraphType =
        preset.exportMapping.fdxParagraphType[line.elementId] ?? FDX_DEFAULT_PARAGRAPH_TYPE;
      paragraphLines.push(renderFdxParagraph(paragraphType, line.text));
    }
  }

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    `<${FDX_DOCUMENT_TYPE} type="${FDX_DOCUMENT_TYPE}" version="${FDX_VERSION}">`,
    "  <Content>",
    `    <${FDX_SCRIPT_NAME_ELEMENT}>${escapeFdxText(resolved.title)}</${FDX_SCRIPT_NAME_ELEMENT}>`,
    ...(resolved.author.trim().length > 0
      ? [`    <${FDX_AUTHOR_ELEMENT}>${escapeFdxText(resolved.author)}</${FDX_AUTHOR_ELEMENT}>`]
      : []),
    ...paragraphLines,
    "  </Content>",
    `</${FDX_DOCUMENT_TYPE}>`,
    "",
  ].join("\n");
}
