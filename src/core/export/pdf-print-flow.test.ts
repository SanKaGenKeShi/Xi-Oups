import { describe, expect, it } from "vitest";
import { assertValidFormatPreset } from "../manuscript/format-preset";
import storyboardPreset from "../../../presets/formats/storyboard.json";
import {
  PRINT_COMMAND_NAME,
  PRINT_MARGIN_MM,
  PRINT_PAPER_SIZE,
  buildPrintableDocument,
} from "./pdf-print-flow";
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
              text: "沈砚把茶杯推到桌沿，林清站在门边。",
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("F11.1 系统打印 PDF 接线", () => {
  it("产出系统打印载荷与 A4 打印配置，保留 2 字中文人名与中文路径", () => {
    const printable = buildPrintableDocument(manuscript, preset, {
      title: "长夜录",
      documentTitle: "长夜录·打印稿",
      includeToc: true,
      includePageNumbers: true,
      lowInk: true,
    });
    expect(printable.presetId).toBe("storyboard");
    expect(printable.sceneCount).toBe(1);
    expect(printable.documentTitle).toBe("长夜录·打印稿");
    expect(printable.html).toContain("沈砚把茶杯推到桌沿，林清站在门边。");
    expect(printable.html).toContain("第一卷·夜雨");
    expect(printable.html).toContain("<nav id=\"xiopus-print-toc\"");
    expect(printable.html).toContain("counter(page)");
    expect(printable.html).toContain("@page { size: A4;");
    expect(printable.html).not.toContain("window.print");

    const contract = printable.callContract;
    expect(contract.commandName).toBe(PRINT_COMMAND_NAME);
    expect(contract.deliveryMode).toBe("system_print_save_as_pdf");
    expect(contract.htmlDocument).toBe(printable.html);
    expect(contract.pageSettings.paperSize).toBe(PRINT_PAPER_SIZE);
    expect(contract.pageSettings.marginMm).toEqual(PRINT_MARGIN_MM);
    expect(contract.pageSettings.prefersLowInk).toBe(true);
    expect(contract.includeToc).toBe(true);
    expect(contract.includePageNumbers).toBe(true);
    expect(contract.outputProducedByCore).toBe(false);
    expect(contract.printApiAvailableInFrontend).toBe(false);
  });

  it("目录与页码选项可独立关闭，不伪造 PDF 二进制", () => {
    const printable = buildPrintableDocument(manuscript, preset, {
      title: "长夜录",
      includeToc: false,
      includePageNumbers: false,
    });
    expect(printable.html).not.toContain("<nav id=\"xiopus-print-toc\"");
    expect(printable.html).not.toContain("counter(page)");
    expect(printable.callContract.includeToc).toBe(false);
    expect(printable.callContract.includePageNumbers).toBe(false);
    expect(printable.callContract.outputExtension).toBe(".pdf");
    expect(printable.callContract.outputProducedByCore).toBe(false);
  });
});
