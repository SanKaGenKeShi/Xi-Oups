import { describe, expect, it } from "vitest";
import { ZipReader, Uint8ArrayReader } from "@zip.js/zip.js";
import { escapeDocxText, exportDocx, readDocxEntryText } from "./docx-exporter";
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
              text: `沈砚把茶杯推到桌沿，林清站在门边。<script>alert('xss')</script> & "引号"`,
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("真 DOCX 容器导出", () => {
  it("生成 ZIP 容器与必需 OOXML 部件，中文往返且显式 eastAsia 字体", async () => {
    const bytes = await exportDocx(manuscript, {
      title: "长夜录",
      author: "沈砚",
      includeToc: true,
      includePageNumbers: true,
    });
    expect(bytes.length).toBeGreaterThan(100);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const reader = new ZipReader(new Uint8ArrayReader(bytes));
    const names = (await reader.getEntries()).map((entry) => entry.filename);
    await reader.close();
    expect(names).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml",
      "word/styles.xml",
      "word/_rels/document.xml.rels",
      "docProps/core.xml",
    ]);

    const documentXml = await readDocxEntryText(bytes, "word/document.xml");
    const stylesXml = await readDocxEntryText(bytes, "word/styles.xml");
    const coreXml = await readDocxEntryText(bytes, "docProps/core.xml");
    expect(stylesXml).toContain('w:eastAsia="Noto Sans CJK SC"');
    expect(documentXml).toContain('w:eastAsia="Noto Sans CJK SC"');
    expect(documentXml).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
    expect(documentXml).toContain("目录");
    expect(documentXml).toContain("PAGE");
    expect(coreXml).toContain("<dc:title>长夜录</dc:title>");
    expect(coreXml).toContain("<dc:creator>沈砚</dc:creator>");
  });

  it("转义 XML 特殊字符与非法控制字符，页码与目录可关闭", async () => {
    expect(escapeDocxText("<a>&\"'\u0000沈砚")).toBe("&lt;a&gt;&amp;&quot;&apos;沈砚");
    const bytes = await exportDocx(manuscript, {
      title: "长夜录",
      includeToc: false,
      includePageNumbers: false,
    });
    const documentXml = await readDocxEntryText(bytes, "word/document.xml");
    expect(documentXml).not.toContain(">目录<");
    expect(documentXml).not.toContain("PAGE");
    expect(documentXml).not.toContain("<script>");
    expect(documentXml).toContain("&lt;script&gt;alert(&apos;xss&apos;)&lt;/script&gt; &amp; &quot;引号&quot;");
  });
});
