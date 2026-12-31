import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  computeAnchorHash,
  validateAnnotationOffsets,
  type InlineAnnotation,
} from "../../core/manuscript/annotation-model";
import {
  ANNOTATION_STATUS_LABELS,
  appendAnnotationReply,
  buildAnnotationFromSelection,
  buildAnnotationJumpTarget,
  changeAnnotationStatus,
  listAnnotationsByStatus,
  summarizeAnnotations,
} from "./annotation-ui";

const SCENE_ID = v7();
const TEXT = "沈砚把茶盏推到桌角，低声说：「我等你。」";

function makeAnnotation(startOffset: number, endOffset: number, sceneText = TEXT): InlineAnnotation {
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

describe("选中文本建批注与 UTF-16 偏移校验", () => {
  it("2 字中文人名「沈砚」可建批注并生成锚点哈希", () => {
    const startOffset = TEXT.indexOf("沈砚");
    const endOffset = startOffset + "沈砚".length;
    const result = buildAnnotationFromSelection({
      sceneId: SCENE_ID,
      sceneText: TEXT,
      startOffset,
      endOffset,
      existingAnnotations: [],
      draft: { body: "确认规范名", author: "作者", createdAt: "2027-01-01T00:00:00.000Z" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.annotation.startOffset).toBe(0);
      expect(result.annotation.endOffset).toBe(2);
      expect(result.annotation.anchorHash).toBe(computeAnchorHash("沈砚"));
      expect(result.annotation.status).toBe("pending");
      expect(buildAnnotationJumpTarget(result.annotation)).toEqual({
        annotationId: result.annotation.annotationId,
        fromOffset: 0,
        toOffset: 2,
      });
    }
  });

  it("emoji 代理对边界合法，切开代理对时拒绝创建", () => {
    const text = "沈砚🏮笑了";
    const validResult = buildAnnotationFromSelection({
      sceneId: SCENE_ID,
      sceneText: text,
      startOffset: 2,
      endOffset: 4,
      existingAnnotations: [],
      draft: { body: "灯笼道具", author: "作者", createdAt: "2027-01-01T00:00:00.000Z" },
    });
    expect(validResult.ok).toBe(true);
    if (validResult.ok) {
      expect(validResult.annotation.anchorHash).toBe(computeAnchorHash("🏮"));
    }

    const splitResult = buildAnnotationFromSelection({
      sceneId: SCENE_ID,
      sceneText: text,
      startOffset: 2,
      endOffset: 3,
      existingAnnotations: [],
      draft: { body: "切开代理对", author: "作者", createdAt: "2027-01-01T00:00:00.000Z" },
    });
    expect(splitResult.ok).toBe(false);
    if (!splitResult.ok) {
      expect(splitResult.validation.valid).toBe(false);
      expect(splitResult.message).toContain("代理对");
    }
  });

  it("拒绝空正文、越界偏移与重叠选区", () => {
    const existing = makeAnnotation(0, 2);
    const emptyBody = buildAnnotationFromSelection({
      sceneId: SCENE_ID,
      sceneText: TEXT,
      startOffset: 3,
      endOffset: 5,
      existingAnnotations: [],
      draft: { body: "   ", author: "作者", createdAt: "2027-01-01T00:00:00.000Z" },
    });
    expect(emptyBody.ok).toBe(false);

    const overlap = buildAnnotationFromSelection({
      sceneId: SCENE_ID,
      sceneText: TEXT,
      startOffset: 1,
      endOffset: 3,
      existingAnnotations: [existing],
      draft: { body: "重叠批注", author: "作者", createdAt: "2027-01-01T00:00:00.000Z" },
    });
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) {
      expect(overlap.message).toContain("重叠");
    }

    const adjacent = buildAnnotationFromSelection({
      sceneId: SCENE_ID,
      sceneText: TEXT,
      startOffset: 2,
      endOffset: 4,
      existingAnnotations: [existing],
      draft: { body: "首尾相接不算重叠", author: "作者", createdAt: "2027-01-01T00:00:00.000Z" },
    });
    expect(adjacent.ok).toBe(true);
  });
});

describe("批注状态、回复串与侧栏汇总", () => {
  it("切换待处理/已解决/有意保留并追加回复", () => {
    const annotation = makeAnnotation(0, 2);
    expect(ANNOTATION_STATUS_LABELS.pending).toBe("待处理");
    expect(ANNOTATION_STATUS_LABELS.resolved).toBe("已解决");
    expect(ANNOTATION_STATUS_LABELS.intentional).toBe("有意保留");

    const resolved = changeAnnotationStatus(annotation, "resolved");
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.annotation.status).toBe("resolved");
      const replied = appendAnnotationReply(resolved.annotation, {
        body: "已核对角色卡",
        author: "编辑",
        createdAt: "2027-01-01T01:00:00.000Z",
      });
      expect(replied.ok).toBe(true);
      if (replied.ok) {
        expect(replied.annotation.replies).toHaveLength(1);
        expect(replied.annotation.replies[0].author).toBe("编辑");
      }
    }
    expect(changeAnnotationStatus(annotation, "pending").ok).toBe(false);
    expect(appendAnnotationReply(annotation, { body: " ", author: "", createdAt: "2027-01-01T01:00:00.000Z" }).ok).toBe(false);
  });

  it("汇总锚点失配与区间冲突，并按状态排序筛选", () => {
    const first = makeAnnotation(0, 2);
    const overlapping = makeAnnotation(1, 3);
    const stale = makeAnnotation(7, 9, "改动后的正文");
    const annotations = [first, overlapping, stale];
    const summary = summarizeAnnotations(annotations, TEXT);

    expect(summary.total).toBe(3);
    expect(summary.byStatus.pending).toBe(3);
    expect(summary.staleAnchorIds).toEqual([stale.annotationId]);
    expect([...summary.conflictIds].sort()).toEqual(
      [first.annotationId, overlapping.annotationId].sort(),
    );
    expect(listAnnotationsByStatus(annotations, "all").map((entry) => entry.startOffset)).toEqual([0, 1, 7]);
    expect(listAnnotationsByStatus(annotations, "resolved")).toEqual([]);
    expect(validateAnnotationOffsets(TEXT, 0, 2, first.anchorHash).valid).toBe(true);
  });
});
