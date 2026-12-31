import { StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { getLineElementById, type FormatPreset, type LineElement } from "../../core/manuscript/format-preset";
import { classifyScreenplayLines } from "../../core/manuscript/line-classifier";
import {
  numberScreenplayScenes,
  type SceneHeadingIssue,
  type ScreenplayNumberingReport,
} from "../../core/manuscript/screenplay-numbering";
import { imeCompositionField, readImeCompositionState } from "./ime-composition";

export interface ScreenplayFormatOptions {
  preset: FormatPreset;
  sceneIds?: string[];
}

export interface ScreenplayFormatState {
  elementIds: readonly string[];
  numberingReport: ScreenplayNumberingReport;
  headingIssues: readonly SceneHeadingIssue[];
}

export interface ClassifiedPasteResult {
  lines: readonly string[];
  elementIds: readonly string[];
  formattedLines: readonly string[];
}

export interface AutoNumberResult {
  lines: readonly string[];
  report: ScreenplayNumberingReport;
  changed: boolean;
}

export interface SceneHeadingCheckResult {
  issues: readonly SceneHeadingIssue[];
  duplicateLocationMessages: readonly string[];
}

export function classifyPastedText(
  pastedText: string,
  preset: FormatPreset,
  precedingLines: readonly string[] = [],
): ClassifiedPasteResult {
  const lines = pastedText.replace(/\r\n?/g, "\n").split("\n");
  const allLines = [...precedingLines, ...lines];
  const allElementIds = classifyScreenplayLines(allLines, preset);
  const elementIds = allElementIds.slice(precedingLines.length);
  const formattedLines = lines.map((line, lineIndex) => {
    const elementId = elementIds[lineIndex];
    if (elementId === "blank" || elementId === undefined) {
      return line;
    }
    const element = getLineElementById(preset, elementId);
    if (element === undefined) {
      return line;
    }
    return formatLineByElement(line, element);
  });
  return { lines, elementIds, formattedLines };
}

export function applyAutomaticNumbering(
  lines: readonly string[],
  preset: FormatPreset,
  sceneIds?: string[],
): AutoNumberResult {
  if (!preset.numbering.autoNumber) {
    const report = numberScreenplayScenes([...lines], preset, sceneIds);
    return { lines, report, changed: false };
  }
  const report = numberScreenplayScenes([...lines], preset, sceneIds);
  return {
    lines: report.renumberedLines,
    report,
    changed: report.renumberedLines.some((line, index) => line !== lines[index]),
  };
}

export function checkSceneHeadingNormalization(
  lines: readonly string[],
  preset: FormatPreset,
  sceneIds?: string[],
): SceneHeadingCheckResult {
  const report = numberScreenplayScenes([...lines], preset, sceneIds);
  return {
    issues: report.headingIssues,
    duplicateLocationMessages: report.duplicateLocations.map((notice) => notice.message),
  };
}

export function formatLineByElement(lineText: string, element: LineElement): string {
  const trimmed = lineText.trim();
  if (trimmed.length === 0) {
    return "";
  }
  const prefix = element.recognitionRule.prefix ?? "";
  const body = prefix.length > 0 && trimmed.startsWith(prefix)
    ? trimmed.slice(prefix.length)
    : trimmed;
  const casedBody =
    element.uppercaseRule === "always"
      ? body.toUpperCase()
      : element.uppercaseRule === "never"
        ? body.toLowerCase()
        : body;
  return prefix + casedBody;
}

export function createPresetLineDecorations(
  documentText: string,
  elementIds: readonly string[],
  preset: FormatPreset,
  numberingReport: ScreenplayNumberingReport,
): DecorationSet {
  const lines = documentText.split("\n");
  const decorationRanges: { from: number; to: number; decoration: Decoration }[] = [];
  let offset = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineText = lines[lineIndex];
    const element = getLineElementById(preset, elementIds[lineIndex] ?? "");
    if (element !== undefined && lineText.trim().length > 0) {
      const indentCh = `${Math.round(element.indentLeft / 4)}ch`;
      const rightIndentCh = `${Math.round(element.indentRight / 4)}ch`;
      const styleParts = [
        `padding-left: ${indentCh}`,
        `padding-right: ${rightIndentCh}`,
        `font-weight: ${element.fontStyle.bold ? "700" : "400"}`,
        `font-style: ${element.fontStyle.italic ? "italic" : "normal"}`,
        `text-decoration: ${element.fontStyle.underline ? "underline" : "none"}`,
        `line-height: ${element.fontStyle.lineSpacing}`,
        `margin-top: ${element.fontStyle.spaceBeforePt}pt`,
        `margin-bottom: ${element.fontStyle.spaceAfterPt}pt`,
      ];
      decorationRanges.push({
        from: offset,
        to: offset,
        decoration: Decoration.line({
          class: element.cssClass,
          attributes: { style: styleParts.join("; ") },
        }),
      });
    }
    const scene = numberingReport.numberedScenes.find(
      (item) => item.headingLine === lineText.trim(),
    );
    if (scene !== undefined) {
      decorationRanges.push({
        from: offset,
        to: offset + lineText.length,
        decoration: Decoration.mark({ class: "xiopus-screenplay-scene-number" }),
      });
    }
    offset += lineText.length + 1;
  }

  return Decoration.set(
    decorationRanges.map((item) => item.decoration.range(item.from, item.to)),
    true,
  );
}

export function computeScreenplayFormatState(
  documentText: string,
  options: ScreenplayFormatOptions,
): ScreenplayFormatState {
  const lines = documentText.split("\n");
  const elementIds = classifyScreenplayLines(lines, options.preset);
  const numberingReport = numberScreenplayScenes(lines, options.preset, options.sceneIds);
  return {
    elementIds,
    numberingReport,
    headingIssues: numberingReport.headingIssues,
  };
}

export function createScreenplayFormatExtension(options: ScreenplayFormatOptions): Extension {
  const formatStateField = StateField.define<ScreenplayFormatState>({
    create: (editorState) =>
      computeScreenplayFormatState(editorState.doc.toString(), options),
    update(previousState, editorUpdate) {
      if (!editorUpdate.docChanged) {
        return previousState;
      }
      return computeScreenplayFormatState(editorUpdate.state.doc.toString(), options);
    },
  });

  const formatDecorations = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(editorView: EditorView) {
        this.decorations = this.buildDecorations(editorView);
      }

      update(editorUpdate: ViewUpdate): void {
        // composition 期间沿用上一帧排版装饰，避免候选词边界重排打断 IME。
        if (readImeCompositionState(editorUpdate.state)) {
          return;
        }
        if (editorUpdate.docChanged || editorUpdate.viewportChanged) {
          this.decorations = this.buildDecorations(editorUpdate.view);
        }
      }

      buildDecorations(editorView: EditorView): DecorationSet {
        if (readImeCompositionState(editorView.state)) {
          return Decoration.none;
        }
        const formatState = editorView.state.field(formatStateField, false);
        if (formatState === undefined) {
          return Decoration.none;
        }
        return createPresetLineDecorations(
          editorView.state.doc.toString(),
          formatState.elementIds,
          options.preset,
          formatState.numberingReport,
        );
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

  return [
    imeCompositionField,
    formatStateField,
    formatDecorations,
    EditorView.baseTheme({
      ".xiopus-screenplay-scene-number": {
        fontWeight: "600",
      },
    }),
  ];
}

