import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, showTooltip, type Command, type KeyBinding, type Tooltip } from "@codemirror/view";
import {
  getLineElementById,
  type FormatPreset,
  type LineElement,
  type TransitionKey,
} from "../../core/manuscript/format-preset";
import { classifyScreenplayLines } from "../../core/manuscript/line-classifier";
import { imeCompositionField, readImeCompositionState } from "./ime-composition";
import { classifyPastedText } from "./screenplay-format-extension";

const TRANSITION_KEYS: readonly { keyName: string; transitionKey: TransitionKey }[] = [
  { keyName: "Enter", transitionKey: "Enter" },
  { keyName: "Tab", transitionKey: "Tab" },
  { keyName: "Shift-Enter", transitionKey: "Shift+Enter" },
];

export type ExtendedTransitionKey = TransitionKey | "Esc";

export interface EscTransitionTarget {
  fromElementId: string;
  toElementId: string;
}

export interface AutoBracketPair {
  open: string;
  close: string;
}

export const DEFAULT_AUTO_BRACKET_PAIRS: readonly AutoBracketPair[] = [
  { open: "(", close: ")" },
  { open: "（", close: "）" },
  { open: "[", close: "]" },
  { open: "【", close: "】" },
];

export interface FormatKeymapOptions {
  preset: FormatPreset;
  bracketPairs?: readonly AutoBracketPair[];
  /** 预设扩展字段 escTransitions；未提供时 Esc 不触发流转。 */
  escTransitions?: readonly EscTransitionTarget[];
  /** Esc 或角色名补全用的候选角色名（可来自 mentionEntries）。 */
  characterNames?: readonly string[];
  /** 角色名补全触发字符，默认 "@"。 */
  completionPrefix?: string;
  /** 粘贴时是否按预设自动识别并规范化行元素，默认关闭以保留纯文本原样。 */
  classifyOnPaste?: boolean;
}

export function findCurrentLineElementId(editorState: EditorState, preset: FormatPreset): string {
  const selectionHead = editorState.selection.main.head;
  const currentLine = editorState.doc.lineAt(selectionHead);
  const lineIds = classifyScreenplayLines(editorState.doc.toString().split("\n"), preset);
  return lineIds[currentLine.number - 1] ?? preset.lineElements[0].elementId;
}

export function resolveTargetElementId(
  preset: FormatPreset,
  fromElementId: string,
  transitionKey: ExtendedTransitionKey,
  escTransitions: readonly EscTransitionTarget[] = [],
): string {
  const targets = transitionKey === "Esc"
    ? escTransitions
    : preset.transitions[transitionKey];
  return targets.find((entry) => entry.fromElementId === fromElementId)?.toElementId ?? fromElementId;
}

export function findEscTransitionsInPreset(preset: FormatPreset): readonly EscTransitionTarget[] {
  const extended = preset as FormatPreset & { readonly escTransitions?: unknown };
  if (!Array.isArray(extended.escTransitions)) {
    return [];
  }
  return extended.escTransitions.filter(
    (entry): entry is EscTransitionTarget =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as EscTransitionTarget).fromElementId === "string" &&
      typeof (entry as EscTransitionTarget).toElementId === "string",
  );
}

export function findCharacterNameCompletion(
  token: string,
  characterNames: readonly string[],
): string | undefined {
  if (token.length === 0) {
    return undefined;
  }
  const matches = characterNames.filter(
    (name) => name.startsWith(token) && name !== token,
  );
  if (matches.length === 0) {
    return undefined;
  }
  return matches.sort((left, right) => left.length - right.length)[0];
}

export function createCharacterCompletionCommand(
  characterNames: readonly string[],
  completionPrefix = "@",
): Command {
  return (editorView) => {
    if (readImeCompositionState(editorView.state) || characterNames.length === 0) {
      return false;
    }
    const selection = editorView.state.selection.main;
    const lineStart = editorView.state.doc.lineAt(selection.from).from;
    const textBeforeCursor = editorView.state.sliceDoc(lineStart, selection.from);
    const prefixIndex = textBeforeCursor.lastIndexOf(completionPrefix);
    if (prefixIndex < 0) {
      return false;
    }
    const token = textBeforeCursor.slice(prefixIndex + completionPrefix.length);
    const completedName = findCharacterNameCompletion(token, characterNames);
    if (completedName === undefined) {
      return false;
    }
    const tokenStart = lineStart + prefixIndex + completionPrefix.length;
    editorView.dispatch({
      changes: { from: tokenStart, to: selection.head, insert: completedName },
      selection: { anchor: tokenStart + completedName.length },
    });
    return true;
  };
}

function linePrefixForElement(element: LineElement): string {
  return element.recognitionRule.prefix ?? "";
}

function applyUppercaseRule(lineText: string, uppercaseRule: LineElement["uppercaseRule"]): string {
  if (uppercaseRule === "always") {
    return lineText.toUpperCase();
  }
  if (uppercaseRule === "never") {
    return lineText.toLowerCase();
  }
  return lineText;
}

function insertTransitionLine(
  editorView: EditorView,
  preset: FormatPreset,
  transitionKey: ExtendedTransitionKey,
  escTransitions: readonly EscTransitionTarget[] = [],
): boolean {
  // 输入法组字期不执行按键流转，避免候选词被换行或前缀替换。
  if (readImeCompositionState(editorView.state)) {
    return false;
  }
  const selection = editorView.state.selection.main;
  const currentLine = editorView.state.doc.lineAt(selection.from);
  const lineIds = classifyScreenplayLines(editorView.state.doc.toString().split("\n"), preset);
  const currentElementId = lineIds[currentLine.number - 1] ?? preset.lineElements[0].elementId;
  const targetElementId = resolveTargetElementId(
    preset,
    currentElementId,
    transitionKey,
    escTransitions,
  );
  const targetElement = getLineElementById(preset, targetElementId);
  if (targetElement === undefined) {
    return false;
  }

  const targetPrefix = linePrefixForElement(targetElement);
  if (transitionKey === "Esc") {
    const lineText = editorView.state.sliceDoc(currentLine.from, currentLine.to);
    const stripped = targetPrefix.length > 0 && lineText.startsWith(targetPrefix)
      ? lineText.slice(targetPrefix.length)
      : lineText;
    editorView.dispatch({
      changes: { from: currentLine.from, to: currentLine.to, insert: targetPrefix + stripped },
      selection: { anchor: Math.min(selection.head, currentLine.from + targetPrefix.length + stripped.length) },
    });
    return true;
  }

  const lineBreak = "\n" + (transitionKey === "Shift+Enter" ? "" : targetPrefix);
  const selectedText = editorView.state.sliceDoc(selection.from, selection.head);
  const formattedSelection = applyUppercaseRule(selectedText, targetElement.uppercaseRule);
  const insert = lineBreak + formattedSelection;
  const cursorAnchor = selection.from + lineBreak.length + formattedSelection.length;

  editorView.dispatch({
    changes: { from: selection.from, to: selection.head, insert },
    selection: { anchor: cursorAnchor },
    scrollIntoView: true,
  });
  return true;
}

export function createTransitionCommand(
  preset: FormatPreset,
  transitionKey: ExtendedTransitionKey,
  escTransitions: readonly EscTransitionTarget[] = [],
): Command {
  return (editorView) => insertTransitionLine(editorView, preset, transitionKey, escTransitions);
}

function applyPastedText(
  editorView: EditorView,
  pastedText: string,
  options: FormatKeymapOptions,
): boolean {
  const selection = editorView.state.selection.main;
  const precedingLines = editorView.state.doc.toString().slice(0, selection.from).split("\n");
  const classified = classifyPastedText(
    pastedText,
    options.preset,
    precedingLines.slice(0, -1),
  );
  const insert = classified.formattedLines.join("\n");
  editorView.dispatch({
    changes: { from: selection.from, to: selection.head, insert },
    selection: { anchor: selection.from + insert.length },
  });
  return true;
}

export function createPasteClassifier(options: FormatKeymapOptions) {
  return {
    /** 供测试与非 DOM 宿主直接调用；纯文本按预设行元素分类后写入。 */
    handlePlainTextPaste: (editorView: EditorView, pastedText: string): boolean =>
      applyPastedText(editorView, pastedText, options),
    domHandlers: EditorView.domEventHandlers({
      paste: (clipboardEvent, editorView) => {
        if (
          options.classifyOnPaste !== true ||
          readImeCompositionState(editorView.state) ||
          clipboardEvent.clipboardData === null
        ) {
          return false;
        }
        const pastedText = clipboardEvent.clipboardData.getData("text/plain");
        if (pastedText.length === 0) {
          return false;
        }
        clipboardEvent.preventDefault();
        return applyPastedText(editorView, pastedText, options);
      },
    }),
  };
}

export function createAutoBracketBindings(
  bracketPairs: readonly AutoBracketPair[],
): KeyBinding[] {
  const bindings: KeyBinding[] = [];
  for (const pair of bracketPairs) {
    bindings.push({
      key: pair.open,
      run: (editorView) => {
        const selection = editorView.state.selection.main;
        const inserted = pair.open + pair.close;
        editorView.dispatch({
          changes: { from: selection.from, to: selection.head, insert: inserted },
          selection: { anchor: selection.from + pair.open.length },
        });
        return true;
      },
    });
    bindings.push({
      key: pair.close,
      run: (editorView) => {
        const selection = editorView.state.selection.main;
        if (selection.from !== selection.head || selection.head === 0) {
          return false;
        }
        const nextText = editorView.state.sliceDoc(selection.head, selection.head + pair.close.length);
        const previousText = editorView.state.sliceDoc(
          Math.max(0, selection.head - pair.open.length),
          selection.head,
        );
        if (nextText !== pair.close || previousText !== pair.open) {
          return false;
        }
        editorView.dispatch({ selection: { anchor: selection.head + pair.close.length } });
        return true;
      },
    });
  }
  return bindings;
}

function createCharacterCompletionHover(
  characterNames: readonly string[],
  completionPrefix: string,
): Extension {
  return showTooltip.compute([], (editorState) => {
    if (editorState.field(imeCompositionField, false) === true) {
      return null;
    }
    const selection = editorState.selection.main;
    if (selection.from !== selection.head) {
      return null;
    }
    const lineStart = editorState.doc.lineAt(selection.head).from;
    const beforeCursor = editorState.sliceDoc(lineStart, selection.head);
    const prefixIndex = beforeCursor.lastIndexOf(completionPrefix);
    if (prefixIndex < 0) {
      return null;
    }
    const token = beforeCursor.slice(prefixIndex + completionPrefix.length);
    const candidates = characterNames
      .filter((candidate) => candidate.startsWith(token) && candidate !== token)
      .sort((left, right) => left.length - right.length)
      .slice(0, 5);
    if (candidates.length === 0) {
      return null;
    }
    const tooltip: Tooltip = {
      pos: lineStart + prefixIndex,
      end: selection.head,
      create: () => {
        const tooltipDom = document.createElement("div");
        tooltipDom.className = "xiopus-character-completion";
        tooltipDom.textContent = candidates.join("、");
        return { dom: tooltipDom };
      },
    };
    return tooltip;
  });
}

export function createFormatKeymap(options: FormatKeymapOptions): Extension {
  const escTransitions = options.escTransitions ?? findEscTransitionsInPreset(options.preset);
  const transitionBindings: KeyBinding[] = TRANSITION_KEYS.map(({ keyName, transitionKey }) => ({
    key: keyName,
    run: createTransitionCommand(options.preset, transitionKey),
  }));
  if (escTransitions.length > 0) {
    transitionBindings.push({
      key: "Escape",
      run: createTransitionCommand(options.preset, "Esc", escTransitions),
    });
  }
  const characterNames = options.characterNames ?? [];
  const completionPrefix = options.completionPrefix ?? "@";
  const completionBindings: KeyBinding[] = characterNames.length > 0
    ? [{ key: "Tab", run: createCharacterCompletionCommand(characterNames, completionPrefix) }]
    : [];
  const completionTooltip = characterNames.length === 0
    ? []
    : [createCharacterCompletionHover(characterNames, completionPrefix)];
  const bracketBindings = createAutoBracketBindings(options.bracketPairs ?? DEFAULT_AUTO_BRACKET_PAIRS);
  const pasteHandlers = options.classifyOnPaste === true
    ? [createPasteClassifier(options).domHandlers]
    : [];
  return Prec.highest([
    keymap.of([
      ...completionBindings,
      ...transitionBindings,
      ...bracketBindings,
    ]),
    completionTooltip,
    ...pasteHandlers,
  ]);
}

export function createPairedBackspaceKeymap(): Extension {
  return keymap.of([
    {
      key: "Backspace",
      run: (editorView) => {
        const selection = editorView.state.selection.main;
        if (selection.from !== selection.head || selection.head === 0) {
          return false;
        }
        for (const pair of DEFAULT_AUTO_BRACKET_PAIRS) {
          const previousText = editorView.state.sliceDoc(
            Math.max(0, selection.head - pair.open.length),
            selection.head,
          );
          const nextText = editorView.state.sliceDoc(
            selection.head,
            selection.head + pair.close.length,
          );
          if (previousText === pair.open && nextText === pair.close) {
            editorView.dispatch({
              changes: {
                from: selection.head - pair.open.length,
                to: selection.head + pair.close.length,
                insert: "",
              },
              selection: { anchor: selection.head - pair.open.length },
            });
            return true;
          }
        }
        return false;
      },
    },
  ]);
}
