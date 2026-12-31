import { describe, expect, it } from "vitest";
import { ZipReader, Uint8ArrayReader } from "@zip.js/zip.js";
import { assertValidFormatPreset } from "../manuscript/format-preset";
import storyboardPreset from "../../../presets/formats/storyboard.json";
import { escapeEpubXhtml, exportEpub, readEpubEntryText } from "./epub-exporter";
import { CHINESE_SCENE_RELATIVE_PATH, TWO_CHAR_PERSON_NAMES } from "../../../tests/fixtures/chinese-manuscript";

const preset = assertValidFormatPreset(storyboardPreset);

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
              text: `沈砚把茶杯推到桌沿，林清站在门边。<script>alert('xss')</script>`,
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("真 EPUB 3 容器导出", () => {
  it("mimetype 为首项且 STORE，中文与目录/页码/预设层级可往返验证", async () => {
    const bytes = await exportEpub(manuscript, preset, {
      title: "长夜录",
      author: "沈砚",
      includeToc: true,
      includePageNumbers: true,
      includeAppendix: true,
    });
    const reader = new ZipReader(new Uint8ArrayReader(bytes));
    const entries = await reader.getEntries();
    await reader.close();

    expect(entries[0].filename).toBe("mimetype");
    expect(entries[0].compressionMethod).toBe(0);
    expect(await readEpubEntryText(bytes, "mimetype")).toBe("application/epub+zip");
    expect(await readEpubEntryText(bytes, "META-INF/container.xml")).toContain("OEBPS/content.opf");

    const opf = await readEpubEntryText(bytes, "OEBPS/content.opf");
    const nav = await readEpubEntryText(bytes, "OEBPS/nav.xhtml");
    const css = await readEpubEntryText(bytes, "OEBPS/style.css");
    const chapter1 = await readEpubEntryText(bytes, "OEBPS/chapter-1.xhtml");
    expect(opf).toContain('version="3.0"');
    expect(opf).toContain("<dc:language>zh</dc:language>");
    expect(nav).toContain('xml:lang="zh"');
    expect(nav).toContain("目录");
    expect(css).toContain("@font-face");
    expect(css).toContain("Noto Sans CJK SC");
    expect(css).toContain("counter(page)");
    expect(chapter1).toContain('xml:lang="zh"');
    expect(chapter1).toContain(`${preset.levelLabels.act}：第一卷·夜雨`);
    expect(chapter1).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
    expect(chapter1).not.toContain("<script>");
    expect(await readEpubEntryText(bytes, "OEBPS/chapter-2.xhtml")).toContain("全书字数");
  });

  it("转义 XHTML 特殊字符，目录与页码选项可关闭", async () => {
    expect(escapeEpubXhtml("<script>&'\u0000沈砚")).toBe("&lt;script&gt;&amp;&#39;沈砚");
    const bytes = await exportEpub(manuscript, preset, {
      title: "长夜录",
      includeToc: false,
      includePageNumbers: false,
    });
    const opf = await readEpubEntryText(bytes, "OEBPS/content.opf");
    const css = await readEpubEntryText(bytes, "OEBPS/style.css");
    expect(opf).not.toContain('<itemref idref="nav"/>');
    expect(css).not.toContain("counter(page)");
    expect(await readEpubEntryText(bytes, "OEBPS/chapter-1.xhtml")).toContain(
      "&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;",
    );
  });
});
