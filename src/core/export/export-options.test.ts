import { describe, expect, it } from "vitest";
import {
  applyChineseLineBreakRules,
  DEFAULT_EXPORT_OPTIONS,
  ExportOptionsSchema,
  parseExportOptions,
  resolveExportOptions,
} from "./export-options";
import { computeExportWordCount, countManuscriptWords } from "./export-manuscript";
import { TWO_CHAR_PERSON_NAMES, CHINESE_SCENE_RELATIVE_PATH } from "../../../tests/fixtures/chinese-manuscript";

const sampleManuscript = {
  volumes: [
    {
      volumeId: "019a0000-0000-7000-8000-000000000001",
      title: "第一卷",
      chapters: [
        {
          chapterId: "019a0000-0000-7000-8000-000000000002",
          title: "第三章·夜雨",
          scenes: [
            {
              sceneId: "019a0000-0000-7000-8000-000000000003",
              title: "第三章·夜雨",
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

describe("ExportOptionsSchema 与中文排版选项", () => {
  it("校验五种导出格式与默认项", () => {
    for (const format of ["txt", "markdown", "docx-html", "epub-html", "pdf-html"]) {
      expect(ExportOptionsSchema.safeParse({ ...resolveExportOptions({}), format }).success).toBe(true);
    }
    expect(parseExportOptions({ ...DEFAULT_EXPORT_OPTIONS, format: "pdf-html" }).format).toBe("pdf-html");
    expect(ExportOptionsSchema.safeParse({ ...resolveExportOptions({}), format: "unknown" }).success).toBe(false);
  });

  it("strict 样式下中文标点不落在行首或行尾", () => {
    expect(applyChineseLineBreakRules("，沈砚把茶杯推到桌沿。")).toMatch(/^　，/);
    expect(applyChineseLineBreakRules("沈砚说（")).toMatch(/（　$/);
    expect(applyChineseLineBreakRules("沈砚把茶杯推到桌沿。")).toBe("沈砚把茶杯推到桌沿。");
  });

  it("字数统计正确处理二字人名与中文路径场景", () => {
    expect(countManuscriptWords("沈砚把茶杯推到桌沿，林清站在门边。")).toBe(15);
    const result = computeExportWordCount(sampleManuscript);
    expect(result.total).toBe(15);
    expect(result.characters.map((character) => character.name)).toEqual(["沈砚", "林清"]);
    expect(sampleManuscript.volumes[0].chapters[0].scenes[0].relativePath).toBe(CHINESE_SCENE_RELATIVE_PATH);
  });
});
