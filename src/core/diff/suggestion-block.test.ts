import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  SuggestionBlockSchema,
  applyPartialSuggestion,
  markSnapshotBeforeAcceptance,
  type SuggestionBlock,
} from "./suggestion-block";

const SCENE_ID = v7();

function createChineseBlock(): SuggestionBlock {
  const originalText = "沈砚把茶杯放在桌上。林清推门进来。";
  const segments = [
    {
      segmentId: v7(),
      originalText: "沈砚",
      suggestedText: "林清",
      status: "pending" as const,
    },
    {
      segmentId: v7(),
      originalText: "茶杯",
      suggestedText: "青瓷茶盏",
      status: "pending" as const,
    },
  ];
  return SuggestionBlockSchema.parse({
    id: v7(),
    sceneId: SCENE_ID,
    originalText,
    suggestedText: "林清把青瓷茶盏放在桌上。林清推门进来。",
    segments,
    status: "pending",
    origin: "ai",
  });
}

describe("建议块 schema 与部分采纳", () => {
  it("校验原文、建议文本、状态、来源与采纳前快照标记", () => {
    const block = createChineseBlock();
    expect(block.status).toBe("pending");
    expect(block.origin).toBe("ai");
    expect(block.snapshotBeforeAcceptance).toBeNull();

    const withSnapshot = markSnapshotBeforeAcceptance(block, "snap-001");
    expect(withSnapshot.snapshotBeforeAcceptance).toBe("snap-001");
    expect(block.snapshotBeforeAcceptance).toBeNull();

    expect(() =>
      SuggestionBlockSchema.parse({ ...block, status: "auto_applied" }),
    ).toThrow();
    expect(SuggestionBlockSchema.parse({ ...block, origin: "manual" }).origin).toBe("manual");
  });

  it("逐段部分采纳只替换选中的中文 2 字人名与物品词", () => {
    const block = createChineseBlock();
    const result = applyPartialSuggestion(block, [block.segments[0].segmentId]);
    expect(result).toMatchObject({
      acceptedText: "林清把茶杯放在桌上。林清推门进来。",
      status: "partially_accepted",
    });
    expect(result.rejectedSegmentIds).toEqual([block.segments[1].segmentId]);
  });

  it("全选得到完整建议文本，全不选标记为拒绝", () => {
    const block = createChineseBlock();
    const allAccepted = applyPartialSuggestion(block, block.segments.map((segment) => segment.segmentId));
    expect(allAccepted.acceptedText).toBe(block.suggestedText);
    expect(allAccepted.status).toBe("accepted");

    const noneAccepted = applyPartialSuggestion(block, []);
    expect(noneAccepted.acceptedText).toBe(block.originalText);
    expect(noneAccepted.status).toBe("rejected");
  });

  it("片段在原文中重复或缺失时拒绝采纳，避免落错位置", () => {
    const block = createChineseBlock();
    const duplicated = SuggestionBlockSchema.parse({
      ...block,
      originalText: "沈砚看见沈砚。",
      segments: [
        { segmentId: v7(), originalText: "沈砚", suggestedText: "林清", status: "pending" },
      ],
    });
    expect(() => applyPartialSuggestion(duplicated, [duplicated.segments[0].segmentId])).toThrow(
      /不唯一/,
    );

    const missing = SuggestionBlockSchema.parse({
      ...block,
      segments: [
        { segmentId: v7(), originalText: "烛台", suggestedText: "灯笼", status: "pending" },
      ],
    });
    expect(() => applyPartialSuggestion(missing, [missing.segments[0].segmentId])).toThrow(
      /缺失/,
    );
  });
});
