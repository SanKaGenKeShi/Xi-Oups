import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  InlineAnnotationSchema,
  compareAnnotationRanges,
  computeAnchorHash,
  detectAnnotationConflicts,
  hasAnnotationConflict,
  isSurrogateBoundary,
  validateAnnotationOffsets,
  type InlineAnnotation,
} from "./annotation-model";

const SCENE_ID = "019a2b3c-4d5e-7f80-9abc-def012345678";
const VALID_TEXT = "沈砚把茶盏推到桌角，低声说：「我等你。」";

function makeAnnotation(
  startOffset: number,
  endOffset: number,
  anchorHash: string,
  annotationId = v7(),
): InlineAnnotation {
  return InlineAnnotationSchema.parse({
    annotationId,
    sceneId: SCENE_ID,
    startOffset,
    endOffset,
    body: "此处动作与角色卡冲突",
    anchorHash,
  });
}

describe("行内批注 schema 与中文偏移", () => {
  it("校验必填字段、状态默认值与回复串", () => {
    const annotation = InlineAnnotationSchema.parse({
      annotationId: v7(),
      sceneId: SCENE_ID,
      startOffset: 0,
      endOffset: 2,
      body: "确认两字人名",
      anchorHash: computeAnchorHash("沈砚"),
      replies: [
        {
          replyId: v7(),
          author: "作者",
          body: "已核对角色卡规范名",
          createdAt: "2027-01-01T00:00:00.000Z",
        },
      ],
    });
    expect(annotation.status).toBe("pending");
    expect(annotation.replies).toHaveLength(1);
    expect(() => InlineAnnotationSchema.parse({ ...annotation, endOffset: 0 })).toThrow();
  });

  it("2 字中文人名「沈砚」的 UTF-16 偏移与锚点哈希一致", () => {
    const startOffset = VALID_TEXT.indexOf("沈砚");
    const endOffset = startOffset + "沈砚".length;
    expect(startOffset).toBe(0);
    expect(endOffset).toBe(2);
    expect(validateAnnotationOffsets(VALID_TEXT, startOffset, endOffset, computeAnchorHash("沈砚"))).toEqual({
      valid: true,
    });
    expect(makeAnnotation(startOffset, endOffset, computeAnchorHash("沈砚")).body).toBe("此处动作与角色卡冲突");
  });

  it("正文插入中文后旧批注哈希失配可被检出", () => {
    const staleHash = computeAnchorHash("沈砚");
    const shiftedText = `夜色渐深。${VALID_TEXT}`;
    const validation = validateAnnotationOffsets(shiftedText, 0, 2, staleHash);
    expect(validation.valid).toBe(false);
    if (!validation.valid) {
      expect(validation.issues.map((issue) => issue.kind)).toContain("hash-mismatch");
    }
  });

  it("emoji 与汉字混排时偏移按 UTF-16 码元计算并拒绝切开代理对", () => {
    const text = "沈砚🏮笑了";
    const emojiStart = 2;
    const emojiEnd = 4;
    expect(text.slice(emojiStart, emojiEnd)).toBe("🏮");
    expect(isSurrogateBoundary(text, 3)).toBe(false);
    expect(isSurrogateBoundary(text, emojiStart)).toBe(true);
    expect(isSurrogateBoundary(text, emojiEnd)).toBe(true);

    expect(validateAnnotationOffsets(text, emojiStart, emojiEnd, computeAnchorHash("🏮"))).toEqual({
      valid: true,
    });
    const splitValidation = validateAnnotationOffsets(text, 2, 3);
    expect(splitValidation.valid).toBe(false);
    if (!splitValidation.valid) {
      expect(splitValidation.issues.map((issue) => issue.kind)).toContain("surrogate-split");
    }
    expect(validateAnnotationOffsets(text, 1, 3, computeAnchorHash("砚🏮")).valid).toBe(false);
    expect(validateAnnotationOffsets(text, 0, text.length + 1).valid).toBe(false);
    expect(validateAnnotationOffsets(text, -1, 2).valid).toBe(false);
  });
});

describe("批注重叠与冲突检测", () => {
  it("区分相离、首尾相接与重叠", () => {
    expect(compareAnnotationRanges({ startOffset: 0, endOffset: 2 }, { startOffset: 3, endOffset: 5 })).toBe("disjoint");
    expect(compareAnnotationRanges({ startOffset: 0, endOffset: 2 }, { startOffset: 2, endOffset: 4 })).toBe("adjacent");
    expect(compareAnnotationRanges({ startOffset: 0, endOffset: 3 }, { startOffset: 2, endOffset: 5 })).toBe("overlap");
  });

  it("报告所有相交批注对，首尾相接不报冲突", () => {
    const first = makeAnnotation(0, 2, computeAnchorHash("沈砚"), v7());
    const adjacent = makeAnnotation(2, 4, computeAnchorHash("把茶"), v7());
    const overlapping = makeAnnotation(1, 3, computeAnchorHash("砚把"), v7());
    const conflicts = detectAnnotationConflicts([first, adjacent, overlapping]);
    expect(conflicts).toHaveLength(2);
    const conflictPairs = conflicts.map((conflict) => [conflict.first.annotationId, conflict.second.annotationId]);
    expect(conflictPairs).toContainEqual([first.annotationId, overlapping.annotationId]);
    expect(conflictPairs).toContainEqual([overlapping.annotationId, adjacent.annotationId]);
    expect(conflictPairs).not.toContainEqual([first.annotationId, adjacent.annotationId]);
    expect(hasAnnotationConflict(overlapping, [first, adjacent])).toBe(true);
    expect(hasAnnotationConflict(adjacent, [first])).toBe(false);
  });
});
