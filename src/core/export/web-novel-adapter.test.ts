import { describe, expect, it } from "vitest";
import {
  splitManuscriptForWebNovel,
  stripSensitiveFormatting,
  WEB_NOVEL_PLATFORM_PROFILES,
  WebNovelSplitOptionsSchema,
} from "./web-novel-adapter";
import {
  CHINESE_SCENE_RELATIVE_PATH,
  TWO_CHAR_PERSON_NAMES,
} from "../../../tests/fixtures/chinese-manuscript";

const manuscript = {
  volumes: [
    {
      volumeId: "019a0000-0000-7000-8000-000000000001",
      title: "第一卷·夜雨",
      chapters: [
        {
          chapterId: "019a0000-0000-7000-8000-000000000002",
          title: "第三章",
          scenes: [
            {
              sceneId: "019a0000-0000-7000-8000-000000000003",
              title: "夜谈",
              relativePath: CHINESE_SCENE_RELATIVE_PATH,
              text: [
                "# 第三章·夜雨",
                "沈砚把茶杯推到桌沿，林清站在门边，",
                "",
                "**林清**：「茶放这边。」",
                "[[批注：此处伏笔]]",
                "沈砚低声应了一声，窗外夜雨声压过了脚步。",
              ].join("\n"),
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("F11.2 网文平台适配", () => {
  it("按平台字数上限拆分为多个纯文本章节文件并生成目录", () => {
    const options = WebNovelSplitOptionsSchema.parse({
      platformId: "fanqie",
      maxWordsPerChapter: 20,
      chapterTitleTemplate: "第{index}章 {scene}",
      lineBreakStyle: "strict",
      includeToc: true,
    });
    const result = splitManuscriptForWebNovel(manuscript, options);
    expect(result.platformId).toBe("fanqie");
    expect(result.files.length).toBeGreaterThan(1);
    expect(result.files[0].fileName).toMatch(/^001-第1章/);
    expect(result.files[0].relativePath.startsWith("fanqie/")).toBe(true);
    expect(result.files.some((file) => file.content.includes("沈砚把茶杯推到桌沿，林清站在门边，"))).toBe(true);
    expect(result.tocContent).toContain("目录");
    expect(result.totalWords).toBe(result.files.reduce((sum, file) => sum + file.wordCount, 0));
    for (const file of result.files) {
      expect(file.wordCount).toBeLessThanOrEqual(20);
      expect(file.content).not.toContain("**");
      expect(file.content).not.toContain("[[批注");
      expect(file.content).not.toContain("# 第三章");
    }
  });

  it("清理敏感格式时保留 2 字中文人名与中文路径标题", () => {
    const cleaned = stripSensitiveFormatting(
      "## 第一卷/第三章·夜雨\n沈砚拿起茶杯，林清望着窗外。<!-- 私密备注 -->",
    );
    expect(cleaned).toContain("沈砚拿起茶杯，林清望着窗外。");
    expect(cleaned).toContain("第一卷/第三章·夜雨");
    expect(cleaned).not.toContain("<!--");
    expect(WEB_NOVEL_PLATFORM_PROFILES.qidian.maxWordsPerChapter).toBeGreaterThan(0);
  });

  it("章节标题模板只做字面替换，不把正文当模板解析", () => {
    const result = splitManuscriptForWebNovel(manuscript, {
      platformId: "generic",
      maxWordsPerChapter: 1000,
      chapterTitleTemplate: "第{index}章 {act}｜{title}",
      lineBreakStyle: "normal",
      includeToc: false,
    });
    expect(result.files[0].title).toContain("第一卷·夜雨｜夜谈");
    expect(result.tocContent).toBe("");
  });
});
