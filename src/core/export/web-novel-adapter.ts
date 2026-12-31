import { z } from "zod";
import {
  applyChineseLineBreakRules,
  type ExportManuscript,
  type ExportScene,
} from "./export-options";
import { countManuscriptWords, renderChapterTitleTemplate } from "./export-manuscript";

export const WebNovelPlatformSchema = z.enum([
  "qidian",
  "fanqie",
  "jjwxc",
  "tomato",
  "generic",
]);
export type WebNovelPlatform = z.infer<typeof WebNovelPlatformSchema>;

export const WebNovelPlatformProfileSchema = z.object({
  platformId: WebNovelPlatformSchema,
  displayName: z.string().min(1),
  maxWordsPerChapter: z.number().int().positive(),
  defaultChapterTitleTemplate: z.string().min(1),
  removesSensitiveFormatting: z.boolean(),
});
export type WebNovelPlatformProfile = z.infer<typeof WebNovelPlatformProfileSchema>;

export const WEB_NOVEL_PLATFORM_PROFILES: Readonly<Record<WebNovelPlatform, WebNovelPlatformProfile>> = {
  qidian: {
    platformId: "qidian",
    displayName: "起点中文网",
    maxWordsPerChapter: 3000,
    defaultChapterTitleTemplate: "第{index}章 {scene}",
    removesSensitiveFormatting: true,
  },
  fanqie: {
    platformId: "fanqie",
    displayName: "番茄小说",
    maxWordsPerChapter: 2000,
    defaultChapterTitleTemplate: "第{index}章 {scene}",
    removesSensitiveFormatting: true,
  },
  jjwxc: {
    platformId: "jjwxc",
    displayName: "晋江文学城",
    maxWordsPerChapter: 3000,
    defaultChapterTitleTemplate: "第{index}章 {scene}",
    removesSensitiveFormatting: true,
  },
  tomato: {
    platformId: "tomato",
    displayName: "番茄免费小说",
    maxWordsPerChapter: 2000,
    defaultChapterTitleTemplate: "第{index}章 {scene}",
    removesSensitiveFormatting: true,
  },
  generic: {
    platformId: "generic",
    displayName: "通用网文平台",
    maxWordsPerChapter: 3000,
    defaultChapterTitleTemplate: "第{index}章 {scene}",
    removesSensitiveFormatting: true,
  },
};

export const WebNovelSplitOptionsSchema = z.object({
  platformId: WebNovelPlatformSchema,
  maxWordsPerChapter: z.number().int().positive().optional(),
  chapterTitleTemplate: z.string().min(1).optional(),
  lineBreakStyle: z.enum(["strict", "normal"]),
  includeToc: z.boolean(),
});
export type WebNovelSplitOptions = z.infer<typeof WebNovelSplitOptionsSchema>;

export interface WebNovelChapterFile {
  fileName: string;
  relativePath: string;
  chapterNumber: number;
  title: string;
  wordCount: number;
  sceneIds: string[];
  content: string;
}

export interface WebNovelSplitResult {
  platformId: WebNovelPlatform;
  files: WebNovelChapterFile[];
  tocContent: string;
  totalWords: number;
}

const MARKDOWN_HEADING_PATTERN = /^#{1,6}\s+/gm;
const SENSITIVE_FORMATTING_PATTERNS = [
  /\[\[[^\]]*\]\]/g,
  /\]\]<<[^\n]*?>>/g,
  /<!--[\s\S]*?-->/g,
];

/** 网文平台不接收 Markdown 标记与批注语法，先中性化为纯文本再计字数。 */
export function stripSensitiveFormatting(text: string): string {
  let cleaned = text.replace(/\r\n?/g, "\n");
  const firstNonBlankLine = cleaned.split("\n").find((line) => line.trim().length > 0) ?? "";
  if (MARKDOWN_HEADING_PATTERN.test(firstNonBlankLine)) {
    cleaned = cleaned.replace(MARKDOWN_HEADING_PATTERN, "");
  }
  MARKDOWN_HEADING_PATTERN.lastIndex = 0;
  for (const pattern of SENSITIVE_FORMATTING_PATTERNS) {
    cleaned = cleaned.replace(pattern, "");
  }
  return cleaned
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

export interface WebNovelParagraph {
  text: string;
  wordCount: number;
}

export function splitSceneIntoParagraphs(scene: ExportScene): WebNovelParagraph[] {
  return stripSensitiveFormatting(scene.text)
    .split(/\n{2,}|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => ({
      text: applyChineseLineBreakRules(line),
      wordCount: countManuscriptWords(line),
    }));
}

function sanitizePlatformFileName(title: string, chapterNumber: number): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\r\n\t]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const safeTitle = cleaned.length > 0 ? cleaned.slice(0, 48) : "未命名章节";
  return `${String(chapterNumber).padStart(3, "0")}-${safeTitle}.txt`;
}

export function splitManuscriptForWebNovel(
  manuscript: ExportManuscript,
  options: WebNovelSplitOptions,
): WebNovelSplitResult {
  const profile = WEB_NOVEL_PLATFORM_PROFILES[options.platformId];
  const maxWordsPerChapter = options.maxWordsPerChapter ?? profile.maxWordsPerChapter;
  const titleTemplate = options.chapterTitleTemplate ?? profile.defaultChapterTitleTemplate;

  const draftChapters: Array<{
    titleParts: { act: string; sequence: string; scene: string; index: string; title: string };
    paragraphs: string[];
    wordCount: number;
    sceneIds: string[];
  }> = [];
  let globalChapterNumber = 0;

  for (const volume of manuscript.volumes) {
    for (const chapter of volume.chapters) {
      for (const scene of chapter.scenes) {
        const paragraphs = splitSceneIntoParagraphs(scene);
        if (paragraphs.length === 0) {
          continue;
        }
        let current = {
          titleParts: {
            act: volume.title,
            sequence: chapter.title,
            scene: scene.title,
            index: "",
            title: scene.title,
          },
          paragraphs: [] as string[],
          wordCount: 0,
          sceneIds: [] as string[],
        };

        for (const paragraph of paragraphs) {
          const wouldExceed = current.paragraphs.length > 0 && current.wordCount + paragraph.wordCount > maxWordsPerChapter;
          if (wouldExceed) {
            globalChapterNumber += 1;
            current.titleParts.index = String(globalChapterNumber);
            draftChapters.push(current);
            current = {
              titleParts: { ...current.titleParts },
              paragraphs: [],
              wordCount: 0,
              sceneIds: [],
            };
          }
          current.paragraphs.push(paragraph.text);
          current.wordCount += paragraph.wordCount;
          if (!current.sceneIds.includes(scene.sceneId)) {
            current.sceneIds.push(scene.sceneId);
          }
        }
        globalChapterNumber += 1;
        current.titleParts.index = String(globalChapterNumber);
        draftChapters.push(current);
      }
    }
  }

  const files: WebNovelChapterFile[] = draftChapters.map((draft, index) => {
    const chapterNumber = index + 1;
    const title =
      renderChapterTitleTemplate(titleTemplate, { ...draft.titleParts, index: String(chapterNumber) }) ||
      `第${chapterNumber}章`;
    const separator = options.lineBreakStyle === "strict" ? "\n\n" : "\n\n";
    const body = draft.paragraphs.join(separator);
    const content = `${title}\n\n${body}\n`;
    return {
      fileName: sanitizePlatformFileName(title, chapterNumber),
      relativePath: `${profile.platformId}/${sanitizePlatformFileName(title, chapterNumber)}`,
      chapterNumber,
      title,
      wordCount: draft.wordCount,
      sceneIds: draft.sceneIds,
      content,
    };
  });

  const tocLines = files.map((file) => `${file.chapterNumber}. ${file.title} (${file.wordCount}字)`);
  const tocContent = options.includeToc ? `目录\n${tocLines.join("\n")}\n` : "";
  const totalWords = files.reduce((sum, file) => sum + file.wordCount, 0);

  return { platformId: profile.platformId, files, tocContent, totalWords };
}
