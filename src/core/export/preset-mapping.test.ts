import { describe, expect, it } from "vitest";
import { assertValidFormatPreset } from "../manuscript/format-preset";
import storyboardPresetJson from "../../../presets/formats/storyboard.json";
import { exportByPresetMapping, mapSceneLinesByPreset, serializeCsvCell } from "./preset-mapping";
import { CHINESE_SCENE_RELATIVE_PATH } from "../../../tests/fixtures/chinese-manuscript";

const preset = assertValidFormatPreset(storyboardPresetJson);

const manuscript = {
  volumes: [
    {
      volumeId: "019a0000-0000-7000-8000-000000000001",
      title: "第一卷",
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
                "台词：=1+1，沈砚说：「今夜雨大，别走」",
              ].join("\n"),
            },
          ],
        },
      ],
    },
  ],
};

describe("格式预设联动导出映射", () => {
  it("按 exportMapping 输出 Fountain 元素名、FDX 段落类型与 CSV 列", () => {
    const mapped = mapSceneLinesByPreset(manuscript.volumes[0].chapters[0].scenes[0].text, preset, CHINESE_SCENE_RELATIVE_PATH);
    expect(mapped.map((line) => line.fountainElementName)).toContain("Action");
    expect(mapped.some((line) => line.text.includes("沈砚"))).toBe(true);
    expect(mapped.some((line) => line.fdxParagraphType === "Dialogue")).toBe(true);

    const exported = exportByPresetMapping(manuscript, preset);
    expect(exported.presetId).toBe("storyboard");
    expect(exported.cssClassPrefix).toBe("xiopuspreset-storyboard-");
    expect(exported.csvContent).toContain("场景,镜号,景别与运镜,画面内容,台词与旁白,音效与配乐,时长");
    expect(exported.csvContent).toContain("夜谈");
    expect(exported.csvContent).toContain('"画面：沈砚把茶杯推到桌沿，林清站在门边。"');
    expect(exported.csvContent).toContain('"台词：=1+1，沈砚说：「今夜雨大，别走」"');
  });

  it("CSV 单元格对中文逗号、双引号与表格公式做安全转义", () => {
    expect(serializeCsvCell("沈砚，林清")).toBe('"沈砚，林清"');
    expect(serializeCsvCell('林清说："茶杯碎了"')).toBe('"林清说：""茶杯碎了"""');
    expect(serializeCsvCell("=HYPERLINK(\"evil\")")).toBe(`"'=HYPERLINK(""evil"")"`);
    expect(serializeCsvCell("+沈砚")).toBe("'+沈砚");
  });
});
