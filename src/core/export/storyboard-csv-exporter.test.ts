import { describe, expect, it } from "vitest";
import { assertValidFormatPreset } from "../manuscript/format-preset";
import storyboardPreset from "../../../presets/formats/storyboard.json";
import {
  escapeStoryboardCsvCell,
  exportStoryboardTableCsv,
  STORYBOARD_CSV_UTF8_BOM,
} from "./storyboard-csv-exporter";
import { CHINESE_SCENE_RELATIVE_PATH, TWO_CHAR_PERSON_NAMES } from "../../../tests/fixtures/chinese-manuscript";

const preset = assertValidFormatPreset(storyboardPreset);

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
                '台词：=HYPERLINK("evil")，沈砚说："今夜雨大"',
              ].join("\n"),
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("分镜表 CSV 导出", () => {
  it("带 UTF-8 BOM 且列名来自预设映射，保留中文路径场景与 2 字人名", () => {
    const csv = exportStoryboardTableCsv(manuscript, preset);
    expect(csv.startsWith(STORYBOARD_CSV_UTF8_BOM)).toBe(true);
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
    expect(csv.split("\r\n")[0]).toBe(`${STORYBOARD_CSV_UTF8_BOM}场景,镜号,景别与运镜,画面内容,台词与旁白,音效与配乐,时长`);
    expect(csv).toContain("夜谈,镜号 1,,,,,");
    expect(csv).toContain('"画面：沈砚把茶杯推到桌沿，林清站在门边。"');
    expect(exportStoryboardTableCsv(manuscript, preset, { includeBom: false }).startsWith(STORYBOARD_CSV_UTF8_BOM)).toBe(false);
  });

  it("转义中文逗号、双引号与表格公式注入", () => {
    expect(escapeStoryboardCsvCell("沈砚，林清")).toBe('"沈砚，林清"');
    expect(escapeStoryboardCsvCell('林清说："茶杯碎了"')).toBe('"林清说：""茶杯碎了"""');
    expect(escapeStoryboardCsvCell('=HYPERLINK("evil")')).toBe(`"'=HYPERLINK(""evil"")"`);
    expect(escapeStoryboardCsvCell("+沈砚")).toBe("'+沈砚");
    const csv = exportStoryboardTableCsv(manuscript, preset, { includeBom: false });
    expect(csv).toContain('"台词：=HYPERLINK(""evil"")，沈砚说：""今夜雨大"""');
  });
});
