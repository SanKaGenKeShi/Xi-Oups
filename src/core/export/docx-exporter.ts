import { ZipReader, ZipWriter, Uint8ArrayReader, Uint8ArrayWriter, TextReader, TextWriter } from "@zip.js/zip.js";
import { buildDocumentLayoutPlan, type DocumentLayoutOptions } from "./document-layout";
import { buildTableOfContentsLines, flattenExportEntries } from "./export-manuscript";
import { CJK_EAST_ASIA_FONT_NAME, resolveExportOptions, type ExportOptions } from "./export-options";
import type { ExportManuscript } from "./export-options";

const DOCX_CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  "</Types>";

const DOCX_ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  "</Relationships>";

const DOCX_DOCUMENT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  "</Relationships>";

/** OOXML 文本节点必须转义 XML 特殊字符并剔除非法控制字符，避免中文正文损坏文档。 */
export function escapeDocxText(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildDocxStyles(eastAsiaFont: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:docDefaults><w:rPrDefault><w:rPr>",
    `<w:rFonts w:ascii="${eastAsiaFont}" w:hAnsi="${eastAsiaFont}" w:eastAsia="${eastAsiaFont}" w:cs="${eastAsiaFont}"/>`,
    '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="zh-CN" w:eastAsia="zh-CN"/>',
    "</w:rPr></w:rPrDefault></w:docDefaults>",
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>',
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>',
    `<w:rPr><w:rFonts w:ascii="${eastAsiaFont}" w:hAnsi="${eastAsiaFont}" w:eastAsia="${eastAsiaFont}"/><w:b/><w:sz w:val="40"/></w:rPr>`,
    "</w:style>",
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>',
    `<w:rPr><w:rFonts w:ascii="${eastAsiaFont}" w:hAnsi="${eastAsiaFont}" w:eastAsia="${eastAsiaFont}"/><w:b/><w:sz w:val="32"/></w:rPr>`,
    "</w:style>",
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>',
    `<w:rPr><w:rFonts w:ascii="${eastAsiaFont}" w:hAnsi="${eastAsiaFont}" w:eastAsia="${eastAsiaFont}"/><w:b/><w:sz w:val="28"/></w:rPr>`,
    "</w:style>",
    '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/>',
    `<w:rPr><w:rFonts w:ascii="${eastAsiaFont}" w:hAnsi="${eastAsiaFont}" w:eastAsia="${eastAsiaFont}"/><w:b/><w:sz w:val="24"/></w:rPr>`,
    "</w:style>",
    "</w:styles>",
  ].join("");
}

function buildParagraph(text: string, styleId: string, eastAsiaFont: string, withPageNumber = false): string {
  const runProperties =
    `<w:rPr><w:rFonts w:ascii="${eastAsiaFont}" w:hAnsi="${eastAsiaFont}" w:eastAsia="${eastAsiaFont}"/>` +
    (withPageNumber ? '<w:fldChar w:fldCharType="begin"/>' : "") +
    "</w:rPr>";
  const pageField = withPageNumber
    ? `<w:r>${runProperties}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
      `<w:r>${runProperties}<w:fldChar w:fldCharType="separate"/></w:r>` +
      `<w:r>${runProperties}<w:t>1</w:t></w:r>` +
      `<w:r>${runProperties}<w:fldChar w:fldCharType="end"/></w:r>`
    : "";
  return (
    `<w:p><w:pPr><w:pStyle w:val="${styleId}"/>` +
    (styleId === "Normal" ? '<w:ind w:firstLineChars="200"/>' : "") +
    "</w:pPr>" +
    `<w:r>${runProperties}<w:t xml:space="preserve">${escapeDocxText(text)}</w:t></w:r>` +
    `${pageField}</w:p>`
  );
}

function buildDocumentXml(
  manuscript: ExportManuscript,
  options: ExportOptions,
  eastAsiaFont: string,
  pageNumberLine: string,
  tocPageNumbers: Readonly<Record<string, number>> | undefined,
): string {
  const layout = buildDocumentLayoutPlan(manuscript, { ...options, tocPageNumbers });
  const entries = flattenExportEntries(manuscript, options.chapterTitleTemplate);
  const paragraphs: string[] = [
    buildParagraph(options.title, "Title", eastAsiaFont),
    ...(options.author.trim().length > 0
      ? [buildParagraph(`作者：${options.author}`, "Normal", eastAsiaFont)]
      : []),
  ];

  if (options.includeToc) {
    paragraphs.push(buildParagraph("目录", "Heading1", eastAsiaFont));
    const tocLines = buildTableOfContentsLines(entries, false, {
      maxDepth: layout.typography.tocDepth,
    });
    for (const line of tocLines) {
      paragraphs.push(buildParagraph(line.trim(), "Normal", eastAsiaFont));
    }
  }

  for (const entry of entries) {
    const headingStyle =
      entry.level === "volume" ? "Heading1" : entry.level === "chapter" ? "Heading2" : "Heading3";
    paragraphs.push(buildParagraph(entry.displayTitle, headingStyle, eastAsiaFont));
    if (entry.level !== "scene") {
      continue;
    }
    for (const line of entry.text.replace(/\r\n?/g, "\n").split("\n")) {
      if (line.trim().length > 0) {
        paragraphs.push(buildParagraph(line, "Normal", eastAsiaFont));
      }
    }
  }

  if (options.includeAppendix && layout.appendixLines.length > 0) {
    paragraphs.push(buildParagraph("附录", "Heading1", eastAsiaFont));
    for (const line of layout.appendixLines) {
      paragraphs.push(buildParagraph(line, "Normal", eastAsiaFont));
    }
  }

  if (options.includePageNumbers) {
    paragraphs.push(buildParagraph(pageNumberLine, "Normal", eastAsiaFont, true));
  }

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:body>",
    ...paragraphs,
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1247" w:right="1020" w:bottom="1247" w:left="1020" w:header="708" w:footer="708"/></w:sectPr>`,
    "</w:body>",
    "</w:document>",
  ].join("");
}

function buildCoreXml(title: string, author: string): string {
  const timestamp = "2027-01-01T00:00:00Z";
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<dc:title>${escapeDocxText(title)}</dc:title>`,
    `<dc:creator>${escapeDocxText(author)}</dc:creator>`,
    `<dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created>`,
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:modified>`,
    "</cp:coreProperties>",
  ].join("");
}

/** 不写磁盘、不依赖平台 API；由调用方负责落盘。 */
export async function exportDocx(
  manuscript: ExportManuscript,
  options: Partial<ExportOptions> & DocumentLayoutOptions = {},
): Promise<Uint8Array> {
  const resolved = resolveExportOptions({ ...options, format: "docx-html" });
  const eastAsiaFont = CJK_EAST_ASIA_FONT_NAME;
  const zipWriter = new ZipWriter(new Uint8ArrayWriter(), { keepOrder: true });
  const entries: Array<[string, string]> = [
    ["[Content_Types].xml", DOCX_CONTENT_TYPES],
    ["_rels/.rels", DOCX_ROOT_RELS],
    [
      "word/document.xml",
      buildDocumentXml(manuscript, resolved, eastAsiaFont, "第 PAGE 页", options.tocPageNumbers),
    ],
    ["word/styles.xml", buildDocxStyles(eastAsiaFont)],
    ["word/_rels/document.xml.rels", DOCX_DOCUMENT_RELS],
    ["docProps/core.xml", buildCoreXml(resolved.title, resolved.author)],
  ];

  for (const [entryName, content] of entries) {
    await zipWriter.add(entryName, new TextReader(content));
  }
  return zipWriter.close();
}

/** 读取 DOCX ZIP 条目文本，用于结构断言与中文往返验证。 */
export async function readDocxEntryText(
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
