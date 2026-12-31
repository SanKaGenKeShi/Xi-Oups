import { escapeHtmlText } from "./html-exporter";
import { buildAppendixLines, buildTableOfContentsLines, computeExportWordCount, flattenExportEntries } from "./export-manuscript";
import { CJK_EAST_ASIA_FONT_NAME, applyChineseLineBreakRules, resolveExportOptions, type ExportManuscript, type ExportOptions } from "./export-options";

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

export interface PrintHtmlOptions extends Partial<ExportOptions> {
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
): string {
  const fontStack = sanitizePrintFontStack(resolved.fontFamily);
  const lineBreakValue = resolved.lineBreakStyle === "strict" ? "strict" : "normal";
  const pageRule = resolved.includePageNumbers
    ? `@page { size: ${pageSize}; margin: 22mm 18mm; @bottom-center { content: counter(page); font-family: ${fontStack}; font-size: 9pt; color: #555555; } }`
    : `@page { size: ${pageSize}; margin: 22mm 18mm; }`;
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
    `body { margin: 0; font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "SimSun", ${fontStack};`,
    "  font-size: 11pt; line-height: 1.85;",
    `  line-break: ${lineBreakValue}; word-break: normal; overflow-wrap: break-word;`,
    "  -webkit-line-break: " + lineBreakValue + "; }",
    `h1, h2, h3, h4 { font-family: ${fontStack}; font-weight: 700; line-break: strict; page-break-after: avoid; break-after: avoid; }`,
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

function renderPrintToc(entries: ReturnType<typeof flattenExportEntries>): string {
  const lines = buildTableOfContentsLines(entries, false);
  const items = entries
    .map((entry, index) => {
      const label = lines[index]?.trim() ?? entry.displayTitle;
      return `<li class="toc-${entry.level}">${escapeHtmlText(label)}</li>`;
    })
    .join("\n");
  return `<nav id="xiopus-print-toc" aria-label="目录">\n<h2>目录</h2>\n<ol>\n${items}\n</ol>\n</nav>`;
}

/**
 * 生成交给 WebView2/WKWebView 系统打印 API 的自包含 HTML；
 * 不使用 window.print()，不引用脚本或外链资源。
 */
export function exportPrintHtml(
  manuscript: ExportManuscript,
  options: PrintHtmlOptions = {},
): string {
  const resolved = resolveExportOptions(options);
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
    bodyParts.push(renderPrintToc(entries));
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

  if (resolved.includeAppendix) {
    const appendixLines = buildAppendixLines(computeExportWordCount(manuscript));
    bodyParts.push(
      '<section class="xiopus-appendix">\n<h2>附录</h2>\n' +
        appendixLines.map((line) => `<p>${escapeHtmlText(line)}</p>`).join("\n") +
        "\n</section>",
    );
  }

  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtmlText(title)}</title>`,
    `<style>\n${buildPrintStylesheet(resolved, pageSize, lowInk)}\n</style>`,
    "</head>",
    "<body>",
    bodyParts.join("\n"),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
