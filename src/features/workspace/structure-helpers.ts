import type { LevelLabels, FormatPreset } from '../../core/manuscript/format-preset';
import type { NodeStatus, StructureLevelKind, StructureNode } from '../../core/workspace/project-model';

export const NODE_STATUS_LABELS: Readonly<Record<NodeStatus, string>> = {
  concept: '构思',
  draft: '草稿',
  first_draft_complete: '一稿完成',
  revising: '修订中',
  needs_patch: '待补',
  finalized: '定稿',
  discarded: '废弃',
};

export const NODE_STATUS_ORDER: readonly NodeStatus[] = [
  'concept',
  'draft',
  'first_draft_complete',
  'revising',
  'needs_patch',
  'finalized',
  'discarded',
];

const STATUS_COLOR_BY_STATUS: Readonly<Record<NodeStatus, string>> = {
  concept: '#8b8f98',
  draft: '#3b82f6',
  first_draft_complete: '#0ea5e9',
  revising: '#d97706',
  needs_patch: '#dc2626',
  finalized: '#16805b',
  discarded: '#9ca3af',
};

export function getStatusColor(status: NodeStatus): string {
  return STATUS_COLOR_BY_STATUS[status];
}

export function getStatusLabel(status: NodeStatus): string {
  return NODE_STATUS_LABELS[status];
}

export function getLevelDisplayName(
  levelKind: StructureLevelKind,
  levelLabels: LevelLabels | null | undefined,
  branchLevelLabel?: string,
): string {
  if (levelKind === 'branch') {
    return branchLevelLabel ?? levelLabels?.scene ?? 'branch';
  }
  return levelLabels?.[levelKind] ?? levelKind;
}

export function getLevelLabelsFromPreset(
  preset: FormatPreset | null | undefined,
): LevelLabels | null {
  return preset?.levelLabels ?? null;
}

export function formatChineseProjectPath(projectPath: string, separator = '/'): string {
  return projectPath
    .split(/[\\/]+/)
    .filter((segment) => segment.length > 0)
    .join(separator);
}

export function splitChinesePathSegments(projectPath: string): string[] {
  return formatChineseProjectPath(projectPath)
    .split('/')
    .filter((segment) => segment.length > 0);
}

export function getProjectDirectoryTitle(projectPath: string): string {
  const segments = splitChinesePathSegments(projectPath);
  return segments.at(-1) ?? '';
}

export function wouldCreateCycle(
  nodes: readonly StructureNode[],
  draggedNodeId: string,
  targetParentNodeId: string | null,
): boolean {
  if (targetParentNodeId === null) {
    return false;
  }
  if (targetParentNodeId === draggedNodeId) {
    return true;
  }
  const nodeById = new Map(nodes.map((node) => [node.nodeId, node]));
  const visitedNodeIds = new Set<string>([draggedNodeId]);
  let cursorNodeId: string | null = targetParentNodeId;
  while (cursorNodeId !== null && !visitedNodeIds.has(cursorNodeId)) {
    const cursorNode = nodeById.get(cursorNodeId);
    if (!cursorNode) {
      return false;
    }
    visitedNodeIds.add(cursorNodeId);
    cursorNodeId = cursorNode.parentNodeId;
  }
  return cursorNodeId !== null;
}

export function filterNodesByStatus(
  nodes: readonly StructureNode[],
  selectedStatuses: readonly NodeStatus[],
): StructureNode[] {
  if (selectedStatuses.length === 0) {
    return [...nodes];
  }
  const statusSet = new Set(selectedStatuses);
  const visibleNodeIds = new Set(
    nodes.filter((node) => statusSet.has(node.status)).map((node) => node.nodeId),
  );
  // 命中节点的祖先一并保留，否则结构树会断链，无法看出命中项所在层级。
  const nodeById = new Map(nodes.map((node) => [node.nodeId, node]));
  for (const node of nodes) {
    if (!visibleNodeIds.has(node.nodeId)) {
      continue;
    }
    let parentNodeId = node.parentNodeId;
    while (parentNodeId !== null && !visibleNodeIds.has(parentNodeId)) {
      visibleNodeIds.add(parentNodeId);
      parentNodeId = nodeById.get(parentNodeId)?.parentNodeId ?? null;
    }
  }
  return nodes.filter((node) => visibleNodeIds.has(node.nodeId));
}

export function getDescendantNodeIds(
  nodes: readonly StructureNode[],
  rootNodeId: string,
): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.parentNodeId === null) {
      continue;
    }
    const siblingIds = childrenByParent.get(node.parentNodeId) ?? [];
    siblingIds.push(node.nodeId);
    childrenByParent.set(node.parentNodeId, siblingIds);
  }
  const descendantIds = new Set<string>();
  const pendingNodeIds = [rootNodeId];
  while (pendingNodeIds.length > 0) {
    const currentNodeId = pendingNodeIds.pop();
    if (currentNodeId === undefined) {
      continue;
    }
    for (const childNodeId of childrenByParent.get(currentNodeId) ?? []) {
      if (!descendantIds.has(childNodeId)) {
        descendantIds.add(childNodeId);
        pendingNodeIds.push(childNodeId);
      }
    }
  }
  return descendantIds;
}

export type DropPosition = 'before' | 'after' | 'inside';

export interface DropTarget {
  readonly targetNodeId: string;
  readonly position: DropPosition;
}

export interface ResolvedDropTarget {
  readonly parentNodeId: string | null;
  readonly anchorNodeId: string | null;
  readonly position: 'before' | 'after';
}

export function resolveDropTarget(
  nodes: readonly StructureNode[],
  draggedNodeId: string,
  dropTarget: DropTarget,
): ResolvedDropTarget | null {
  const targetNode = nodes.find((node) => node.nodeId === dropTarget.targetNodeId);
  if (!targetNode || targetNode.nodeId === draggedNodeId) {
    return null;
  }
  if (dropTarget.position === 'inside') {
    if (wouldCreateCycle(nodes, draggedNodeId, targetNode.nodeId)) {
      return null;
    }
    return { parentNodeId: targetNode.nodeId, anchorNodeId: null, position: 'after' };
  }
  if (wouldCreateCycle(nodes, draggedNodeId, targetNode.parentNodeId)) {
    return null;
  }
  return {
    parentNodeId: targetNode.parentNodeId,
    anchorNodeId: targetNode.nodeId,
    position: dropTarget.position,
  };
}

export interface SmartViewDefinition {
  readonly viewId: string;
  readonly label: string;
  readonly statuses: readonly NodeStatus[];
  readonly tags: readonly string[];
}

export function matchesSmartView(
  node: StructureNode,
  smartView: SmartViewDefinition,
): boolean {
  const statusMatched = smartView.statuses.length === 0 || smartView.statuses.includes(node.status);
  const tagsMatched =
    smartView.tags.length === 0 || smartView.tags.some((tag) => node.tags.includes(tag));
  return statusMatched && tagsMatched;
}

export function filterNodesBySmartView(
  nodes: readonly StructureNode[],
  smartView: SmartViewDefinition,
): StructureNode[] {
  const directMatches = nodes.filter((node) => matchesSmartView(node, smartView));
  const nodeById = new Map(nodes.map((node) => [node.nodeId, node]));
  const visibleNodeIds = new Set(directMatches.map((node) => node.nodeId));
  for (const node of directMatches) {
    let parentNodeId = node.parentNodeId;
    while (parentNodeId !== null && !visibleNodeIds.has(parentNodeId)) {
      visibleNodeIds.add(parentNodeId);
      parentNodeId = nodeById.get(parentNodeId)?.parentNodeId ?? null;
    }
  }
  return nodes.filter((node) => visibleNodeIds.has(node.nodeId));
}
