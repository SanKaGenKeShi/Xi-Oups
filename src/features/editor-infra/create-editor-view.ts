import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { imeCompositionField, imeCompositionHandlers } from "./ime-composition";
import {
  AutosaveController,
  DEFAULT_AUTOSAVE_DEBOUNCE_MS,
  type EditorAppearanceSettings,
  type SaveTextCallback,
} from "./autosave-controller";
import { createFormatKeymap, createPairedBackspaceKeymap } from "./format-keymap";
import { createMentionExtension, type MentionEntry } from "./mention-decoration";
import type { FormatPreset } from "../../core/manuscript/format-preset";

export const EDITOR_FIXED_HEIGHT_CSS = `
.xiopus-cm-editor.cm-editor,
.xiopus-cm-editor .cm-scroller {
  height: 100%;
  max-height: 100%;
}
.xiopus-cm-editor.cm-editor {
  overflow: hidden;
}
.xiopus-cm-editor .cm-scroller {
  overflow: auto;
}
.xiopus-mention {
  border-bottom: 1px solid rgba(96, 165, 250, 0.7);
}
`;

export interface CreateEditorViewOptions {
  parent: Element | DocumentFragment;
  editorViewFactory?: (config: {
    readonly parent: Element | DocumentFragment;
    readonly state: EditorState;
  }) => EditorView;
  sceneText: string;
  autosaveText: SaveTextCallback;
  autosaveDebounceMs?: number;
  formatPreset: FormatPreset;
  mentionEntries?: readonly MentionEntry[];
  formatting?: boolean;
  appearance?: EditorAppearanceSettings;
  extraExtensions?: readonly Extension[];
}

export interface PendingSceneText {
  readonly sceneText: string;
  readonly flush: () => Promise<void>;
}

export interface SceneEditorHandle {
  readonly editorView: EditorView;
  readonly autosaveController: AutosaveController;
  getPlainText(): string;
  getAppearance(): EditorAppearanceSettings | undefined;
  applyAppearance(appearance: EditorAppearanceSettings): void;
  applyExternalText(sceneText: string): void;
  flushAutosave(): Promise<void>;
  destroy(): PendingSceneText | null;
}

export function createAppearanceExtensions(appearance: EditorAppearanceSettings): Extension {
  const fontSize = `${appearance.fontSize}px`;
  const lineHeight = String(appearance.lineHeight);
  const paperColor = appearance.paperColor;
  const pageWidth = `${appearance.pageWidth}px`;

  return [
    EditorView.theme({
      "&": {
        height: "100%",
        maxHeight: "100%",
        backgroundColor: paperColor,
        color: "var(--xi-text-primary, #1c2028)",
        fontSize,
      },
      ".cm-scroller": {
        height: "100%",
        maxHeight: "100%",
        lineHeight,
        overflow: "auto",
      },
      ".cm-content": {
        maxWidth: pageWidth,
        margin: "0 auto",
        padding: "16px 24px",
        caretColor: "var(--xi-accent, #3b82f6)",
        fontFamily: "var(--xi-font-editor, inherit)",
      },
    }),
  ];
}

/**
 * 每场景一个 EditorView；外观经 Compartment 热切换，避免重建视图打断中文 IME。
 */
export function createEditorView(options: CreateEditorViewOptions): SceneEditorHandle {
  const autosaveController = new AutosaveController(options.sceneText, {
    debounceMs: options.autosaveDebounceMs ?? DEFAULT_AUTOSAVE_DEBOUNCE_MS,
    saveText: options.autosaveText,
  });
  const appearanceCompartment = new Compartment();
  let currentAppearance = options.appearance;

  const extensions: Extension[] = [
    imeCompositionField,
    imeCompositionHandlers(),
    EditorView.updateListener.of((editorUpdate) => {
      if (editorUpdate.docChanged) {
        autosaveController.notifyTextChanged(editorUpdate.state.doc.toString());
      }
    }),
    ...(options.formatting === false ? [] : [
      createFormatKeymap({ preset: options.formatPreset }),
      createPairedBackspaceKeymap(),
    ]),
    ...(options.mentionEntries === undefined
      ? []
      : [createMentionExtension({ entries: options.mentionEntries })]),
    appearanceCompartment.of(
      currentAppearance === undefined ? [] : createAppearanceExtensions(currentAppearance),
    ),
    ...(options.extraExtensions ?? []),
  ];

  const editorView = (options.editorViewFactory ?? ((config) => new EditorView(config)))({
    parent: options.parent,
    state: EditorState.create({
      doc: options.sceneText,
      extensions,
    }),
  });

  // 固定 .cm-editor 高度，让 CM6 按视口绘制而不退化成整篇渲染。
  editorView.dom.classList.add("xiopus-cm-editor");

  return {
    editorView,
    autosaveController,
    getPlainText: () => editorView.state.doc.toString(),
    getAppearance: () => currentAppearance,
    applyAppearance: (appearance) => {
      currentAppearance = appearance;
      // 重配置只置换样式 Compartment，不重写 doc、不重建 EditorView、不触发自动保存。
      editorView.dispatch({
        effects: appearanceCompartment.reconfigure(createAppearanceExtensions(appearance)),
      });
    },
    applyExternalText: (sceneText) => {
      // 外部裁决写回必须重置自动保存基线，否则后续 debounce 会把同一文本重复提交。
      const previousText = editorView.state.doc.toString();
      const pendingText = autosaveController.extractPendingText();
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: sceneText },
      });
      autosaveController.resetBaseline(pendingText ?? previousText, sceneText);
    },
    flushAutosave: () => autosaveController.flush(),
    destroy: () => {
      const plainText = editorView.state.doc.toString();
      const pendingText = autosaveController.extractPendingText();
      const flush = () => autosaveController.flush(pendingText);
      // 销毁时不再自发写回：调用方须带上场景 ID 显式落盘，避免切场景后写错场景。
      autosaveController.cancel();
      editorView.destroy();
      return pendingText === null ? null : { sceneText: plainText, flush };
    },
  };
}
