import { v7 } from "uuid";
import { addNode, filterByStatus, reorderNodes } from "../../core/workspace/structure-tree";
import type { StructureTreeResult } from "../../core/workspace/structure-tree";
import {
  compareDualViewOrders,
  sortStructureNodesForDualView,
  type DualViewRow,
  type DualViewSortMode,
  type StoryTimeResolutionContext,
} from "../../core/workspace/dual-view";
import type { NodeStatus, StructureNode } from "../../core/workspace/project-model";

export interface BatchSelectionState {
  readonly selectedNodeIds: readonly string[];
}

export function toggleNodeSelection(
  selectedNodeIds: readonly string[],
  nodeId: string,
): readonly string[] {
  return selectedNodeIds.includes(nodeId)
    ? selectedNodeIds.filter((candidate) => candidate !== nodeId)
    : [...selectedNodeIds, nodeId];
}

export function selectAllVisibleNodes(visibleNodes: readonly StructureNode[]): readonly string[] {
  return visibleNodes.map((node) => node.nodeId);
}

export function clearNodeSelection(): readonly string[] {
  return [];
}

export interface BatchStatusResult {
  readonly updatedNodes: readonly StructureNode[];
  readonly changedNodeIds: readonly string[];
}

export function applyBatchStatus(
  nodes: readonly StructureNode[],
  selectedNodeIds: readonly string[],
  nextStatus: NodeStatus,
): BatchStatusResult {
  const selectedSet = new Set(selectedNodeIds);
  const changedNodeIds: string[] = [];
  const updatedNodes = nodes.map((node) => {
    if (!selectedSet.has(node.nodeId) || node.status === nextStatus) {
      return node;
    }
    changedNodeIds.push(node.nodeId);
    return { ...node, status: nextStatus };
  });
  return { updatedNodes, changedNodeIds };
}

export type BatchCopyResult =
  | ({ readonly ok: true } & Extract<StructureTreeResult, { ok: true }> & { readonly copiedNodeIds: readonly string[] })
  | { readonly ok: false; readonly reason: Extract<StructureTreeResult, { ok: false }>["reason"]; readonly copiedNodeIds: readonly string[] };

/**
 * 复制时用 v7() 为新节点及子树分配稳定 ID，并把每个新父节点映射到新父 ID；
 * sceneFileRelativePath 清空以避免副本与原节点指向同一份正文真源。
 */
export function duplicateSelectedNodes(
  nodes: readonly StructureNode[],
  selectedNodeIds: readonly string[],
  idFactory: () => string = v7,
): BatchCopyResult {
  const selectedSet = new Set(selectedNodeIds);
  if (selectedSet.size === 0) {
    return { ok: false, reason: "node_not_found", copiedNodeIds: [] };
  }
  const selectedNodes = nodes.filter((node) => selectedSet.has(node.nodeId));
  if (selectedNodes.length !== selectedSet.size) {
    return { ok: false, reason: "node_not_found", copiedNodeIds: [] };
  }
  if (!selectedNodes.every((node) => node.parentNodeId === null || selectedSet.has(node.parentNodeId) || nodes.some((candidate) => candidate.nodeId === node.parentNodeId))) {
    return { ok: false, reason: "parent_not_found", copiedNodeIds: [] };
  }

  const descendantOfSelected = new Set<string>();
  for (const selectedId of selectedNodeIds) {
    const childrenByParent = new Map<string, string[]>();
    for (const node of nodes) {
      if (node.parentNodeId === null) continue;
      const childIds = childrenByParent.get(node.parentNodeId) ?? [];
      childIds.push(node.nodeId);
      childrenByParent.set(node.parentNodeId, childIds);
    }
    const pendingNodeIds = [selectedId];
    while (pendingNodeIds.length > 0) {
      const currentNodeId = pendingNodeIds.pop();
      if (currentNodeId === undefined) continue;
      for (const childId of childrenByParent.get(currentNodeId) ?? []) {
        if (!descendantOfSelected.has(childId)) {
          descendantOfSelected.add(childId);
          pendingNodeIds.push(childId);
        }
      }
    }
  }
  const copySubtreeIds = new Set(
    nodes
      .filter((node) => selectedSet.has(node.nodeId) || descendantOfSelected.has(node.nodeId))
      .map((node) => node.nodeId),
  );

  const idMap = new Map<string, string>();
  for (const node of nodes) {
    if (copySubtreeIds.has(node.nodeId)) {
      idMap.set(node.nodeId, idFactory());
    }
  }
  const copiedNodeIds = selectedNodeIds.map((nodeId) => idMap.get(nodeId)).filter((nodeId): nodeId is string => nodeId !== undefined);

  let resultNodes = [...nodes];
  const orderedByNarrative = [...nodes]
    .filter((node) => copySubtreeIds.has(node.nodeId))
    .sort((left, right) => left.narrativeOrder - right.narrativeOrder);

  for (const sourceNode of orderedByNarrative) {
    const newNodeId = idMap.get(sourceNode.nodeId);
    if (newNodeId === undefined) continue;
    const parentNodeId = sourceNode.parentNodeId === null ? null : (idMap.get(sourceNode.parentNodeId) ?? sourceNode.parentNodeId);
    const insertion = addNode(resultNodes, {
      ...sourceNode,
      nodeId: newNodeId,
      parentNodeId,
      displayTitle: `${sourceNode.displayTitle}（副本）`,
      narrativeOrder: sourceNode.narrativeOrder + 1,
      sceneFileRelativePath: null,
    });
    if (!insertion.ok) {
      return { ok: false, reason: insertion.reason, copiedNodeIds: [] };
    }
    resultNodes = insertion.nodes;
  }
  return { ok: true, nodes: resultNodes, copiedNodeIds };
}

export interface DualViewComparison {
  readonly rows: readonly DualViewRow[];
  readonly displacements: ReturnType<typeof compareDualViewOrders>;
  readonly flashbackCount: number;
}

export function buildDualViewComparison(
  nodes: readonly StructureNode[],
  mode: DualViewSortMode,
  context: StoryTimeResolutionContext,
): DualViewComparison {
  const rows = sortStructureNodesForDualView(nodes, mode, context);
  return {
    rows,
    displacements: compareDualViewOrders(rows),
    flashbackCount: rows.filter((row) => row.isFlashback === true).length,
  };
}

export function listStatusFilteredNodes(
  nodes: readonly StructureNode[],
  statuses: readonly NodeStatus[],
): readonly StructureNode[] {
  return filterByStatus(nodes, statuses);
}

export function reorderSelectedNodes(
  nodes: readonly StructureNode[],
  selectedNodeIds: readonly string[],
): StructureTreeResult {
  return reorderNodes(nodes, selectedNodeIds);
}
