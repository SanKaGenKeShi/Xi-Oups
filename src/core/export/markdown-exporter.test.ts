import { describe, expect, it } from "vitest";
import { exportToMarkdown, exportToTxt } from "./markdown-exporter";
import { CHINESE_SCENE_RELATIVE_PATH, TWO_CHAR_PERSON_NAMES } from "../../../tests/fixtures/chinese-manuscript";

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
              text: "沈砚把茶杯推到桌沿，林清站在门边，　",
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("TXT 与 Markdown 导出", () => {
  it("生成目录并套用卷/章/场景标题模板", () => {
    const markdown = exportToMarkdown(manuscript, {
      title: "长夜录",
      author: "沈砚",
      chapterTitleTemplate: "{sequence}·{scene}",
      includeToc: true,
      includeAppendix: true,
      lineBreakStyle: "normal",
    });
    expect(markdown).toContain("# 长夜录");
    expect(markdown).toContain("作者：沈砚");
    expect(markdown).toContain("## 目录");
    expect(markdown).toContain("- 第一卷·夜雨");
    expect(markdown).toContain("  - 第三章");
    expect(markdown).toContain("    - 第三章·夜谈");
    expect(markdown).toContain("### 第三章·夜谈");
    expect(markdown).toContain("沈砚把茶杯推到桌沿，林清站在门边，　");
    expect(markdown).toContain("全书字数：");
    expect(markdown).toContain("沈砚 1、林清 1");
  });

  it("pure TXT 导出不带 Markdown 标记且保留中文路径输入对应的正文", () => {
    const txt = exportToTxt(manuscript, {
      title: "长夜录",
      includeToc: true,
      includeAppendix: false,
      lineBreakStyle: "strict",
    });
    expect(txt).not.toContain("## 目录");
    expect(txt).not.toContain("### ");
    expect(txt).toContain("目录");
    expect(txt).toContain("沈砚把茶杯推到桌沿，林清站在门边，　");
    expect(txt).not.toContain("附录");
  });
});
