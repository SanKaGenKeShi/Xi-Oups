import {
  applyChineseLineBreakRules,
  CJK_EAST_ASIA_FONT_NAME,
  type ExportManuscript,
  type ExportOptions,
} from "./export-options";
import { buildDocumentLayoutPlan, type DocumentLayoutOptions } from "./document-layout";
import { flattenExportEntries } from "./export-manuscript";

export function escapeHtmlText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeFontFamily(fontFamily: string): string {
  const parts = fontFamily
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^[A-Za-z0-9\u4E00-\u9FFF _-]+$/.test(part));
  const unique = [...new Set(parts)];
  if (unique.length === 0) {
    return CJK_EAST_ASIA_FONT_NAME;
  }
  if (!unique.includes(CJK_EAST_ASIA_FONT_NAME)) {
    unique.unshift(CJK_EAST_ASIA_FONT_NAME);
  }
  return unique.join(", ");
}

function buildStylesheet(
  resolved: ExportOptions,
  layout: ReturnType<typeof buildDocumentLayoutPlan>,
): string {
  const fontStack = sanitizeFontFamily(resolved.fontFamily);
  const lineBreakValue = resolved.lineBreakStyle === "strict" ? "strict" : "normal";
  const sectionPageBreakRule =
    resolved.format === "epub-html" ? "page-break-before: always;" : "break-before: page;";
  const pageNumberRule = layout.pageNumberRule === null
    ? "@page { size: A4; margin: 20mm 18mm; }"
    : layout.pageNumberRule.replace("margin: 22mm 18mm;", "margin: 20mm 18mm;");

  return [
    pageNumberRule,
    "body { margin: 0 auto; max-width: 42rem; padding: 2rem 1.5rem;",
    `  font-family: ${layout.bodyFontStack}, ${fontStack};`,
    `  font-size: ${layout.fontSizePt}pt; line-height: ${layout.lineHeight}; color: #1a1a1a; background: #ffffff;`,
    `  line-break: ${lineBreakValue}; word-break: normal; overflow-wrap: break-word;`,
    "  -webkit-line-break: " + lineBreakValue + "; }",
    "h1, h2, h3, h4 { font-weight: 700; line-break: strict;",
    `  font-family: "${CJK_EAST_ASIA_FONT_NAME}", ${layout.headingFontStack}; }`,
    "h1 { font-size: 20pt; margin: 1.5rem 0 1rem; }",
    "h2 { font-size: 15pt; margin: 1.4rem 0 0.8rem; }",
    "h3 { font-size: 12.5pt; margin: 1.2rem 0 0.6rem; }",
    "p { margin: 0 0 0.8rem; text-indent: 2em; line-break: strict; }",
    "nav#xiopus-toc { page-break-after: always; break-after: page; }",
    "nav#xiopus-toc ol { list-style-type: none; padding-left: 0; }",
    "nav#xiopus-toc .toc-volume { margin-top: 0.8rem; font-weight: 700; }",
    "nav#xiopus-toc .toc-chapter { margin-left: 1.2rem; font-weight: 600; }",
    "nav#xiopus-toc .toc-scene { margin-left: 2.4rem; font-weight: 400; }",
    "section.xiopus-volume, section.xiopus-chapter, section.xiopus-scene { " + sectionPageBreakRule + " }",
    "section.xiopus-appendix { page-break-before: always; break-before: page; }",
  ].join("\n");
}

function renderParagraphs(text: string, lineBreakStyle: ExportOptions["lineBreakStyle"]): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((paragraph) =>
      lineBreakStyle === "strict" ? applyChineseLineBreakRules(paragraph) : paragraph,
    )
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph) => `<p>${escapeHtmlText(paragraph)}</p>`);
}

function renderToc(layout: ReturnType<typeof buildDocumentLayoutPlan>): string {
  const items = layout.tocEntries
    .map((entry, index) => {
      const label = layout.tocLines[index]?.trim() ?? entry.displayTitle;
      return `<li class="toc-${entry.level}"><a href="#${entry.anchorId}">${escapeHtmlText(label)}</a></li>`;
    })
    .join("\n");
  return `<nav id="xiopus-toc" aria-label="目录">\n<h2>目录</h2>\n<ol>\n${items}\n</ol>\n</nav>`;
}

export function exportToHtml(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> & DocumentLayoutOptions = {},
): string {
  const layout = buildDocumentLayoutPlan(manuscript, options);
  const resolved = layout.options;
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const bodyParts: string[] = [];

  bodyParts.push("<header>");
  bodyParts.push(`<h1>${escapeHtmlText(resolved.title)}</h1>`);
  if (resolved.author.trim().length > 0) {
    bodyParts.push(`<p class="xiopus-author">作者：${escapeHtmlText(resolved.author)}</p>`);
  }
  bodyParts.push("</header>");

  if (resolved.includeToc) {
    bodyParts.push(renderToc(layout));
  }

  for (const entry of entries) {
    const headingTag = entry.level === "volume" ? "h2" : entry.level === "chapter" ? "h3" : "h4";
    const content =
      entry.level === "scene"
        ? renderParagraphs(entry.text, resolved.lineBreakStyle).join("\n")
        : "";
    bodyParts.push(
      `<section id="${entry.anchorId}" class="xiopus-${entry.level}">\n` +
        `<${headingTag}>${escapeHtmlText(entry.displayTitle)}</${headingTag}>\n` +
        `${content}\n` +
        `</section>`,
    );
  }

  if (resolved.includeAppendix && layout.appendixLines.length > 0) {
    bodyParts.push(
      '<section class="xiopus-appendix">\n<h2>附录</h2>\n' +
        layout.appendixLines
          .map((line) => `<p>${escapeHtmlText(line)}</p>`)
          .join("\n") +
        "\n</section>",
    );
  }

  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtmlText(resolved.title)}</title>`,
    `<style>\n${buildStylesheet(resolved, layout)}\n</style>`,
    "</head>",
    "<body>",
    bodyParts.join("\n"),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

export function exportToDocxHtml(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> & DocumentLayoutOptions = {},
): string {
  return exportToHtml(manuscript, { ...options, format: "docx-html" });
}

export function exportToEpubHtml(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> & DocumentLayoutOptions = {},
): string {
  return exportToHtml(manuscript, { ...options, format: "epub-html" });
}

export function exportToPdfHtml(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> & DocumentLayoutOptions = {},
): string {
  return exportToHtml(manuscript, { ...options, format: "pdf-html" });
}
