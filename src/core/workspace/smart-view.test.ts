import { describe, expect, it } from "vitest";
import { StoryTimeKeySchema } from "../storytime/story-time-key";
import type { StructureNode } from "./project-model";
import {
  countSmartViewMatches,
  evaluateSmartView,
  SmartViewFilterSchema,
  SmartViewSchema,
} from "./smart-view";
import type { SmartViewEvaluationInput } from "./smart-view";

const VIEWPOINT_SHEN = "01900000-0000-7000-8000-000000000051";
const VIEWPOINT_LIN = "01900000-0000-7000-8000-000000000052";
const NODE_ONE = "01900000-0000-7000-8000-000000000053";
const NODE_TWO = "01900000-0000-7000-8000-000000000054";
const NODE_THREE = "01900000-0000-7000-8000-000000000055";

function createNode(
  nodeId: string,
  narrativeOrder: number,
  displayTitle: string,
  sceneFileRelativePath: string,
  status: StructureNode["status"],
  tags: string[],
): StructureNode {
  return {
    nodeId,
    parentNodeId: null,
    levelKind: "scene",
    displayTitle,
    summary: "",
    status,
    narrativeOrder,
    storyTimeKey: StoryTimeKeySchema.parse({ precision: "day", startTick: 1, endTick: 1 }),
    tags,
    sceneFileRelativePath,
  };
}

const INPUTS = [
  {
    node: createNode(
      NODE_ONE,
      1,
      "沈砚叩门",
      "scenes/第一卷/沈砚叩门.md",
      "revising",
      ["夜雨", "悬疑"],
    ),
    sceneCharacterIds: [VIEWPOINT_SHEN],
    wordCount: 3200,
  },
  {
    node: createNode(
      NODE_TWO,
      2,
      "林清对质",
      "scenes/第一卷/林氏对质.md",
      "draft",
      ["悬疑"],
    ),
    sceneCharacterIds: [VIEWPOINT_LIN],
    wordCount: 1800,
  },
  {
    node: createNode(
      NODE_THREE,
      3,
      "雨夜追踪",
      "scenes/第二卷/雨夜追踪.md",
      "finalized",
      ["夜雨", "动作"],
    ),
    sceneCharacterIds: [VIEWPOINT_SHEN, VIEWPOINT_LIN],
    wordCount: 5600,
  },
];

describe("SmartViewFilterSchema", () => {
  it("组合状态、标签、角色与字数区间，并支持标签 ANY/ALL 模式", () => {
    const filter = SmartViewFilterSchema.parse({
      statuses: ["revising", "finalized"],
      tags: ["夜雨", "悬疑"],
      tagMatchMode: "all",
      characterIds: [VIEWPOINT_SHEN],
      wordCountRange: { min: 2000, max: 6000 },
    });
    expect(evaluateSmartView(INPUTS, filter).map((node) => node.nodeId)).toEqual([NODE_ONE]);
    expect(countSmartViewMatches(INPUTS, filter).revising).toBe(1);
    expect(countSmartViewMatches(INPUTS, filter).finalized).toBe(0);

    const allNightTags = SmartViewFilterSchema.parse({
      statuses: ["revising", "finalized"],
      tags: ["夜雨"],
      tagMatchMode: "all",
      characterIds: [VIEWPOINT_SHEN],
      wordCountRange: { min: 2000, max: 6000 },
    });
    expect(evaluateSmartView(INPUTS, allNightTags).map((node) => node.nodeId)).toEqual([
      NODE_ONE,
      NODE_THREE,
    ]);
    expect(countSmartViewMatches(INPUTS, allNightTags).finalized).toBe(1);

    const anyMode = SmartViewFilterSchema.parse({
      statuses: ["draft"],
      tags: ["夜雨", "悬疑"],
      tagMatchMode: "any",
      characterIds: [VIEWPOINT_LIN],
      wordCountRange: { min: 0, max: 2000 },
    });
    expect(evaluateSmartView(INPUTS, anyMode).map((node) => node.nodeId)).toEqual([NODE_TWO]);
  });

  it("节点自带 wordCount 时可直接用于字数区间筛选", () => {
    const nodeWithWordCount = SmartViewFilterSchema.parse({ wordCountRange: { min: 5000 } });
    const inputs: SmartViewEvaluationInput[] = [
      { node: { ...INPUTS[0].node, wordCount: 5400 } },
      { node: { ...INPUTS[1].node, wordCount: 1800 } },
    ];
    expect(evaluateSmartView(inputs, nodeWithWordCount).map((node) => node.nodeId)).toEqual([
      NODE_ONE,
    ]);
  });

  it("拒绝字数下限大于上限的筛选与非法角色 ID", () => {
    expect(
      SmartViewFilterSchema.safeParse({ wordCountRange: { min: 500, max: 100 } }).success,
    ).toBe(false);
    expect(SmartViewFilterSchema.safeParse({ characterIds: ["not-a-uuid"] }).success).toBe(false);
  });

  it("智能视图 schema 保存中文视图名", () => {
    const view = SmartViewSchema.parse({
      viewId: "01900000-0000-7000-8000-000000000056",
      name: "沈砚相关夜雨修订",
      filter: { statuses: ["revising"], tags: ["夜雨"] },
    });
    expect(view.name).toBe("沈砚相关夜雨修订");
    expect(view.filter.tagMatchMode).toBe("any");
  });
});
