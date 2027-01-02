import { z } from "zod";

export const ExportSceneSchema = z.object({
  sceneId: z.string().min(1),
  title: z.string().min(1),
  relativePath: z.string().optional(),
  text: z.string(),
  characters: z.array(z.string().min(1)).optional(),
});
export type ExportScene = z.infer<typeof ExportSceneSchema>;

export const ExportChapterSchema = z.object({
  chapterId: z.string().min(1),
  title: z.string().min(1),
  scenes: z.array(ExportSceneSchema),
});
export type ExportChapter = z.infer<typeof ExportChapterSchema>;

export const ExportVolumeSchema = z.object({
  volumeId: z.string().min(1),
  title: z.string().min(1),
  chapters: z.array(ExportChapterSchema),
});
export type ExportVolume = z.infer<typeof ExportVolumeSchema>;

export const ExportManuscriptSchema = z.object({
  volumes: z.array(ExportVolumeSchema),
});
export type ExportManuscript = z.infer<typeof ExportManuscriptSchema>;

export const ExportFormatSchema = z.enum([
  "txt",
  "markdown",
  "docx-html",
  "epub-html",
  "pdf-html",
]);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const LineBreakStyleSchema = z.enum(["strict", "normal"]);
export type LineBreakStyle = z.infer<typeof LineBreakStyleSchema>;

export const TocDepthSchema = z.enum(["volume", "chapter", "scene"]);
export type TocDepth = z.infer<typeof TocDepthSchema>;

export const PageNumberPositionSchema = z.enum(["bottom-center", "bottom-right", "top-right"]);
export type PageNumberPosition = z.infer<typeof PageNumberPositionSchema>;

export const AppendixSectionsSchema = z.object({
  wordCount: z.boolean(),
  chapterBreakdown: z.boolean(),
  characterMentions: z.boolean(),
});
export type AppendixSections = z.infer<typeof AppendixSectionsSchema>;

export const TypographyOptionsSchema = z.object({
  fontSizePt: z.number().min(8).max(18),
  lineHeight: z.number().min(1.2).max(2.5),
  bodyFontFamily: z.string().min(1),
  headingFontFamily: z.string().min(1),
  tocDepth: TocDepthSchema,
  pageNumberPosition: PageNumberPositionSchema,
  appendixSections: AppendixSectionsSchema,
});
export type TypographyOptions = z.infer<typeof TypographyOptionsSchema>;

export const ExportOptionsSchema = z.object({
  format: ExportFormatSchema,
  includeToc: z.boolean(),
  includePageNumbers: z.boolean(),
  includeAppendix: z.boolean(),
  title: z.string().min(1),
  author: z.string(),
  chapterTitleTemplate: z.string().min(1),
  lineBreakStyle: LineBreakStyleSchema,
  fontFamily: z.string().min(1),
  fontSizePt: z.number().min(8).max(18),
  lineHeight: z.number().min(1.2).max(2.5),
  bodyFontFamily: z.string().min(1),
  headingFontFamily: z.string().min(1),
  tocDepth: TocDepthSchema,
  pageNumberPosition: PageNumberPositionSchema,
  appendixSections: AppendixSectionsSchema,
});
export type ExportOptions = z.infer<typeof ExportOptionsSchema>;

export const DEFAULT_APPENDIX_SECTIONS: AppendixSections = {
  wordCount: true,
  chapterBreakdown: true,
  characterMentions: true,
};

export const DEFAULT_TYPOGRAPHY_OPTIONS: TypographyOptions = {
  fontSizePt: 11,
  lineHeight: 1.85,
  bodyFontFamily: 'Noto Serif CJK SC, Source Han Serif SC, Songti SC, SimSun',
  headingFontFamily: "Noto Sans CJK SC, Microsoft YaHei, sans-serif",
  tocDepth: "scene",
  pageNumberPosition: "bottom-center",
  appendixSections: DEFAULT_APPENDIX_SECTIONS,
};

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: "markdown",
  includeToc: true,
  includePageNumbers: false,
  includeAppendix: false,
  title: "未命名作品",
  author: "",
  chapterTitleTemplate: "{act}/{sequence}/{scene}",
  lineBreakStyle: "strict",
  fontFamily: "Noto Sans CJK SC, Microsoft YaHei, sans-serif",
  ...DEFAULT_TYPOGRAPHY_OPTIONS,
};

export const CJK_EAST_ASIA_FONT_NAME = "Noto Sans CJK SC";

export function parseExportOptions(input: unknown): ExportOptions {
  return ExportOptionsSchema.parse(input);
}

export function resolveExportOptions(input: Partial<ExportOptions>): ExportOptions {
  return parseExportOptions({ ...DEFAULT_EXPORT_OPTIONS, ...input });
}

/** 平铺附录开关与嵌套排版选项都可能来自旧调用点，嵌套优先。 */
export function resolveTypographyOptions(input: Partial<ExportOptions> & {
  typography?: Partial<TypographyOptions>;
}): TypographyOptions {
  const flat: Partial<TypographyOptions> = {
    fontSizePt: input.fontSizePt,
    lineHeight: input.lineHeight,
    bodyFontFamily: input.bodyFontFamily,
    headingFontFamily: input.headingFontFamily,
    tocDepth: input.tocDepth,
    pageNumberPosition: input.pageNumberPosition,
    appendixSections: input.appendixSections,
  };
  const merged: Partial<TypographyOptions> = {
    ...DEFAULT_TYPOGRAPHY_OPTIONS,
    ...Object.fromEntries(Object.entries(flat).filter(([, value]) => value !== undefined)),
    ...(input.typography ?? {}),
  };
  return TypographyOptionsSchema.parse(merged);
}

export const EXPORT_CHINESE_PUNCTUATION = /[，。！？；：、（）【】《》“”‘’]/;
export const EXPORT_NO_LINE_START_PUNCTUATION = /^[，。！？；：、）】》”’]/;
export const EXPORT_NO_LINE_END_PUNCTUATION = /[（【《“‘]$/;

export function applyChineseLineBreakRules(line: string): string {
  if (line.length <= 1 || !EXPORT_CHINESE_PUNCTUATION.test(line)) {
    return line;
  }
  let adjusted = line;
  while (EXPORT_NO_LINE_START_PUNCTUATION.test(adjusted)) {
    adjusted = `　${adjusted}`;
  }
  while (EXPORT_NO_LINE_END_PUNCTUATION.test(adjusted)) {
    adjusted = `${adjusted}　`;
  }
  return adjusted;
}

export const CJK_FULLWIDTH_LETTER_PATTERN = /[Ａ-Ｚａ-ｚ０-９]/;

export function containsChineseText(text: string): boolean {
  return /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(text);
}
