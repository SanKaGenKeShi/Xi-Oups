import { describe, expect, it } from "vitest";
import {
  CONTEXT_PROTECTED_LAYERS,
  evaluateContextPreset,
  type ContextPresetEvaluationInput,
} from "./context-preset-evaluation";
import { ContextPresetSchema } from "./context-preset-store";
import type { ContextSegment } from "./context-snapshot";

const PRESET_ID = "01900000-0000-7000-8000-000000000201";

function makeFixedSegment(segmentId: string, sourceLabel: string, text: string): ContextSegment {
  return { segmentId, sourceLabel, priority: 100, text, indivisible: true };
}

function makeSegments(): ContextSegment[] {
  return [
    makeFixedSegment(
      "layer-project-setting",
      "项目设定与知识边界",
      "作品《长夜录》：沈砚尚不知密室真相，知识边界不可裁。",
    ),
    makeFixedSegment(
      "layer-viewpoint-full-card",
      "视点人物全卡",
      "视点全卡：沈砚，长安旧吏，正在追查三年前旧案。",
    ),
    makeFixedSegment(
      "layer-relation-state",
      "关系状态与称呼约束",
      "视点人物即时状态（叙事位置 4）：伤情：左肩中剑。",
    ),
    {
      segmentId: "layer-surrounding-context",
      sourceLabel: "前后文正文",
      priority: 60,
      text: "沈砚把青瓷杯放在桌沿，林清抬眼。",
      indivisible: true,
    },
    {
      segmentId: "layer-blueprint",
      sourceLabel: "卷幕蓝图",
      priority: 85,
      text: "第一卷蓝图：夜雨之城调查。",
      indivisible: true,
    },
  ];
}

function makeInput(overrides: Record<string, unknown> = {}): ContextPresetEvaluationInput {
  return {
    snapshotId: "snapshot-eval-001",
    modelId: "claude-sonnet-4-6",
    tokenBudget: 400,
    reservedOutputTokens: 60,
    segments: makeSegments(),
    preset: ContextPresetSchema.parse({
      presetId: PRESET_ID,
      name: "雨夜视点预设",
      fixedSegmentIds: ["layer-viewpoint-full-card"],
      excludedSegmentIds: ["surrounding-context", "layer-blueprint", "layer-project-setting"],
      tokenBudget: 400,
      reservedOutputTokens: 60,
    }),
    ...overrides,
  } as ContextPresetEvaluationInput;
}

describe("F8.3 上下文预设纯求值", () => {
  it("固定段与知识边界、角色卡、关系状态不裁；排除段按裸层名生效，预览文本与发送 prompt 同源", () => {
    const evaluation = evaluateContextPreset(makeInput());
    expect(CONTEXT_PROTECTED_LAYERS).toEqual([
      "project-setting",
      "viewpoint-full-card",
      "relation-state",
    ]);
    expect(evaluation.includedSegmentIds).toEqual([
      "layer-project-setting",
      "layer-viewpoint-full-card",
      "layer-relation-state",
    ]);
    expect(evaluation.excludedSegmentIds).toContain("layer-surrounding-context");
    expect(evaluation.excludedSegmentIds).toContain("layer-blueprint");
    expect(evaluation.ignoredExcludedSegmentIds).toContain("layer-project-setting");
    expect(evaluation.snapshot.includedSegments.map((segment) => segment.segmentId))
      .toEqual(evaluation.includedSegmentIds);
    expect(evaluation.promptText).toBe(
      evaluation.snapshot.includedSegments
        .map((segment) => `[${segment.sourceLabel}]\n${segment.text}`)
        .join("\n\n"),
    );
    expect(evaluation.promptText).toContain("沈砚尚不知密室真相");
    expect(evaluation.promptText).toContain("左肩中剑");
    expect(evaluation.promptText).not.toContain("夜雨之城调查");
  });

  it("中文 2 字人名与 token 预算下仅原子剔除弹性段，保留段逐字完整", () => {
    const segments = makeSegments();
    segments.push({
      segmentId: "manual-surrounding",
      sourceLabel: "前后文正文",
      priority: 40,
      text: "沈砚抬头。".repeat(6),
      indivisible: false,
    });
    const evaluation = evaluateContextPreset(makeInput({
      segments,
      preset: ContextPresetSchema.parse({
        presetId: PRESET_ID,
        name: "紧凑预算",
        fixedSegmentIds: [],
        excludedSegmentIds: [],
        tokenBudget: 90,
        reservedOutputTokens: 15,
      }),
    }));
    expect(evaluation.includedSegmentIds).toContain("layer-viewpoint-full-card");
    expect(evaluation.includedSegmentIds).toContain("layer-project-setting");
    expect(evaluation.includedSegmentIds).toContain("layer-relation-state");
    expect(evaluation.includedSegmentIds).not.toContain("manual-surrounding");
    expect(evaluation.snapshot.excludedSegments.find(
      (segment) => segment.segmentId === "manual-surrounding",
    )?.text).toBe("沈砚抬头。".repeat(6));
    expect(evaluation.promptText).toContain("沈砚");
  });

  it("受保护段超出预算时显式报错，绝不静默裁剪角色卡或知识边界", () => {
    expect(() => evaluateContextPreset(makeInput({
      tokenBudget: 40,
      reservedOutputTokens: 6,
      preset: ContextPresetSchema.parse({
        presetId: PRESET_ID,
        name: "过小预算",
        fixedSegmentIds: [],
        excludedSegmentIds: [],
        tokenBudget: 40,
        reservedOutputTokens: 6,
      }),
    }))).toThrow(RangeError);
  });

  it("拒绝固定段与排除段重叠的预设，且预设保存与回读后可复算同一快照", () => {
    const preset = ContextPresetSchema.parse({
      presetId: PRESET_ID,
      name: "回读预设",
      fixedSegmentIds: ["layer-viewpoint-full-card"],
      excludedSegmentIds: ["surrounding-context"],
      tokenBudget: 400,
      reservedOutputTokens: 60,
    });
    const restored = ContextPresetSchema.parse(JSON.parse(JSON.stringify(preset)));
    const first = evaluateContextPreset(makeInput({ preset }));
    const second = evaluateContextPreset(makeInput({ preset: restored }));
    expect(second).toEqual(first);
    expect(ContextPresetSchema.safeParse({
      ...preset,
      excludedSegmentIds: ["layer-viewpoint-full-card"],
    }).success).toBe(false);
  });
});
