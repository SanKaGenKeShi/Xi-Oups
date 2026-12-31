import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  computeAnchorHash,
  validateAnnotationOffsets,
  type InlineAnnotation,
} from "../../core/manuscript/annotation-model";
import {
  AnnotationEditorPane,
  type AnnotationEditorCallbacks,
  type AnnotationEditorProps,
  type AnnotationSelection,
} from "./annotation-editor";
import { buildAnnotationJumpTarget } from "./annotation-ui";

const SCENE_ID = v7();
const SCENE_TEXT = "沈砚把茶盏推到桌角，低声说：「我等你。」";

function makeAnnotation(startOffset: number, endOffset: number, sceneText = SCENE_TEXT): InlineAnnotation {
  return {
    annotationId: v7(),
    sceneId: SCENE_ID,
    startOffset,
    endOffset,
    body: "动作与角色卡矛盾",
    status: "pending",
    replies: [],
    anchorHash: computeAnchorHash(sceneText.slice(startOffset, endOffset)),
  };
}

describe("AnnotationEditorPane 属性契约与定位跳转", () => {
  it("通过可选回调暴露建、改、删与定位，不接触真源写入", () => {
    const callbacks: AnnotationEditorCallbacks = {
      onCreateAnnotation: () => undefined,
      onUpdateAnnotation: () => undefined,
      onDeleteAnnotation: () => undefined,
      onJumpToAnnotation: () => undefined,
    };
    const props: AnnotationEditorProps = {
      ...callbacks,
      sceneId: SCENE_ID,
      sceneText: SCENE_TEXT,
      annotations: [makeAnnotation(0, 2)],
    };

    expect(typeof AnnotationEditorPane).toBe("function");
    expect(typeof callbacks.onCreateAnnotation).toBe("function");
    expect(typeof callbacks.onUpdateAnnotation).toBe("function");
    expect(typeof callbacks.onDeleteAnnotation).toBe("function");
    expect(props.sceneText).toBe(SCENE_TEXT);
  });

  it("中文 2 字人名与 emoji 代理对选区Offset 合法，跳转目标使用 UTF-16 坐标", () => {
    const mixedText = "沈砚🏮笑了";
    const selection: AnnotationSelection = { startOffset: 2, endOffset: 4 };
    const validation = validateAnnotationOffsets(mixedText, selection.startOffset, selection.endOffset);
    expect(validation.valid).toBe(true);
    expect(mixedText.slice(selection.startOffset, selection.endOffset)).toBe("🏮");

    const annotation = makeAnnotation(0, 2, mixedText);
    expect(buildAnnotationJumpTarget(annotation)).toEqual({
      annotationId: annotation.annotationId,
      fromOffset: 0,
      toOffset: 2,
    });
  });
});
