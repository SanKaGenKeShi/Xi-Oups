import { describe, expect, it } from "vitest";
import { assembleSevenLayerContext, DEFAULT_CONTEXT_LAYERS, type LayerTextInput } from "./context-assembler";
import type { StateEvent } from "../character/state-event-stream";
import type { AddressConstraintInput } from "../character/address-context";

const VIEWPOINT_ID = "0198e5c0-0000-7000-8000-000000000001";
const COMPANION_ID = "0198e5c0-0000-7000-8000-000000000002";

function makeStateEvents(): StateEvent[] {
  return [
    {
      id: "0198e5c0-0000-7000-8000-000000000011",
      type: "injury",
      targetCharacterId: VIEWPOINT_ID,
      narrativeOrder: 3,
      payload: {
        kind: "injury",
        state: { severity: "minor", description: "左肩中剑", bodyParts: ["左肩"] },
      },
    },
    {
      id: "0198e5c0-0000-7000-8000-000000000012",
      type: "intel",
      targetCharacterId: VIEWPOINT_ID,
      narrativeOrder: 4,
      payload: { kind: "intel", fact: "沈砚得知城主失踪", stance: "learned" },
    },
  ];
}

function makeAddressConstraint(): AddressConstraintInput {
  return {
    speaker: {
      characterId: VIEWPOINT_ID,
      canonicalName: "沈砚",
      evaluationContext: {
        addressDictionary: {
          selfAddresses: [{ form: "在下", relationStage: "相识", context: "" }],
          addresseeAddresses: [
            { targetCharacterId: COMPANION_ID, form: "林姑娘", relationStage: "相识", context: "" },
          ],
        },
        stageOrder: ["初见", "相识", "知己"],
        currentStage: "相识",
        addresseeCharacterId: COMPANION_ID,
      },
    },
    addressees: [],
  };
}

function makeLayerTexts(): LayerTextInput[] {
  return [
    { layer: "project-setting", text: "作品《长夜录》：角色卡与知识边界不可裁，沈砚尚不知密室真相。" },
    { layer: "blueprint", text: "第一卷蓝图：夜雨之城调查。" },
    { layer: "scene-card", text: "场景卡：第三章夜雨，沈砚与林清对谈。" },
    { layer: "viewpoint-full-card", text: "视点全卡：沈砚，青衣剑客，冷静寡言。" },
    { layer: "present-compact-card", text: "出场精简卡：林清，医者。" },
    { layer: "surrounding-context", text: "上一场正文：沈砚把青瓷杯放在桌沿，窗外雨声渐急。".repeat(40) },
    { layer: "task-instruction", text: "任务：续写下一小段，保持2字中文人名一致。" },
  ];
}

describe("F8.2 七层上下文装配器", () => {
  it("声明七层顺序并固定角色卡、知识边界与关系状态段", () => {
    expect(DEFAULT_CONTEXT_LAYERS.map((config) => config.layer)).toEqual([
      "project-setting",
      "blueprint",
      "scene-card",
      "viewpoint-full-card",
      "present-compact-card",
      "relation-state",
      "surrounding-context",
      "task-instruction",
    ]);
  });

  it("按预算原子裁剪弹性前后文，固定段与 2 字中文人名完整保留", () => {
    const snapshot = assembleSevenLayerContext({
      snapshotId: "snapshot-seven-layer-001",
      modelId: "claude-sonnet-4-6",
      tokenBudget: 400,
      reservedOutputTokens: 60,
      layerTexts: makeLayerTexts(),
      viewpointStateEvents: makeStateEvents(),
      narrativeOrder: 4,
      addressConstraint: makeAddressConstraint(),
    });

    const includedIds = snapshot.includedSegments.map((segment) => segment.segmentId);
    expect(includedIds).toContain("layer-project-setting");
    expect(includedIds).toContain("layer-viewpoint-full-card");
    expect(includedIds).toContain("layer-relation-state");
    expect(includedIds).toContain("layer-address-constraints");
    expect(includedIds).not.toContain("layer-surrounding-context");
    expect(snapshot.layeredExcludedSegments.map((segment) => segment.segmentId))
      .toContain("layer-surrounding-context");
    expect(snapshot.excludedSegmentIds).toContain("layer-surrounding-context");

    const excludedProse = snapshot.excludedSegments.find(
      (segment) => segment.segmentId === "layer-surrounding-context",
    );
    expect(excludedProse?.text).toContain("沈砚把青瓷杯放在桌沿");
    expect(excludedProse?.priority).toBe(60);

    const relationSegment = snapshot.includedSegments.find(
      (segment) => segment.segmentId === "layer-relation-state",
    );
    expect(relationSegment?.text).toContain("左肩中剑");
    expect(relationSegment?.text).toContain("沈砚得知城主失踪");
    expect(snapshot.layeredSegments.map((segment) => segment.segmentId)).toEqual(includedIds);
    expect(snapshot.includedSegments[0].segmentId).toBe("layer-viewpoint-full-card");
  });
});
