import { EditorState } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import { assertValidFormatPreset, type FormatPreset } from "../../core/manuscript/format-preset";
import {
  createCharacterCompletionCommand,
  createFormatKeymap,
  createPasteClassifier,
  findCharacterNameCompletion,
  findEscTransitionsInPreset,
  resolveTargetElementId,
} from "./format-keymap";
import { imeCompositionField, setImeComposing } from "./ime-composition";
import {
  applyAutomaticNumbering,
  checkSceneHeadingNormalization,
  classifyPastedText,
  computeScreenplayFormatState,
  createPresetLineDecorations,
  createScreenplayFormatExtension,
  formatLineByElement,
} from "./screenplay-format-extension";

const prefixedPreset = assertValidFormatPreset({
  presetId: "test-prefixed-screenplay",
  displayName: "前缀测试预设",
  mode: "screenplay",
  lineElements: [
    {
      elementId: "shot",
      displayName: "镜头",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "always",
      fontStyle: {
        fontFamily: "monospace",
        fontSizePt: 12,
        bold: true,
        italic: false,
        underline: false,
        lineSpacing: 1.2,
        spaceBeforePt: 6,
        spaceAfterPt: 2,
      },
      recognitionRule: {
        prefix: ">",
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "test-prefixed-shot",
    },
    {
      elementId: "action",
      displayName: "动作",
      indentLeft: 80,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: {
        fontFamily: "monospace",
        fontSizePt: 12,
        bold: false,
        italic: false,
        underline: false,
        lineSpacing: 1.1,
        spaceBeforePt: 0,
        spaceAfterPt: 0,
      },
      recognitionRule: {
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "test-prefixed-action",
    },
  ],
  transitions: {
    Enter: [{ fromElementId: "shot", toElementId: "action" }],
    Tab: [{ fromElementId: "action", toElementId: "shot" }],
    "Shift+Enter": [{ fromElementId: "action", toElementId: "action" }],
  },
  numbering: {
    autoNumber: true,
    formatTemplate: "{sequence}.{scene}",
    targetElementId: "shot",
    startAt: 1,
  },
  duration: {},
  levelLabels: { act: "幕", sequence: "场", scene: "镜" },
  exportMapping: {
    fountainElementName: {},
    fdxParagraphType: {},
    csvColumns: [],
    cssClassPrefix: "test-prefixed-",
  },
});

const escPreset = {
  ...prefixedPreset,
  presetId: "test-esc-screenplay",
  escTransitions: [{ fromElementId: "action", toElementId: "shot" }],
} as FormatPreset;

describe("preset-driven screenplay formatting and numbering", () => {
  it("derives line styles and numbering from the preset without format branches", () => {
    const documentText = ">内景 茶馆 日\n沈砚推门而入";
    const formatState = computeScreenplayFormatState(documentText, { preset: prefixedPreset });
    expect(formatState.elementIds).toEqual(["shot", "action"]);
    expect(formatState.numberingReport.numberedScenes).toHaveLength(1);
    expect(formatState.numberingReport.numberedScenes[0].label).toBe("1.1");
    expect(formatState.numberingReport.renumberedLines[0]).toBe("1.1 >内景 茶馆 日");

    const decorations = createPresetLineDecorations(
      documentText,
      formatState.elementIds,
      prefixedPreset,
      formatState.numberingReport,
    );
    const classes: string[] = [];
    const styles: string[] = [];
    decorations.between(0, documentText.length, (from, to, value) => {
      const spec = value.spec as { class?: string; attributes?: { style?: string } };
      if (spec.class !== undefined) {
        classes.push(spec.class);
      }
      if (spec.attributes?.style !== undefined) {
        styles.push(spec.attributes.style);
      }
      expect(from).toBeLessThanOrEqual(to);
    });
    expect(classes).toEqual(["test-prefixed-shot", "test-prefixed-action"]);
    expect(styles[0]).toContain("font-weight: 700");
    expect(styles[1]).toContain("padding-left: 20ch");
  });

  it("applies automatic numbering and heading normalization via core functions", () => {
    const lines = [">内景 茶馆 日", ">外景 巷口 夜", ">内景 茶馆 日"];
    const numbered = applyAutomaticNumbering(lines, prefixedPreset);
    expect(numbered.changed).toBe(true);
    expect(numbered.lines).toEqual([
      "1.1 >内景 茶馆 日",
      "1.2 >外景 巷口 夜",
      "1.3 >内景 茶馆 日",
    ]);
    const report = checkSceneHeadingNormalization(numbered.lines, prefixedPreset);
    expect(report.duplicateLocationMessages.length).toBeGreaterThan(0);
  });

  it("installs format extension with IME composition field", () => {
    const extension = createScreenplayFormatExtension({ preset: prefixedPreset });
    expect(Array.isArray(extension)).toBe(true);
    const state = EditorState.create({
      doc: ">内景 茶馆 日",
      extensions: [extension, imeCompositionField],
    });
    expect(state.field(imeCompositionField, false)).toBe(false);
    const composing = state.update({ effects: setImeComposing.of(true) }).state;
    expect(composing.field(imeCompositionField, false)).toBe(true);
  });

  it("formats a line by uppercase rule and prefix from the element", () => {
    const shotElement = prefixedPreset.lineElements[0];
    expect(formatLineByElement("close up", shotElement)).toBe(">CLOSE UP");
    expect(formatLineByElement("  ", shotElement)).toBe("");
  });
});

describe("format keymap extensions", () => {
  it("resolves Esc transitions from preset extensions and blocks during IME composition", () => {
    expect(findEscTransitionsInPreset(escPreset)).toEqual([
      { fromElementId: "action", toElementId: "shot" },
    ]);
    expect(findEscTransitionsInPreset(prefixedPreset)).toEqual([]);
    expect(resolveTargetElementId(escPreset, "action", "Esc", findEscTransitionsInPreset(escPreset)))
      .toBe("shot");

    const keymapExtension = createFormatKeymap({ preset: escPreset });
    expect(keymapExtension).toBeDefined();
  });

  it("completes Chinese character names from mention candidates and respects IME", () => {
    expect(findCharacterNameCompletion("沈", ["沈砚", "沈砚青"])).toBe("沈砚");
    expect(findCharacterNameCompletion("沈砚", ["沈砚", "沈砚青"])).toBe("沈砚青");
    expect(findCharacterNameCompletion("无", ["沈砚"])).toBeUndefined();

    const dispatch = vi.fn();
    const baseState = EditorState.create({
      doc: "沈砚与@沈砚青",
      selection: { anchor: 5 },
      extensions: [imeCompositionField],
    });
    const fakeView = { state: baseState, dispatch };
    const completionCommand = createCharacterCompletionCommand(["沈砚", "沈砚青"]);
    expect(completionCommand(fakeView as never)).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0].changes).toEqual({
      from: 4,
      to: 5,
      insert: "沈砚",
    });

    dispatch.mockClear();
    const composingState = baseState.update({ effects: setImeComposing.of(true) }).state;
    expect(completionCommand({ state: composingState, dispatch } as never)).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("classifies pasted plain text by preset line elements", () => {
    const classified = classifyPastedText("沈砚推门\n>内景 茶馆 日", prefixedPreset);
    expect(classified.elementIds).toEqual(["action", "shot"]);
    expect(classified.formattedLines).toEqual(["沈砚推门", ">内景 茶馆 日"]);

    const pasteWithoutPrefix = classifyPastedText("close up", prefixedPreset);
    expect(pasteWithoutPrefix.formattedLines).toEqual(["close up"]);

    const dispatch = vi.fn();
    const pasteClassifier = createPasteClassifier({ preset: prefixedPreset, classifyOnPaste: true });
    expect(pasteClassifier.handlePlainTextPaste(
      { state: EditorState.create({ doc: "", extensions: [imeCompositionField] }), dispatch } as never,
      "close up",
    )).toBe(true);
    expect(dispatch.mock.calls[0][0].changes.insert).toBe("close up");
  });
});
