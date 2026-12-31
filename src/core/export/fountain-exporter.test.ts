import { describe, expect, it } from "vitest";
import { assertValidFormatPreset, type FormatPreset } from "../manuscript/format-preset";
import { escapeCsvCell, exportStoryboardCsv, exportToFountain, serializeCsv } from "./fountain-exporter";
import { CHINESE_SCENE_RELATIVE_PATH, TWO_CHAR_PERSON_NAMES } from "../../../tests/fixtures/chinese-manuscript";

const storyboardPreset = assertValidFormatPreset({
  presetId: "storyboard",
  displayName: "分镜表",
  mode: "storyboard",
  lineElements: [
    {
      elementId: "sceneHeading",
      displayName: "场次标题",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: { fontFamily: "Noto Sans CJK SC", fontSizePt: 13, bold: true, italic: false, underline: false, lineSpacing: 1.2, spaceBeforePt: 12, spaceAfterPt: 6 },
      recognitionRule: { regex: "^(?:场次|场景|镜号|SCENE)", matchesScenePathHint: true, requiresPreviousBlankLine: false, requiresFollowingNonBlankLine: false, rejectsAllUppercaseLatin: false, excludesTrailingColon: false, excludesCjkPunctuation: false },
      cssClass: "xiopuspreset-storyboard-scene-heading",
    },
    {
      elementId: "shotNumber",
      displayName: "镜号",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: { fontFamily: "Noto Sans CJK SC", fontSizePt: 12, bold: true, italic: false, underline: false, lineSpacing: 1.2, spaceBeforePt: 8, spaceAfterPt: 2 },
      recognitionRule: { regex: "^镜号", matchesScenePathHint: false, requiresPreviousBlankLine: false, requiresFollowingNonBlankLine: false, rejectsAllUppercaseLatin: false, excludesTrailingColon: false, excludesCjkPunctuation: false },
      cssClass: "xiopuspreset-storyboard-shot-number",
    },
    {
      elementId: "visualDescription",
      displayName: "画面内容",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: { fontFamily: "Noto Sans CJK SC", fontSizePt: 12, bold: false, italic: false, underline: false, lineSpacing: 1.4, spaceBeforePt: 0, spaceAfterPt: 4 },
      recognitionRule: { prefix: "画面：", matchesScenePathHint: false, requiresPreviousBlankLine: false, requiresFollowingNonBlankLine: false, rejectsAllUppercaseLatin: false, excludesTrailingColon: false, excludesCjkPunctuation: false },
      cssClass: "xiopuspreset-storyboard-visual-description",
    },
    {
      elementId: "dialogue",
      displayName: "台词与旁白",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: { fontFamily: "Noto Sans CJK SC", fontSizePt: 12, bold: false, italic: false, underline: false, lineSpacing: 1.4, spaceBeforePt: 0, spaceAfterPt: 4 },
      recognitionRule: { regex: "^台词：", matchesScenePathHint: false, requiresPreviousBlankLine: false, requiresFollowingNonBlankLine: false, rejectsAllUppercaseLatin: false, excludesTrailingColon: false, excludesCjkPunctuation: false },
      cssClass: "xiopuspreset-storyboard-dialogue",
    },
  ],
  transitions: { Enter: [], Tab: [], "Shift+Enter": [] },
  numbering: { autoNumber: true, formatTemplate: "场次 {sequence}", targetElementId: "shotNumber", startAt: 1 },
  duration: {
    sceneHeading: { unit: "secondsPerLine", seconds: 0 },
    shotNumber: { unit: "secondsPerLine", seconds: 0 },
    visualDescription: { unit: "secondsPerLine", seconds: 2 },
    dialogue: { unit: "secondsPerCharacter", seconds: 0.2 },
  },
  levelLabels: { act: "幕", sequence: "场次", scene: "场景" },
  exportMapping: {
    fountainElementName: {
      sceneHeading: "Scene Heading",
      shotNumber: "Shot",
      visualDescription: "Action",
      dialogue: "Dialogue",
    },
    fdxParagraphType: {
      sceneHeading: "Scene Heading",
      shotNumber: "Shot",
      visualDescription: "Action",
      dialogue: "Dialogue",
    },
    csvColumns: [
      { columnName: "镜号", sourceElementId: "shotNumber" },
      { columnName: "画面内容", sourceElementId: "visualDescription" },
      { columnName: "台词与旁白", sourceElementId: "dialogue" },
    ],
    cssClassPrefix: "xiopuspreset-storyboard-",
  },
});

const screenplayPreset: FormatPreset = {
  ...storyboardPreset,
  presetId: "film-screenplay",
  mode: "screenplay",
  exportMapping: {
    ...storyboardPreset.exportMapping,
    fountainElementName: {
      ...storyboardPreset.exportMapping.fountainElementName,
      character: "Character",
      transition: "Transition",
    },
    csvColumns: [],
  },
};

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
                "台词：沈砚说「今夜雨大，别走。」",
              ].join("\n"),
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("Fountain 与分镜表 CSV 导出", () => {
  it("按预设导出 Fountain，保留 2 字中文人名与中文路径标题", () => {
    const fountain = exportToFountain(manuscript, screenplayPreset, {
      title: "长夜录",
      includeToc: true,
      lineBreakStyle: "normal",
    });
    expect(fountain).toContain("Title: 长夜录");
    expect(fountain).toContain("# 目录");
    expect(fountain).toContain("- 第一卷/第三章/夜谈");
    expect(fountain).toContain("画面：沈砚把茶杯推到桌沿，林清站在门边。");
    expect(fountain).toContain("台词：沈砚说「今夜雨大，别走。」");
  });

  it("CSV 正确转义英文逗号、中文逗号、双引号与公式", () => {
    expect(escapeCsvCell("沈砚说：「今夜雨大，别走。」")).toBe('"沈砚说：「今夜雨大，别走。」"');
    expect(escapeCsvCell("沈砚，林清")).toBe('"沈砚，林清"');
    expect(escapeCsvCell('林清说："茶杯碎了"，沈砚沉默。')).toBe('"林清说：""茶杯碎了""，沈砚沉默。"');
    expect(serializeCsv([["镜号", "画面内容"], ["镜号 1", "沈砚，林清"]])).toBe(
      '镜号,画面内容\r\n镜号 1,"沈砚，林清"\r\n',
    );
    expect(serializeCsv([["=1+1"], ["+沈砚"]])).toBe("'=1+1\r\n'+沈砚\r\n");
  });

  it("按 csvColumns 导出分镜表并保留中文场景列", () => {
    const csv = exportStoryboardCsv(manuscript, storyboardPreset);
    expect(csv.split("\r\n")[0]).toBe("场景,镜号,画面内容,台词与旁白");
    expect(csv).toContain('夜谈,镜号 1,,');
    expect(csv).toContain('夜谈,,"画面：沈砚把茶杯推到桌沿，林清站在门边。",');
    expect(csv).toContain('夜谈,,,"台词：沈砚说「今夜雨大，别走。」"');
  });
});
