import { ZipReader, ZipWriter, Uint8ArrayReader, Uint8ArrayWriter, TextReader, TextWriter } from "@zip.js/zip.js";
import type { FormatPreset } from "../manuscript";
import { buildDocumentLayoutPlan, type DocumentLayoutOptions } from "./document-layout";
import { flattenExportEntries } from "./export-manuscript";
import { CJK_EAST_ASIA_FONT_NAME, resolveExportOptions, type ExportManuscript, type ExportOptions } from "./export-options";
import { escapeHtmlText } from "./html-exporter";

const EPUB_MIMETYPE = "application/epub+zip";
const EPUB_CONTAINER_XML =
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
  '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>' +
  "</container>";

/** XHTML 正文与导航必须转义 XML 特殊字符并剔除非法控制字符。 */
export function escapeEpubXhtml(input: string): string {
  return escapeHtmlText(input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ""));
}

function buildEpubStylesheet(eastAsiaFont: string, pageNumberEnabled: boolean): string {
  return [
    "html { -webkit-print-color-adjust: exact; }",
    `body { font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "SimSun", "${eastAsiaFont}", sans-serif;`,
    "  line-break: strict; word-break: normal; overflow-wrap: break-word; line-height: 1.8; }",
    `h1, h2, h3 { font-family: "${eastAsiaFont}", "Noto Sans CJK SC", sans-serif; line-break: strict; }`,
    "p { text-indent: 2em; margin: 0 0 0.8rem; line-break: strict; }",
    "nav#toc ol { list-style-type: none; padding-left: 0; }",
    "nav#toc .toc-volume { font-weight: 700; }",
    "nav#toc .toc-chapter { margin-left: 1.2rem; font-weight: 600; }",
    "nav#toc .toc-scene { margin-left: 2.4rem; }",
    ...(pageNumberEnabled ? ["@page { @bottom-center { content: counter(page); } }"] : []),
    `@font-face { font-family: "${eastAsiaFont}"; src: local("${eastAsiaFont}"), local("Noto Sans CJK SC"), local("Microsoft YaHei"); font-display: swap; }`,
    '@font-face { font-family: "Noto Serif CJK SC"; src: local("Noto Serif CJK SC"), local("Source Han Serif SC"), local("Songti SC"), local("SimSun"); font-display: swap; }',
  ].join("\n");
}

interface EpubChapterEntry {
  fileName: string;
  title: string;
  bodyHtml: string;
}

function buildChapterXhtml(title: string, bodyHtml: string, styleHref: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh" lang="zh">',
    "<head>",
    '<meta charset="utf-8"/>',
    `<title>${escapeEpubXhtml(title)}</title>`,
    `<link rel="stylesheet" type="text/css" href="${styleHref}"/>`,
    "</head>",
    "<body>",
    `<h1>${escapeEpubXhtml(title)}</h1>`,
    bodyHtml,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

function buildNavXhtml(
  title: string,
  chapters: EpubChapterEntry[],
  styleHref: string,
): string {
  const items = chapters
    .map((chapter) => `<li><a href="${chapter.fileName}">${escapeEpubXhtml(chapter.title)}</a></li>`)
    .join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh" lang="zh">',
    "<head>",
    '<meta charset="utf-8"/>',
    `<title>${escapeEpubXhtml(title)}</title>`,
    `<link rel="stylesheet" type="text/css" href="${styleHref}"/>`,
    "</head>",
    "<body>",
    '<nav id="toc" epub:type="toc"><h1>目录</h1><ol>',
    items,
    "</ol></nav>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

function buildContentOpf(
  bookTitle: string,
  author: string,
  chapters: EpubChapterEntry[],
  styleHref: string,
  includeToc: boolean,
): string {
  const manifestItems = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    `<item id="css" href="${styleHref}" media-type="text/css"/>`,
    ...chapters.map(
      (chapter, index) =>
        `<item id="chapter-${index + 1}" href="${chapter.fileName}" media-type="application/xhtml+xml"/>`,
    ),
  ].join("\n    ");
  const spineItems = [
    ...(includeToc ? ['<itemref idref="nav"/>'] : []),
    ...chapters.map((_, index) => `<itemref idref="chapter-${index + 1}"/>`),
  ].join("\n    ");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh">',
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '<dc:identifier id="bookid">urn:uuid:xiopus-epub-0000-0000-000000000000</dc:identifier>',
    `<dc:title>${escapeEpubXhtml(bookTitle)}</dc:title>`,
    `<dc:creator>${escapeEpubXhtml(author || "未知作者")}</dc:creator>`,
    '<dc:language>zh</dc:language>',
    '<meta property="dcterms:modified">2027-01-01T00:00:00Z</meta>',
    "</metadata>",
    "<manifest>",
    `    ${manifestItems}`,
    "</manifest>",
    "<spine>",
    `    ${spineItems}`,
    "</spine>",
    "</package>",
    "",
  ].join("\n");
}

/** mimetype 首项 STORE 不压缩；不写磁盘，由调用方负责落盘。 */
export async function exportEpub(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: Partial<ExportOptions> & DocumentLayoutOptions = {},
): Promise<Uint8Array> {
  const resolved: ExportOptions = resolveExportOptions({ ...options, format: "epub-html" });
  const layout = buildDocumentLayoutPlan(manuscript, options);
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const chapters: EpubChapterEntry[] = [];
  const styleHref = "style.css";
  const levelLabels = [preset.levelLabels.act, preset.levelLabels.sequence, preset.levelLabels.scene];
  const levelNames = [preset.displayName, ...levelLabels];

  let currentParts: string[] = [];
  let currentNumber = 0;

  const flushChapter = (): void => {
    if (currentParts.length === 0) {
      return;
    }
    currentNumber += 1;
    const title = currentParts[0];
    chapters.push({
      fileName: `chapter-${currentNumber}.xhtml`,
      title,
      bodyHtml: currentParts
        .map((paragraph) => `<p>${escapeEpubXhtml(paragraph)}</p>`)
        .join("\n"),
    });
    currentParts = [];
  };

  for (const entry of entries) {
    if (entry.level === "volume") {
      flushChapter();
      currentParts = [`${levelNames[1]}：${entry.displayTitle}`];
      continue;
    }
    if (entry.level === "chapter") {
      currentParts.push(`${levelNames[2]}：${entry.displayTitle}`);
      continue;
    }
    currentParts.push(
      `${levelNames[3]}：${entry.displayTitle}`,
      ...entry.text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    );
  }
  flushChapter();

  if (resolved.includeAppendix && layout.appendixLines.length > 0) {
    currentNumber += 1;
    chapters.push({
      fileName: `chapter-${currentNumber}.xhtml`,
      title: "附录",
      bodyHtml: layout.appendixLines.map((line) => `<p>${escapeEpubXhtml(line)}</p>`).join("\n"),
    });
  }

  const zipWriter = new ZipWriter(new Uint8ArrayWriter(), { keepOrder: true });
  const mimetypeBytes = new TextEncoder().encode(EPUB_MIMETYPE);
  await zipWriter.add("mimetype", new Uint8ArrayReader(mimetypeBytes), {
    level: 0,
    compressionMethod: 0,
    dataDescriptor: false,
  });
  const textEntries: Array<[string, string]> = [
    ["META-INF/container.xml", EPUB_CONTAINER_XML],
    ["OEBPS/content.opf", buildContentOpf(resolved.title, resolved.author, chapters, styleHref, resolved.includeToc)],
    ["OEBPS/nav.xhtml", buildNavXhtml(resolved.title, chapters, styleHref)],
    ["OEBPS/style.css", buildEpubStylesheet(CJK_EAST_ASIA_FONT_NAME, resolved.includePageNumbers)],
  ];
  for (const chapter of chapters) {
    textEntries.push([
      `OEBPS/${chapter.fileName}`,
      buildChapterXhtml(chapter.title, chapter.bodyHtml, "../style.css"),
    ]);
  }
  for (const [entryName, content] of textEntries) {
    await zipWriter.add(entryName, new TextReader(content));
  }
  return zipWriter.close();
}

/** 读取 EPUB ZIP 条目文本，用于结构断言与中文往返验证。 */
export async function readEpubEntryText(
  bytes: Uint8Array,
  entryName: string,
): Promise<string | undefined> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes));
  try {
    const matched = (await reader.getEntries()).find((entry) => entry.filename === entryName);
    if (matched === undefined || matched.directory) {
      return undefined;
    }
    return await matched.getData(new TextWriter());
  } finally {
    await reader.close();
  }
}
