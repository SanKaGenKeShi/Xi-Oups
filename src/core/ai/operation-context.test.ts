import { describe, expect, it } from "vitest";
import {
  buildOperationContextRequest,
  DEFAULT_CONTEXT_PRESETS,
  type OperationContextRequest,
} from "./operation-context";

const TWO_CHARACTER_NAME = "沈砚";

function makeRequest(overrides: Partial<OperationContextRequest> = {}): OperationContextRequest {
  return {
    snapshotId: "snapshot-card-fact-001",
    slotId: "card-fact-extraction",
    providerId: "anthropic",
    modelId: "claude-haiku-4-5-20251001",
    segments: [
      {
        segmentId: "project-setting",
        sourceLabel: "项目设定",
        priority: 90,
        text: "作品《长夜录》设定：夜雨之城。",
        indivisible: false,
      },
      {
        segmentId: "character-card",
        sourceLabel: "角色卡",
        priority: 100,
        text: `${TWO_CHARACTER_NAME}，男，青衣剑客`,
        indivisible: false,
      },
      {
        segmentId: "knowledge-boundary",
        sourceLabel: "知识边界",
        priority: 95,
        text: `${TWO_CHARACTER_NAME}尚不知城主失踪`,
        indivisible: false,
      },
      {
        segmentId: "current-scene",
        sourceLabel: "当前场景文本",
        priority: 60,
        text: `${TWO_CHARACTER_NAME}推门入院，雨声骤急。`,
        indivisible: false,
      },
      {
        segmentId: "unrelated-segment",
        sourceLabel: "预设外段落",
        priority: 10,
        text: "不应进入本次请求的段落",
        indivisible: false,
      },
    ],
    ...overrides,
  };
}

describe("任务槽位上下文请求", () => {
  it("按槽位预设与模型窗口组装上下文快照，保留 2 字中文人名且不携带密钥", () => {
    const { assembleInput, contextSnapshot } = buildOperationContextRequest(makeRequest());

    expect(assembleInput.snapshotId).toBe("snapshot-card-fact-001");
    expect(assembleInput.modelId).toBe("claude-haiku-4-5-20251001");
    expect(assembleInput.tokenBudget).toBeLessThanOrEqual(200_000);
    expect(assembleInput.reservedOutputTokens).toBeGreaterThan(0);
    expect(contextSnapshot.snapshotId).toBe("snapshot-card-fact-001");
    expect(contextSnapshot.includedSegments.map((segment) => segment.segmentId)).toEqual([
      "character-card",
      "knowledge-boundary",
      "project-setting",
      "current-scene",
    ]);
    expect(contextSnapshot.excludedSegmentIds).toEqual([]);
    expect(contextSnapshot.includedSegments.some((segment) => segment.indivisible)).toBe(true);

    const serialized = JSON.stringify({ assembleInput, contextSnapshot });
    expect(serialized).toContain(TWO_CHARACTER_NAME);
    expect(serialized).not.toContain("apiKey");
    expect(serialized).not.toContain("Authorization");
  });

  it("六个默认槽位均有对应上下文预设", () => {
    const slotIds = [
      "long-form-review",
      "continue-prose",
      "polish-prose",
      "summary-extraction",
      "card-fact-extraction",
      "dialogue-polish",
    ] as const;
    for (const slotId of slotIds) {
      const preset = Object.values(DEFAULT_CONTEXT_PRESETS).find((entry) => entry.slotId === slotId);
      expect(preset).toBeDefined();
      expect(preset?.fixedSegmentIds.length).toBeGreaterThan(0);
    }
  });

  it("拒绝携带凭据字段的请求", () => {
    expect(() =>
      buildOperationContextRequest({
        ...makeRequest(),
        apiKey: "sk-should-never-pass",
      } as OperationContextRequest),
    ).toThrow(/凭据字段/);
  });
});
