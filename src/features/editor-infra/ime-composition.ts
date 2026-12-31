import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export const setImeComposing = StateEffect.define<boolean>();

export const imeCompositionField = StateField.define<boolean>({
  create: () => false,
  update(previousState, editorUpdate) {
    let isComposing = previousState;
    for (const effect of editorUpdate.effects) {
      if (effect.is(setImeComposing)) {
        isComposing = effect.value;
      }
    }
    return isComposing;
  },
});

export function readImeCompositionState(editorState: EditorState): boolean {
  return editorState.field(imeCompositionField, false) ?? false;
}

export function isImeComposing(editorView: EditorView): boolean {
  return readImeCompositionState(editorView.state);
}

function handleCompositionStart(_compositionEvent: CompositionEvent, editorView: EditorView): boolean {
  setImeCompositionState(editorView, true);
  return false;
}

function handleCompositionEnd(_compositionEvent: CompositionEvent, editorView: EditorView): boolean {
  setImeCompositionState(editorView, false);
  return false;
}

export function setImeCompositionState(editorView: EditorView, isComposing: boolean): void {
  if (isImeComposing(editorView) === isComposing) {
    return;
  }
  editorView.dispatch({ effects: setImeComposing.of(isComposing) });
}

export function imeCompositionHandlers() {
  return EditorView.domEventHandlers({
    compositionstart: handleCompositionStart,
    compositionend: handleCompositionEnd,
  });
}
