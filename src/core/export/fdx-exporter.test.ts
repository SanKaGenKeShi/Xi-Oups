import { describe, expect, it } from "vitest";
import { assertValidFormatPreset } from "../manuscript/format-preset";
import storyboardPreset from "../../../presets/formats/storyboard.json";
import { escapeFdxText, exportToFdx, sanitizeFdxParagraphType } from "./fdx-exporter";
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
              text: [
                "镜号 1",
                "画面：沈砚把茶杯推到桌沿，林清站在门边。",
                "台词：<script>alert('xss')</script> & \"茶杯\"",
              ].join("\n"),
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("FDX XML 导出", () => {
  it("段落类型来自格式预设映射，保留 2 字中文人名与中文路径", () => {
    const xml = exportToFdx(manuscript, preset, { title: "长夜录", author: "沈砚", includeToc: true });
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8" standalone="no" ?>');
    expect(xml).toContain("<FinalDraft type=\"FinalDraft\" version=\"11\">");
    expect(xml).toContain("<ScriptName>长夜录</ScriptName>");
    expect(xml).toContain("<Author>沈砚</Author>");
    expect(xml).toContain('<Paragraph Type="Scene Heading">');
    expect(xml).toContain('<Paragraph Type="Action">');
    expect(xml).toContain('<Paragraph Type="Dialogue">');
    expect(xml).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
    expect(xml).toContain("目录");
  });

  it("转义 XML 特殊字符与控制字符，防止注入", () => {
    expect(escapeFdxText('<script>alert("xss")\'</script> & 沈砚')).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&apos;&lt;/script&gt; &amp; 沈砚",
    );
    expect(escapeFdxText("沈砚\u0000林清")).toBe("沈砚林清");
    expect(sanitizeFdxParagraphType('Action" onclick="evil()')).toBe("Action onclick=evil()");
    const xml = exportToFdx(manuscript, preset);
    expect(xml).not.toContain("<script>");
    expect(xml).toContain("&lt;script&gt;alert(&apos;xss&apos;)&lt;/script&gt; &amp; &quot;茶杯&quot;");
  });
});
