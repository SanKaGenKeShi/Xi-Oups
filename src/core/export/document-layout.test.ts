import { describe, expect, it } from "vitest";
import { CHINESE_SCENE_RELATIVE_PATH, TWO_CHAR_PERSON_NAMES } from "../../../tests/fixtures/chinese-manuscript";
import {
  buildDocumentLayoutPlan,
  buildPageNumberRule,
  sanitizeFontStack,
} from "./document-layout";
import { buildTableOfContentsLines } from "./export-manuscript";
import { exportToMarkdown } from "./markdown-exporter";
import { exportPrintHtml } from "./print-html-exporter";
import { buildPrintableDocument } from "./pdf-print-flow";
import { DEFAULT_TYPOGRAPHY_OPTIONS } from "./export-options";
import filmScreenplayPreset from "../../../presets/formats/film-screenplay.json";
import { assertValidFormatPreset } from "../manuscript";

const preset = assertValidFormatPreset(filmScreenplayPreset);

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
              text: "沈砚把茶杯推到桌沿，林清站在门边。",
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("F11.1 目录、页码、字体排版与附录选项", () => {
  it("目录深度可逐层裁剪，并支持页码标注", () => {
    const volumeOnly = buildDocumentLayoutPlan(manuscript, { tocDepth: "volume" });
    expect(volumeOnly.tocLines).toEqual(["第一卷·夜雨"]);

    const chapterLevel = buildDocumentLayoutPlan(manuscript, { tocDepth: "chapter" });
    expect(chapterLevel.tocLines).toEqual(["第一卷·夜雨", "  第三章"]);

    const sceneLevel = buildDocumentLayoutPlan(manuscript, {
      tocDepth: "scene",
      tocPageNumbers: { "xiopus-scene-1": 7 },
    });
    expect(sceneLevel.tocLines).toEqual(["第一卷·夜雨", "  第三章", "    第一卷·夜雨/第三章/夜谈"]);
    expect(buildTableOfContentsLines([
      {
        anchorId: "xiopus-scene-1",
        level: "chapter",
        levelNumber: "1",
        displayTitle: "夜谈",
        volumeTitle: "第一卷·夜雨",
        chapterTitle: "第三章",
        sceneTitle: "",
        sceneIndex: 0,
        text: "",
      },
    ], false, { pageNumbers: { "xiopus-scene-1": 7 } })).toEqual(["  夜谈  7"]);
  });

  it("页码位置与起始页码生成可打印 @page 规则，关闭时不生成", () => {
    expect(buildPageNumberRule(false, "bottom-center", '"SimSun"', 1)).toBeNull();
    expect(buildPageNumberRule(true, "bottom-right", '"SimSun"', 3)).toContain(
      "@bottom-right { content: counter(page); font-family: \"SimSun\";",
    );
    expect(buildPageNumberRule(true, "top-right", '"SimSun"', 1)).toContain("@top-right");
    expect(buildPageNumberRule(true, "bottom-center", '"SimSun"', 3)).toContain("counter-reset: page 2;");
  });

  it("正文与标题字体栈分离且净化 CSS 注入，字号行距受 Zod 边界约束", () => {
    const plan = buildDocumentLayoutPlan(manuscript, {
      bodyFontFamily: 'SimSun; background: url("https://evil.test")',
      headingFontFamily: "思源黑体, Microsoft YaHei",
      fontSizePt: 12.5,
      lineHeight: 2.0,
    });
    expect(plan.bodyFontStack).toContain('"Noto Serif CJK SC"');
    expect(plan.bodyFontStack).not.toContain("url(");
    expect(plan.bodyFontStack).not.toContain(";");
    expect(plan.headingFontStack).toContain('"思源黑体"');
    expect(plan.fontSizePt).toBe(12.5);
    expect(plan.lineHeight).toBe(2.0);
    expect(() => buildDocumentLayoutPlan(manuscript, { fontSizePt: 3 })).toThrow();
    expect(() => buildDocumentLayoutPlan(manuscript, { lineHeight: 9 })).toThrow();
  });

  it("附录分区可独立开关", () => {
    const full = buildDocumentLayoutPlan(manuscript, {
      includeAppendix: true,
      appendixSections: DEFAULT_TYPOGRAPHY_OPTIONS.appendixSections,
    });
    expect(full.appendixLines.some((line) => line.startsWith("全书字数："))).toBe(true);
    expect(full.appendixLines.some((line) => line.includes("沈砚"))).toBe(true);

    const onlyWordCount = buildDocumentLayoutPlan(manuscript, {
      includeAppendix: true,
      appendixSections: { wordCount: true, chapterBreakdown: false, characterMentions: false },
    });
    expect(onlyWordCount.appendixLines).toHaveLength(1);
    expect(onlyWordCount.appendixLines[0]).toMatch(/^全书字数：/);
  });

  it("中文路径与 2 字人名在打印载荷、Markdown 与系统打印约定中保持一致", () => {
    const html = exportPrintHtml(manuscript, {
      title: "长夜录·沈砚",
      includeToc: true,
      includePageNumbers: true,
      includeAppendix: true,
      tocDepth: "volume",
      pageNumberPosition: "bottom-right",
      fontSizePt: 12,
      lineHeight: 2.0,
      tocPageNumbers: { "xiopus-volume-1": 2 },
    });
    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain("@bottom-right");
    expect(html).toContain("font-size: 12pt; line-height: 2;");
    expect(html).toContain('class="toc-volume">第一卷·夜雨<span class="toc-page-number">2</span>');
    expect(html).not.toContain('<li class="toc-scene"');
    expect(html).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
    expect(html).toContain("人物提及次数：");
    expect(html).not.toContain("<script");

    const markdown = exportToMarkdown(manuscript, {
      includeToc: true,
      includeAppendix: true,
      tocDepth: "chapter",
      appendixSections: { wordCount: true, chapterBreakdown: false, characterMentions: true },
    });
    expect(markdown).toContain("  - 第三章");
    expect(markdown).not.toContain("    夜谈");
    expect(markdown).toContain("沈砚 1");
    expect(markdown).toContain("林清 1");

    const printable = buildPrintableDocument(manuscript, preset, {
      title: "长夜录·沈砚",
      includePageNumbers: true,
      pageNumberPosition: "top-right",
      tocDepth: "scene",
      appendixSections: { wordCount: true, chapterBreakdown: false, characterMentions: false },
    });
    expect(printable.callContract.platformCommandName).toBe("print_printable_html");
    expect(printable.callContract.pageNumberPosition).toBe("top-right");
    expect(printable.callContract.tocDepth).toBe("scene");
    expect(printable.callContract.outputProducedByCore).toBe(false);
    expect(printable.callContract.htmlDocument).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
  });

  it("字体栈净化阻断任意分号与伪字体名注入", () => {
    expect(sanitizeFontStack("evil; position: fixed", "Noto Sans CJK SC")).toBe(
      '"Noto Sans CJK SC"',
    );
  });
});
