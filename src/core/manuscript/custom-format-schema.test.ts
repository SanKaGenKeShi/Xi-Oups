import { describe, expect, it } from "vitest";
import {
  analyzeTransitionGraph,
  assertValidCustomFormat,
  toFormatPreset,
  validateCustomFormat,
  type CustomFormat,
} from "./custom-format-schema";

const baseCustomFormat: CustomFormat = {
  presetId: "custom-screenplay",
  displayName: "自定义剧本格式",
  mode: "screenplay",
  basedOnPresetId: "film-screenplay",
  version: 1,
  customElementIds: ["voiceOver"],
  lineElements: [
    {
      elementId: "sceneHeading",
      displayName: "场景标题",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: {
        fontFamily: "Noto Sans Mono CJK SC",
        fontSizePt: 12,
        bold: true,
        italic: false,
        underline: false,
        lineSpacing: 1.2,
        spaceBeforePt: 8,
        spaceAfterPt: 4,
      },
      recognitionRule: {
        regex: "^(?:内景|外景|场景)",
        matchesScenePathHint: true,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "custom-scene-heading",
    },
    {
      elementId: "action",
      displayName: "动作",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: {
        fontFamily: "Noto Sans CJK SC",
        fontSizePt: 12,
        bold: false,
        italic: false,
        underline: false,
        lineSpacing: 1.2,
        spaceBeforePt: 0,
        spaceAfterPt: 4,
      },
      recognitionRule: {
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "custom-action",
    },
    {
      elementId: "voiceOver",
      displayName: "旁白",
      indentLeft: 24,
      indentRight: 24,
      uppercaseRule: "none",
      fontStyle: {
        fontFamily: "Noto Sans CJK SC",
        fontSizePt: 12,
        bold: false,
        italic: true,
        underline: false,
        lineSpacing: 1.2,
        spaceBeforePt: 2,
        spaceAfterPt: 2,
      },
      recognitionRule: {
        prefix: "旁白：",
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "custom-voice-over",
    },
  ],
  transitions: {
    Enter: [
      { fromElementId: "sceneHeading", toElementId: "action" },
      { fromElementId: "action", toElementId: "voiceOver" },
      { fromElementId: "voiceOver", toElementId: "voiceOver" },
    ],
    Tab: [
      { fromElementId: "sceneHeading", toElementId: "action" },
      { fromElementId: "action", toElementId: "voiceOver" },
      { fromElementId: "voiceOver", toElementId: "voiceOver" },
    ],
    "Shift+Enter": [
      { fromElementId: "sceneHeading", toElementId: "sceneHeading" },
      { fromElementId: "action", toElementId: "action" },
      { fromElementId: "voiceOver", toElementId: "voiceOver" },
    ],
  },
  numbering: {
    autoNumber: true,
    formatTemplate: "第{sequence}场",
    targetElementId: "sceneHeading",
    startAt: 1,
  },
  duration: {
    sceneHeading: { unit: "secondsPerLine", seconds: 0 },
    action: { unit: "secondsPerLine", seconds: 3 },
    voiceOver: { unit: "secondsPerCharacter", seconds: 0.25 },
  },
  levelLabels: { act: "幕", sequence: "场次", scene: "场景" },
  exportMapping: {
    fountainElementName: {
      sceneHeading: "Scene Heading",
      action: "Action",
      voiceOver: "Dialogue",
    },
    fdxParagraphType: {
      sceneHeading: "Scene Heading",
      action: "Action",
      voiceOver: "Dialogue",
    },
    csvColumns: [
      { columnName: "旁白", sourceElementId: "voiceOver" },
    ],
    cssClassPrefix: "custom-",
  },
};

function cloneFormat(): CustomFormat {
  return structuredClone(baseCustomFormat);
}

describe("F6.8 自定义格式 schema", () => {
  it("完整自定义格式通过校验并可转换为 FormatPreset", () => {
    const result = validateCustomFormat(baseCustomFormat);
    expect(result.success).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.format?.customElementIds).toEqual(["voiceOver"]);
    expect(toFormatPreset(assertValidCustomFormat(baseCustomFormat)).presetId).toBe("custom-screenplay");
  });

  it("拒绝非法缩进、负字号与非法模式", () => {
    const negativeIndent = cloneFormat();
    negativeIndent.lineElements[0].indentLeft = -1;
    expect(validateCustomFormat(negativeIndent).success).toBe(false);

    const invalidMode = cloneFormat() as unknown as Record<string, unknown>;
    invalidMode.mode = "novel";
    expect(validateCustomFormat(invalidMode).success).toBe(false);
  });

  it("检测无法编译的识别正则与重复 CSS 类", () => {
    const brokenRegex = cloneFormat();
    brokenRegex.lineElements[0].recognitionRule.regex = "^(?:未闭合";
    const brokenResult = validateCustomFormat(brokenRegex);
    expect(brokenResult.success).toBe(false);
    expect(brokenResult.issues.some((issue) => issue.message.includes("识别正则无法编译"))).toBe(true);

    const duplicateCss = cloneFormat();
    duplicateCss.lineElements[2].cssClass = duplicateCss.lineElements[1].cssClass;
    expect(validateCustomFormat(duplicateCss).issues.some((issue) => issue.message.includes("CSS 类重复"))).toBe(true);
  });

  it("检测编号模板占位符与导出映射引用", () => {
    const badTemplate = cloneFormat();
    badTemplate.numbering.formatTemplate = "无占位符";
    expect(validateCustomFormat(badTemplate).issues.some((issue) => issue.path === "numbering.formatTemplate")).toBe(true);

    const badMapping = cloneFormat();
    badMapping.exportMapping.csvColumns.push({ columnName: "未知", sourceElementId: "ghost" });
    expect(validateCustomFormat(badMapping).issues.some((issue) => issue.message.includes("引用未知元素 ghost"))).toBe(true);
  });
});

describe("F6.8 流转图死路、可达性与无环", () => {
  it("三键流转图无死路、无不可达元素、无环", () => {
    const graph = analyzeTransitionGraph(baseCustomFormat);
    expect(graph.deadEnds).toEqual([]);
    expect(graph.unreachableElementIds).toEqual([]);
    expect(graph.cycles).toEqual([]);
  });

  it("检测单个触发键的死路元素", () => {
    const deadEnd = cloneFormat();
    deadEnd.transitions.Tab = deadEnd.transitions.Tab.filter(
      (target) => target.fromElementId !== "voiceOver",
    );
    const result = validateCustomFormat(deadEnd);
    expect(result.success).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes("Tab 流转存在死路元素 voiceOver"))).toBe(true);
  });

  it("检测从首元素不可达的元素", () => {
    const unreachable = cloneFormat();
    unreachable.transitions = {
      Enter: [{ fromElementId: "sceneHeading", toElementId: "action" }],
      Tab: [{ fromElementId: "sceneHeading", toElementId: "action" }],
      "Shift+Enter": [{ fromElementId: "sceneHeading", toElementId: "action" }],
    };
    const result = validateCustomFormat(unreachable);
    expect(result.success).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes("不可达"))).toBe(true);
  });

  it("检测流转成环", () => {
    const cyclic = cloneFormat();
    cyclic.transitions.Tab.push({ fromElementId: "action", toElementId: "sceneHeading" });
    const result = validateCustomFormat(cyclic);
    expect(result.success).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes("流转成环"))).toBe(true);
  });
});
