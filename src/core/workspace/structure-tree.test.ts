import { describe, expect, it } from "vitest";
import type { StructureNode } from "./project-model";
import {
  addNode,
  filterByStatus,
  listAncestors,
  mergeWithNext,
  moveNode,
  reorderNodes,
  splitNode,
} from "./structure-tree";

const ACT_ONE = "01900000-0000-7000-8000-000000000001";
const ACT_TWO = "01900000-0000-7000-8000-000000000002";
const SEQ_ONE = "01900000-0000-7000-8000-000000000003";
const SCENE_ONE = "01900000-0000-7000-8000-000000000004";
const SCENE_TWO = "01900000-0000-7000-8000-000000000005";
const SCENE_THREE = "01900000-0000-7000-8000-000000000006";

function createBaseTree(): StructureNode[] {
  return [
    {
      nodeId: ACT_ONE,
      parentNodeId: null,
      levelKind: "act",
      displayTitle: "第一卷·入城",
      summary: "",
      status: "first_draft_complete",
      narrativeOrder: 1,
      storyTimeKey: null,
      tags: ["开局"],
      sceneFileRelativePath: null,
    },
    {
      nodeId: SEQ_ONE,
      parentNodeId: ACT_ONE,
      levelKind: "sequence",
      displayTitle: "第一章·夜雨",
      summary: "",
      status: "draft",
      narrativeOrder: 2,
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: null,
    },
    {
      nodeId: SCENE_ONE,
      parentNodeId: SEQ_ONE,
      levelKind: "scene",
      displayTitle: "沈砚叩门",
      summary: "沈砚在雨夜敲开旧宅大门",
      status: "revising",
      narrativeOrder: 3,
      storyTimeKey: null,
      tags: ["沈砚"],
      sceneFileRelativePath: "scenes/第一卷/夜雨/沈砚叩门.md",
    },
    {
      nodeId: SCENE_TWO,
      parentNodeId: SEQ_ONE,
      levelKind: "scene",
      displayTitle: "灯下对质",
      summary: "两人核对旧案卷宗",
      status: "needs_patch",
      narrativeOrder: 4,
      storyTimeKey: null,
      tags: ["旧案"],
      sceneFileRelativePath: "scenes/第一卷/夜雨/灯下对质.md",
    },
    {
      nodeId: ACT_TWO,
      parentNodeId: null,
      levelKind: "act",
      displayTitle: "第二卷·出城",
      summary: "",
      status: "concept",
      narrativeOrder: 5,
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: null,
    },
    {
      nodeId: SCENE_THREE,
      parentNodeId: ACT_TWO,
      levelKind: "branch",
      displayTitle: "分支·追兵",
      summary: "",
      status: "draft",
      narrativeOrder: 6,
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: "scenes/第二卷/追兵.md",
    },
  ];
}

describe("structure-tree", () => {
  it("addNode 追加中文路径节点并保持叙事顺序连续", () => {
    const result = addNode(createBaseTree(), {
      nodeId: "01900000-0000-7000-8000-000000000099",
      parentNodeId: ACT_TWO,
      levelKind: "scene",
      displayTitle: "渡口别离",
      summary: "",
      status: "concept",
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: "scenes/第二卷/渡口别离.md",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.nodes).toHaveLength(7);
    expect(result.nodes.map((node) => node.narrativeOrder)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(result.nodes.at(-1)?.sceneFileRelativePath).toBe("scenes/第二卷/渡口别离.md");
  });

  it("moveNode 禁止把父节点移到自身或子孙下", () => {
    const nodes = createBaseTree();
    const moveToSelf = moveNode(nodes, ACT_ONE, ACT_ONE);
    expect(moveToSelf).toEqual({ ok: false, reason: "cycle_detected" });

    const moveToGrandchild = moveNode(nodes, ACT_ONE, SCENE_ONE);
    expect(moveToGrandchild).toEqual({ ok: false, reason: "cycle_detected" });

    const moveToDescendant = moveNode(nodes, SEQ_ONE, SCENE_TWO);
    expect(moveToDescendant).toEqual({ ok: false, reason: "cycle_detected" });
  });

  it("moveNode 跨父级移动后保持树连通与叙事顺序连续", () => {
    const result = moveNode(createBaseTree(), SCENE_ONE, ACT_TWO);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.nodes.find((node) => node.nodeId === SCENE_ONE)?.parentNodeId).toBe(ACT_TWO);
    expect(result.nodes.map((node) => node.narrativeOrder)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(listAncestors(result.nodes, SCENE_ONE).map((node) => node.nodeId)).toEqual([ACT_TWO]);
  });

  it("splitNode 在原场景后插入同级节点，mergeWithNext 合并摘要标签并改挂子节点", () => {
    const splitResult = splitNode(createBaseTree(), SCENE_ONE, {
      newNodeId: "01900000-0000-7000-8000-000000000088",
      displayTitle: "沈砚离门",
      summary: "转身离开旧宅",
      tags: ["夜雨"],
    });
    expect(splitResult.ok).toBe(true);
    if (!splitResult.ok) {
      return;
    }
    const inserted = splitResult.nodes.find(
      (node) => node.nodeId === "01900000-0000-7000-8000-000000000088",
    );
    expect(inserted?.parentNodeId).toBe(SEQ_ONE);
    expect(inserted?.narrativeOrder).toBe(4);

    const mergeResult = mergeWithNext(splitResult.nodes, SCENE_ONE);
    expect(mergeResult.ok).toBe(true);
    if (!mergeResult.ok) {
      return;
    }
    expect(mergeResult.nodes).toHaveLength(6);
    const merged = mergeResult.nodes.find((node) => node.nodeId === SCENE_ONE);
    expect(merged?.summary).toContain("沈砚在雨夜敲开旧宅大门");
    expect(merged?.summary).toContain("转身离开旧宅");
    expect(merged?.tags).toEqual(["沈砚", "夜雨"]);
  });

  it("mergeWithNext 遇到两份不同正文文件时拒绝合并", () => {
    expect(mergeWithNext(createBaseTree(), SCENE_ONE)).toEqual({
      ok: false,
      reason: "conflicting_scene_files",
    });
  });

  it("reorderNodes、filterByStatus 与 listAncestors 按叙事顺序工作", () => {
    const reordered = reorderNodes(createBaseTree(), [ACT_TWO, ACT_ONE]);
    expect(reordered.ok).toBe(true);
    if (!reordered.ok) {
      return;
    }
    const orderOfActTwo = reordered.nodes.findIndex((node) => node.nodeId === ACT_TWO);
    const orderOfActOne = reordered.nodes.findIndex((node) => node.nodeId === ACT_ONE);
    expect(orderOfActTwo).toBeLessThan(orderOfActOne);
    expect(reordered.nodes.map((node) => node.narrativeOrder)).toEqual([1, 2, 3, 4, 5, 6]);

    const needsAttention = filterByStatus(createBaseTree(), ["revising", "needs_patch"]);
    expect(needsAttention.map((node) => node.displayTitle)).toEqual(["沈砚叩门", "灯下对质"]);

    expect(listAncestors(createBaseTree(), SCENE_ONE).map((node) => node.nodeId)).toEqual([
      ACT_ONE,
      SEQ_ONE,
    ]);
  });
});
