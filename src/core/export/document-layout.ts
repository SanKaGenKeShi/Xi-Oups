import {
  buildAppendixLines,
  buildTableOfContentsLines,
  computeExportWordCount,
  flattenExportEntries,
  type ExportEntry,
  type ExportWordCount,
} from "./export-manuscript";
import {
  DEFAULT_TYPOGRAPHY_OPTIONS,
  resolveExportOptions,
  resolveTypographyOptions,
  type ExportManuscript,
  type ExportOptions,
  type PageNumberPosition,
  type TocDepth,
  type TypographyOptions,
} from "./export-options";

const TOC_DEPTH_RANK: Readonly<Record<TocDepth, number>> = {
  volume: 1,
  chapter: 2,
  scene: 3,
};

export interface DocumentLayoutOptions extends Partial<ExportOptions> {
  typography?: Partial<TypographyOptions>;
  tocPageNumbers?: Readonly<Record<string, number>>;
  pageNumberStart?: number;
}

export interface DocumentLayoutPlan {
  options: ExportOptions;
  typography: TypographyOptions;
  tocEntries: ExportEntry[];
  tocLines: string[];
  appendixLines: string[];
  wordCount: ExportWordCount;
  pageNumberRule: string | null;
  pageNumberStart: number;
  bodyFontStack: string;
  headingFontStack: string;
  fontSizePt: number;
  lineHeight: number;
  lineBreakStyle: ExportOptions["lineBreakStyle"];
}

const PAGE_NUMBER_MARGIN: Readonly<Record<PageNumberPosition, string>> = {
  "bottom-center": "@bottom-center",
  "bottom-right": "@bottom-right",
  "top-right": "@top-right",
};

/** 仅净化 CSS 字体名字符，阻止分号、括号与 url() 注入；始终保留中文字体回退。 */
export function sanitizeFontStack(fontFamily: string, fallback: string): string {
  const allowed = fontFamily
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^[A-Za-z0-9\u4E00-\u9FFF _-]+$/.test(part));
  const unique = [...new Set(allowed)];
  for (const required of fallback.split(",").map((part) => part.trim())) {
    if (required.length > 0 && !unique.includes(required)) {
      unique.unshift(required);
    }
  }
  return unique.slice(0, 10).map((part) => `"${part}"`).join(", ");
}

export function buildPageNumberRule(
  includePageNumbers: boolean,
  position: PageNumberPosition,
  fontStack: string,
  start: number,
): string | null {
  if (!includePageNumbers) return null;
  const margin = PAGE_NUMBER_MARGIN[position];
  const startRule = start > 1 ? ` counter-reset: page ${Math.floor(start - 1)};` : "";
  return `@page { size: A4; margin: 22mm 18mm;${startRule} ${margin} { content: counter(page); font-family: ${fontStack}; font-size: 9pt; color: #555555; } }`;
}

export function buildDocumentLayoutPlan(
  manuscript: ExportManuscript,
  options: DocumentLayoutOptions = {},
): DocumentLayoutPlan {
  const resolved = resolveExportOptions(options);
  const typography = resolveTypographyOptions(options);
  const entries = flattenExportEntries(manuscript, resolved.chapterTitleTemplate);
  const wordCount = computeExportWordCount(manuscript);
  const bodyFontStack = sanitizeFontStack(
    typography.bodyFontFamily,
    DEFAULT_TYPOGRAPHY_OPTIONS.bodyFontFamily,
  );
  const headingFontStack = sanitizeFontStack(
    typography.headingFontFamily,
    DEFAULT_TYPOGRAPHY_OPTIONS.headingFontFamily,
  );
  const pageNumberStart = Math.max(1, Math.floor(options.pageNumberStart ?? 1));
  const tocOptions: { maxDepth: TocDepth } = { maxDepth: typography.tocDepth };
  const appendixFlags = typography.appendixSections;

  return {
    options: resolved,
    typography,
    tocEntries: entries.filter(
      (entry) =>
        (entry.level === "volume" ||
          entry.level === "chapter" ||
          entry.level === "scene") &&
        TOC_DEPTH_RANK[entry.level] <= TOC_DEPTH_RANK[typography.tocDepth],
    ),
    tocLines: buildTableOfContentsLines(entries, false, tocOptions),
    appendixLines: buildAppendixLines(wordCount, appendixFlags),
    wordCount,
    pageNumberRule: buildPageNumberRule(
      resolved.includePageNumbers,
      typography.pageNumberPosition,
      headingFontStack,
      pageNumberStart,
    ),
    pageNumberStart,
    bodyFontStack,
    headingFontStack,
    fontSizePt: typography.fontSizePt,
    lineHeight: typography.lineHeight,
    lineBreakStyle: resolved.lineBreakStyle,
  };
}
