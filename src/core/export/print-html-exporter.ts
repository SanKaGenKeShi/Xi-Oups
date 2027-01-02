import { escapeHtmlText } from "./html-exporter";
import { flattenExportEntries } from "./export-manuscript";
import { buildDocumentLayoutPlan, type DocumentLayoutOptions } from "./document-layout";
import { CJK_EAST_ASIA_FONT_NAME, applyChineseLineBreakRules, type ExportManuscript, type ExportOptions } from "./export-options";

/** 字体栈只保留字体名常用字符，防止 CSS 注入与外部 url() 引用。 */
export function sanitizePrintFontStack(fontFamily: string): string {
  const allowed = fontFamily
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^[A-Za-z0-9\u4E00-\u9FFF _-]+$/.test(part));
  const unique = [...new Set(allowed)];
  if (!unique.includes(CJK_EAST_ASIA_FONT_NAME)) {
    unique.unshift(CJK_EAST_ASIA_FONT_NAME);
  }
  return unique.slice(0, 8).map((part) => `"${part}"`).join(", ");
}

function sanitizePageSize(pageSize: string): string {
  return /^(?:A4|A5|Letter|Legal)$/.test(pageSize) ? pageSize : "A4";
}

export interface PrintHtmlOptions extends DocumentLayoutOptions {
  pageSize?: string;
  lowInk?: boolean;
  includeToc?: boolean;
  includePageNumbers?: boolean;
  includeAppendix?: boolean;
  documentTitle?: string;
}

function buildPrintStylesheet(
  resolved: ExportOptions,
  pageSize: string,
  lowInk: boolean,
  layout: ReturnType<typeof buildDocumentLayoutPlan>,
): string {
  const fontStack = sanitizePrintFontStack(resolved.fontFamily);
  const lineBreakValue = resolved.lineBreakStyle === "strict" ? "strict" : "normal";
  const pageRule = layout.pageNumberRule === null
    ? `@page { size: ${pageSize}; margin: 22mm 18mm; }`
    : layout.pageNumberRule.replace("size: A4;", `size: ${pageSize};`);
  const inkRules = lowInk
    ? [
        "body { color: #222222; background: #ffffff; }",
        "h1, h2, h3, h4 { color: #111111; }",
        "nav#xiopus-print-toc { border-bottom: 0.5pt solid #666666; }",
        ".print-page-break { border-top: 0.5pt dashed #999999; }",
      ]
    : [
        "body { color: #111111; background: #ffffff; }",
        "h1, h2, h3, h4 { color: #000000; }",
        "nav#xiopus-print-toc { border-bottom: 1pt solid #333333; padding-bottom: 0.6rem; }",
      ];

  return [
    pageRule,
    "html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
    `body { margin: 0; font-family: ${layout.bodyFontStack}, ${fontStack};`,
    `  font-size: ${layout.fontSizePt}pt; line-height: ${layout.lineHeight};`,
    `  line-break: ${lineBreakValue}; word-break: normal; overflow-wrap: break-word;`,
    "  -webkit-line-break: " + lineBreakValue + "; }",
    `h1, h2, h3, h4 { font-family: ${layout.headingFontStack}; font-weight: 700; line-break: strict; page-break-after: avoid; break-after: avoid; }`,
    "h1 { font-size: 20pt; margin: 0 0 1.2rem; }",
    "h2 { font-size: 15pt; margin: 1.4rem 0 0.7rem; }",
    "h3 { font-size: 12.5pt; margin: 1.1rem 0 0.5rem; }",
    "h4 { font-size: 11.5pt; margin: 0.9rem 0 0.4rem; }",
    "p { margin: 0 0 0.75rem; text-indent: 2em; orphans: 2; widows: 2; line-break: strict; }",
    ...(resolved.includeToc ? [
      "nav#xiopus-print-toc { page-break-after: always; break-after: page; margin-bottom: 1.2rem; }",
      "nav#xiopus-print-toc ol { list-style-type: none; padding-left: 0; margin: 0; }",
      "nav#xiopus-print-toc li { margin: 0.25rem 0; text-indent: 0; }",
      "nav#xiopus-print-toc .toc-volume { margin-top: 0.8rem; font-weight: 700; }",
      "nav#xiopus-print-toc .toc-chapter { margin-left: 1.2rem; font-weight: 600; }",
      "nav#xiopus-print-toc .toc-scene { margin-left: 2.4rem; font-weight: 400; }",
    ] : []),
    "section.xiopus-volume, section.xiopus-chapter, section.xiopus-scene, section.xiopus-appendix { page-break-before: always; break-before: page; }",
    "section.xiopus-volume:first-of-type, section.xiopus-chapter:first-of-type { page-break-before: auto; break-before: auto; }",
    ...inkRules,
  ].join("\n");
}

function renderPrintParagraphs(text: string, lineBreakStyle: ExportOptions["lineBreakStyle"]): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((paragraph) =>
      lineBreakStyle === "strict" ? applyChineseLineBreakRules(paragraph) : paragraph,
    )
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph) => `<p>${escapeHtmlText(paragraph)}</p>`);
}

function renderPrintToc(
  layout: ReturnType<typeof buildDocumentLayoutPlan>,
  pageNumbers: Readonly<Record<string, number>> | undefined,
): string {
  const items = layout.tocEntries
    .map((entry, index) => {
      const label = layout.tocLines[index]?.trim() ?? entry.displayTitle;
      const pageNumber = pageNumbers?.[entry.anchorId];
      return `<li class="toc-${entry.level}">${escapeHtmlText(label)}${pageNumber === undefined ? '' : `<span class="toc-page-number">${pageNumber}</span>`}</li>`;
    })
    .join("\n");
  return `<nav id="xiopus-print-toc" aria-label="目录">\n<h2>目录</h2>\n<ol>\n${items}\n</ol>\n</nav>`;
}

/** 不使用 window.print()，不引用脚本或外链资源。 */
export function exportPrintHtml(
  manuscript: ExportManuscript,
  options: PrintHtmlOptions = {},
): string {
  const layout = buildDocumentLayoutPlan(manuscript, options);
  const resolved = layout.options;
  const pageSize = sanitizePageSize(options.pageSize ?? "A4");
  const lowInk = options.lowInk ?? false;
  const title = options.documentTitle ?? resolved.title;
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const bodyParts: string[] = ["<header>", `<h1>${escapeHtmlText(title)}</h1>`];

  if (resolved.author.trim().length > 0) {
    bodyParts.push(`<p class="print-author">作者：${escapeHtmlText(resolved.author)}</p>`);
  }
  bodyParts.push("</header>");

  if (resolved.includeToc) {
    bodyParts.push(renderPrintToc(layout, options.tocPageNumbers));
  }

  for (const entry of entries) {
    const headingTag = entry.level === "volume" ? "h2" : entry.level === "chapter" ? "h3" : "h4";
    const content =
      entry.level === "scene"
        ? renderPrintParagraphs(entry.text, resolved.lineBreakStyle).join("\n")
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
        layout.appendixLines.map((line) => `<p>${escapeHtmlText(line)}</p>`).join("\n") +
        "\n</section>",
    );
  }

  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtmlText(title)}</title>`,
    `<style>\n${buildPrintStylesheet(resolved, pageSize, lowInk, layout)}\n</style>`,
    "</head>",
    "<body>",
    bodyParts.join("\n"),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
