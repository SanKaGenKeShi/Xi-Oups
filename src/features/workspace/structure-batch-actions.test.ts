import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import type { StructureNode } from "../../core/workspace/project-model";
import type { StoryTimeResolutionContext } from "../../core/workspace/dual-view";
import {
  applyBatchStatus,
  buildDualViewComparison,
  clearNodeSelection,
  duplicateSelectedNodes,
  listStatusFilteredNodes,
  selectAllVisibleNodes,
  toggleNodeSelection,
} from "./structure-batch-actions-ui";
import {
  StructureBatchActions,
  type StructureBatchActionsProps,
} from "./structure-batch-actions";

const EMPTY_CONTEXT: StoryTimeResolutionContext = {
  keyById: new Map(),
  anchorTicksById: new Map(),
};

function makeNode(displayTitle: string, narrativeOrder: number, status: StructureNode["status"] = "draft"): StructureNode {
  return {
    nodeId: v7(),
    parentNodeId: null,
    levelKind: "scene",
    displayTitle,
    summary: "",
    status,
    narrativeOrder,
    storyTimeKey: null,
    tags: [],
    sceneFileRelativePath: `scenes/${displayTitle}.md`,
  };
}

describe("结构树多选与批量状态流转", () => {
  it("多选切换、全选与清空保持顺序且不重复", () => {
    const nodes = [makeNode("沈砚夜访", 1), makeNode("林清入府", 2)];
    const firstId = nodes[0].nodeId;
    expect(toggleNodeSelection([], firstId)).toEqual([firstId]);
    expect(toggleNodeSelection([firstId], firstId)).toEqual([]);
    expect(selectAllVisibleNodes(nodes)).toEqual([firstId, nodes[1].nodeId]);
    expect(clearNodeSelection()).toEqual([]);
  });

  it("批量状态流转只改动所选且未变更的节点不进 changedNodeIds", () => {
    const first = makeNode("沈砚夜访", 1, "draft");
    const second = makeNode("林清入府", 2, "draft");
    const third = makeNode("茶馆密谈", 3, "finalized");
    const result = applyBatchStatus([first, second, third], [first.nodeId, third.nodeId], "revising");
    expect(result.changedNodeIds).toEqual([first.nodeId, third.nodeId]);
    expect(result.updatedNodes[0].status).toBe("revising");
    expect(result.updatedNodes[1].status).toBe("draft");
    expect(result.updatedNodes[2].status).toBe("revising");
    expect(listStatusFilteredNodes(result.updatedNodes, ["revising"]).map((node) => node.displayTitle)).toEqual(["沈砚夜访", "茶馆密谈"]);
  });
});

describe("批量复制与新 UUIDv7 稳定 ID", () => {
  it("复制 2 字中文人名节点时分配新稳定 ID 并清空正文文件路径", () => {
    const root = makeNode("沈砚", 1);
    const child = { ...makeNode("林清", 2), parentNodeId: root.nodeId };
    const nodes = [root, child];
    const result = duplicateSelectedNodes(nodes, [root.nodeId]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.copiedNodeIds).toHaveLength(1);
    expect(result.copiedNodeIds[0]).not.toBe(root.nodeId);
    expect(result.copiedNodeIds[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const copiedRoot = result.nodes.find((node) => node.nodeId === result.copiedNodeIds[0]);
    expect(copiedRoot?.displayTitle).toBe("沈砚（副本）");
    expect(copiedRoot?.sceneFileRelativePath).toBeNull();
    const copiedChildren = result.nodes.filter((node) => node.parentNodeId === copiedRoot?.nodeId);
    expect(copiedChildren).toHaveLength(1);
    expect(copiedChildren[0].nodeId).not.toBe(child.nodeId);
    expect(copiedChildren[0].displayTitle).toBe("林清（副本）");
    expect(copiedChildren[0].sceneFileRelativePath).toBeNull();
  });

  it("选中不存在节点时拒绝复制", () => {
    const result = duplicateSelectedNodes([makeNode("沈砚", 1)], [v7()]);
    expect(result.ok).toBe(false);
  });
});

describe("文档序与故事时序双轴对照及组件契约", () => {
  it("生成双轴行、位移与倒叙计数", () => {
    const first = makeNode("沈砚夜访", 1);
    const second = makeNode("林清入府", 2);
    const comparison = buildDualViewComparison([first, second], "story-time", EMPTY_CONTEXT);
    expect(comparison.rows.map((row) => row.node.displayTitle)).toEqual(["沈砚夜访", "林清入府"]);
    expect(comparison.displacements.map((entry) => entry.narrativeOrder)).toEqual([1, 2]);
    expect(comparison.flashbackCount).toBe(0);
  });

  it("纯 UI 回调签名与渐进式披露属性完整", () => {
    const props: StructureBatchActionsProps = {
      nodes: [makeNode("沈砚", 1)],
      storyTimeContext: EMPTY_CONTEXT,
      onBatchUpdateNodes: () => undefined,
      onDuplicateNodes: () => undefined,
      onSelectNodes: () => undefined,
    };
    expect(typeof StructureBatchActions).toBe("function");
    expect(typeof props.onBatchUpdateNodes).toBe("function");
    expect(typeof props.onDuplicateNodes).toBe("function");
    expect(typeof props.onSelectNodes).toBe("function");
  });
});
