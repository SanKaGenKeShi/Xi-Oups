import type {
  NodeStatus,
  StructureNode,
  StoryTimeReference,
} from "./project-model";

export type StructureTreeErrorReason =
  | "duplicate_node_id"
  | "parent_not_found"
  | "node_not_found"
  | "cycle_detected"
  | "no_next_sibling"
  | "conflicting_scene_files";

export type StructureTreeResult =
  | { ok: true; nodes: StructureNode[] }
  | { ok: false; reason: StructureTreeErrorReason };

export type NewStructureNode = Omit<StructureNode, "narrativeOrder"> & {
  narrativeOrder?: number;
};

export interface SplitNodeInput {
  newNodeId: string;
  displayTitle: string;
  summary?: string;
  status?: NodeStatus;
  tags?: string[];
  storyTimeKey?: StoryTimeReference | null;
  sceneFileRelativePath?: string | null;
}

function sortedByNarrativeOrder(nodes: readonly StructureNode[]): StructureNode[] {
  return [...nodes].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.nodeId.localeCompare(right.nodeId)
      : left.narrativeOrder - right.narrativeOrder,
  );
}

function renumber(orderedNodes: readonly StructureNode[]): StructureNode[] {
  return orderedNodes.map((node, index) =>
    node.narrativeOrder === index + 1
      ? node
      : { ...node, narrativeOrder: index + 1 },
  );
}

function insertAfter(nodes: readonly StructureNode[], anchorOrder: number, newNode: StructureNode): StructureNode[] {
  const placedOrder = anchorOrder + 0.5;
  return renumber(
    sortedByNarrativeOrder([
      ...nodes.filter((node) => node.nodeId !== newNode.nodeId),
      { ...newNode, narrativeOrder: placedOrder },
    ]),
  );
}

function hasNode(nodes: readonly StructureNode[], nodeId: string): boolean {
  return nodes.some((node) => node.nodeId === nodeId);
}

function collectDescendantIds(nodes: readonly StructureNode[], rootNodeId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.parentNodeId === null) {
      continue;
    }
    const childIds = childrenByParent.get(node.parentNodeId) ?? [];
    childIds.push(node.nodeId);
    childrenByParent.set(node.parentNodeId, childIds);
  }

  const descendantIds = new Set<string>();
  const pendingNodeIds = [rootNodeId];
  while (pendingNodeIds.length > 0) {
    const currentNodeId = pendingNodeIds.pop();
    if (currentNodeId === undefined) {
      break;
    }
    for (const childId of childrenByParent.get(currentNodeId) ?? []) {
      if (!descendantIds.has(childId)) {
        descendantIds.add(childId);
        pendingNodeIds.push(childId);
      }
    }
  }
  return descendantIds;
}

export function addNode(
  nodes: readonly StructureNode[],
  newNode: NewStructureNode,
): StructureTreeResult {
  if (hasNode(nodes, newNode.nodeId)) {
    return { ok: false, reason: "duplicate_node_id" };
  }
  if (newNode.parentNodeId !== null && !hasNode(nodes, newNode.parentNodeId)) {
    return { ok: false, reason: "parent_not_found" };
  }

  const { narrativeOrder, ...rest } = newNode;
  const lastOrder = sortedByNarrativeOrder(nodes).at(-1)?.narrativeOrder ?? 0;
  const createdNode: StructureNode = {
    ...rest,
    narrativeOrder: narrativeOrder ?? lastOrder + 1,
  };
  return { ok: true, nodes: insertAfter(nodes, createdNode.narrativeOrder - 0.5, createdNode) };
}

export function moveNode(
  nodes: readonly StructureNode[],
  nodeId: string,
  targetParentNodeId: string | null,
  targetNarrativeOrder?: number,
): StructureTreeResult {
  const movingNode = nodes.find((node) => node.nodeId === nodeId);
  if (!movingNode) {
    return { ok: false, reason: "node_not_found" };
  }
  if (targetParentNodeId !== null && !hasNode(nodes, targetParentNodeId)) {
    return { ok: false, reason: "parent_not_found" };
  }

  // 把节点挂到自身或其子孙下会让父指针成环，结构树不再是树。
  if (
    targetParentNodeId !== null &&
    (targetParentNodeId === nodeId || collectDescendantIds(nodes, nodeId).has(targetParentNodeId))
  ) {
    return { ok: false, reason: "cycle_detected" };
  }

  const movedNode: StructureNode = { ...movingNode, parentNodeId: targetParentNodeId };
  const remainingNodes = nodes.filter((node) => node.nodeId !== nodeId);
  const newSiblings = sortedByNarrativeOrder(
    remainingNodes.filter((node) => node.parentNodeId === targetParentNodeId),
  );

  let insertionOrder: number;
  if (targetNarrativeOrder === undefined) {
    const lastSiblingOrder = newSiblings.at(-1)?.narrativeOrder ?? 0;
    insertionOrder = lastSiblingOrder + 0.5;
  } else if (newSiblings.length === 0) {
    insertionOrder = targetNarrativeOrder;
  } else {
    const preceding = newSiblings.filter((node) => node.narrativeOrder < targetNarrativeOrder).at(-1);
    const following = newSiblings.find((node) => node.narrativeOrder >= targetNarrativeOrder);
    if (preceding && following) {
      insertionOrder = (preceding.narrativeOrder + following.narrativeOrder) / 2;
    } else if (preceding) {
      insertionOrder = preceding.narrativeOrder + 0.5;
    } else if (following) {
      insertionOrder = following.narrativeOrder - 0.5;
    } else {
      insertionOrder = targetNarrativeOrder;
    }
  }

  return {
    ok: true,
    nodes: insertAfter(remainingNodes, insertionOrder - 0.5, {
      ...movedNode,
      narrativeOrder: insertionOrder,
    }),
  };
}

export function splitNode(
  nodes: readonly StructureNode[],
  nodeId: string,
  options: {
    readonly newNodeId: string;
    readonly displayTitle: string;
    readonly summary?: string;
    readonly tags?: readonly string[];
  },
): StructureTreeResult {
  const currentNode = nodes.find((node) => node.nodeId === nodeId);
  if (currentNode === undefined) {
    return { ok: false, reason: "node_not_found" };
  }
  if (nodes.some((node) => node.nodeId === options.newNodeId)) {
    return { ok: false, reason: "duplicate_node_id" };
  }
  const insertionOrder = currentNode.narrativeOrder + 0.5;
  const insertedNode = {
    ...currentNode,
    nodeId: options.newNodeId,
    displayTitle: options.displayTitle,
    summary: options.summary ?? "",
    tags: [...(options.tags ?? [])],
    sceneFileRelativePath: null,
  };
  const renumberFrom = (order: number): number => order;
  void renumberFrom;
  const updated = nodes.map((node) =>
    node.narrativeOrder >= insertionOrder
      ? { ...node, narrativeOrder: node.narrativeOrder + 1 }
      : node,
  );
  return {
    ok: true,
    nodes: insertAfter(updated, insertionOrder - 0.5, insertedNode),
  };
}

export function mergeWithNext(
  nodes: readonly StructureNode[],
  nodeId: string,
): StructureTreeResult {
  const currentNode = nodes.find((node) => node.nodeId === nodeId);
  const nextSibling = currentNode === undefined
    ? undefined
    : nodes.find(
        (node) =>
          node.parentNodeId === currentNode.parentNodeId &&
          node.narrativeOrder > currentNode.narrativeOrder,
      );
  if (currentNode === undefined || nextSibling === undefined) {
    return { ok: false, reason: "no_next_sibling" };
  }
  if (
    currentNode.sceneFileRelativePath !== null &&
    nextSibling.sceneFileRelativePath !== null &&
    currentNode.sceneFileRelativePath !== nextSibling.sceneFileRelativePath
  ) {
    return { ok: false, reason: "conflicting_scene_files" };
  }

  const mergedTags = [...new Set([...currentNode.tags, ...nextSibling.tags])];
  const mergedSummary = [currentNode.summary, nextSibling.summary]
    .filter((summary) => summary.trim() !== "")
    .join("\n");
  const mergedNode: StructureNode = {
    ...currentNode,
    summary: mergedSummary,
    tags: mergedTags,
    sceneFileRelativePath: currentNode.sceneFileRelativePath ?? nextSibling.sceneFileRelativePath,
  };

  const reparentedNodes = nodes.map((node) =>
    node.parentNodeId === nextSibling.nodeId
      ? { ...node, parentNodeId: currentNode.nodeId }
      : node.nodeId === currentNode.nodeId
        ? mergedNode
        : node,
  );
  return {
    ok: true,
    nodes: renumber(
      sortedByNarrativeOrder(reparentedNodes.filter((node) => node.nodeId !== nextSibling.nodeId)),
    ),
  };
}

export function reorderNodes(
  nodes: readonly StructureNode[],
  orderedNodeIds: readonly string[],
): StructureTreeResult {
  if (orderedNodeIds.some((nodeId) => !hasNode(nodes, nodeId))) {
    return { ok: false, reason: "node_not_found" };
  }
  if (new Set(orderedNodeIds).size !== orderedNodeIds.length) {
    return { ok: false, reason: "duplicate_node_id" };
  }

  const selectedOrderById = new Map(orderedNodeIds.map((nodeId, index) => [nodeId, index]));
  const sortedNodes = sortedByNarrativeOrder(nodes);
  const nodeById = new Map(sortedNodes.map((node) => [node.nodeId, node]));
  const reorderedSelection = orderedNodeIds.map((nodeId) => nodeById.get(nodeId)!);

  let selectionIndex = 0;
  const mergedSequence: StructureNode[] = [];
  for (const node of sortedNodes) {
    if (selectedOrderById.has(node.nodeId)) {
      mergedSequence.push(reorderedSelection[selectionIndex]);
      selectionIndex += 1;
    } else {
      mergedSequence.push(node);
    }
  }
  return { ok: true, nodes: renumber(mergedSequence) };
}

export function filterByStatus(
  nodes: readonly StructureNode[],
  statuses: readonly NodeStatus[],
): StructureNode[] {
  const statusSet = new Set(statuses);
  return sortedByNarrativeOrder(nodes).filter((node) => statusSet.has(node.status));
}

export function listAncestors(
  nodes: readonly StructureNode[],
  nodeId: string,
): StructureNode[] {
  const nodeById = new Map(nodes.map((node) => [node.nodeId, node]));
  const targetNode = nodeById.get(nodeId);
  if (!targetNode) {
    return [];
  }

  const ancestors: StructureNode[] = [];
  const visitedNodeIds = new Set<string>([nodeId]);
  let currentParentId = targetNode.parentNodeId;
  while (currentParentId !== null && !visitedNodeIds.has(currentParentId)) {
    const parentNode = nodeById.get(currentParentId);
    if (!parentNode) {
      break;
    }
    ancestors.push(parentNode);
    visitedNodeIds.add(currentParentId);
    currentParentId = parentNode.parentNodeId;
  }
  return ancestors.reverse();
}
