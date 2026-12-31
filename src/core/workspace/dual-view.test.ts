import { describe, expect, it } from "vitest";
import { StoryTimeKeySchema } from "../storytime/story-time-key";
import type { ResolvedTick, StoryTimeKey } from "../storytime/story-time-key";
import { compareDualViewOrders, sortStructureNodesForDualView } from "./dual-view";
import type { StoryTimeResolutionContext } from "./dual-view";
import type { StructureNode } from "./project-model";

const NODE_ONE = "01900000-0000-7000-8000-000000000041";
const NODE_TWO = "01900000-0000-7000-8000-000000000042";
const NODE_THREE = "01900000-0000-7000-8000-000000000043";
const KEY_ID = "01900000-0000-7000-8000-000000000044";
const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000045";

function createNode(
  nodeId: string,
  narrativeOrder: number,
  displayTitle: string,
  sceneFileRelativePath: string,
  storyTimeKey: StructureNode["storyTimeKey"],
): StructureNode {
  return {
    nodeId,
    parentNodeId: null,
    levelKind: "scene",
    displayTitle,
    summary: "",
    status: "draft",
    narrativeOrder,
    storyTimeKey,
    tags: [],
    sceneFileRelativePath,
  };
}

const NODES: StructureNode[] = [
  createNode(
    NODE_ONE,
    1,
    "沈砚入城",
    "scenes/第一卷/沈砚入城.md",
    StoryTimeKeySchema.parse({ precision: "day", startTick: 10, endTick: 12 }),
  ),
  createNode(
    NODE_TWO,
    2,
    "回忆·三年前",
    "scenes/第一卷/回忆·三年前.md",
    StoryTimeKeySchema.parse({ precision: "day", startTick: 1, endTick: 2 }),
  ),
  createNode(NODE_THREE, 3, "灯下对质", "scenes/第一卷/灯下对质.md", KEY_ID),
];

const CONTEXT: StoryTimeResolutionContext = {
  keyById: new Map<string, StoryTimeKey>([
    [KEY_ID, StoryTimeKeySchema.parse({ precision: "day", startTick: 20, endTick: 22 })],
  ]),
  anchorTicksById: new Map<string, ResolvedTick>([
    [ANCHOR_EVENT_ID, { startTick: 30, endTick: 30 }],
  ]),
};

describe("sortStructureNodesForDualView", () => {
  it("叙事视图保持文档顺序，故事时间视图把倒叙场景排到前面", () => {
    const narrative = sortStructureNodesForDualView(NODES, "narrative", CONTEXT);
    expect(narrative.map((row) => row.node.nodeId)).toEqual([NODE_ONE, NODE_TWO, NODE_THREE]);
    expect(narrative[0].storyTimeOrder).toBe(2);
    expect(narrative[1].storyTimeOrder).toBe(1);
    expect(narrative[1].isFlashback).toBe(true);
    expect(narrative[2].storyTimeOrder).toBe(3);
    expect(narrative[2].isFlashback).toBe(false);

    const byStoryTime = sortStructureNodesForDualView(NODES, "story-time", CONTEXT);
    expect(byStoryTime.map((row) => row.node.nodeId)).toEqual([NODE_TWO, NODE_ONE, NODE_THREE]);
    expect(compareDualViewOrders(narrative).map((item) => item.orderDelta)).toEqual([1, -1, 0]);
  });

  it("按 ID 引用的故事时间键与中文路径正常解析", () => {
    const rows = sortStructureNodesForDualView(NODES, "story-time", CONTEXT);
    const referenced = rows.find((row) => row.node.nodeId === NODE_THREE);
    expect(referenced?.node.sceneFileRelativePath).toBe("scenes/第一卷/灯下对质.md");
    expect(referenced?.resolvedTick).toEqual({ startTick: 20, endTick: 22 });
  });
});
