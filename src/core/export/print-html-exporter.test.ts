import { describe, expect, it } from "vitest";
import { exportPrintHtml, sanitizePrintFontStack } from "./print-html-exporter";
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
              text: "沈砚把茶杯推到桌沿，林清站在门边。<script>alert('xss')</script>",
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("PDF 打印 HTML 排版", () => {
  it("输出 @page、中文衬线与黑体回退、页码目录选项与低墨量样式", () => {
    const html = exportPrintHtml(manuscript, {
      title: "长夜录",
      author: "沈砚",
      pageSize: "A5",
      lowInk: true,
      includeToc: true,
      includePageNumbers: true,
      includeAppendix: true,
    });
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain("@page { size: A5; margin: 22mm 18mm;");
    expect(html).toContain("counter(page)");
    expect(html).toContain("Noto Serif CJK SC");
    expect(html).toContain("Noto Sans CJK SC");
    expect(html).toContain("line-break: strict");
    expect(html).toContain("widows: 2");
    expect(html).toContain("nav#xiopus-print-toc");
    expect(html).toContain("0.5pt dashed #999999");
    expect(html).toContain("附录");
    expect(html).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
    expect(html).not.toContain("window.print");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
    expect(html).not.toContain("http://");
    expect(html).not.toContain("https://");
  });

  it("字体栈净化阻断 CSS 注入并保留中文字体回退", () => {
    expect(sanitizePrintFontStack('SimSun; background: url("https://evil.test")')).toBe(
      '"Noto Sans CJK SC"',
    );
    expect(exportPrintHtml(manuscript, { includeToc: false, includePageNumbers: false })).not.toContain(
      "<nav id=\"xiopus-print-toc\"",
    );
  });
});
