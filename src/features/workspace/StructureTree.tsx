import { useMemo, useState } from 'react';
import type { LevelLabels } from '../../core/manuscript/format-preset';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import {
  filterNodesBySmartView,
  filterNodesByStatus,
  getLevelDisplayName,
  getStatusColor,
  getStatusLabel,
  resolveDropTarget,
  type DropPosition,
  type ResolvedDropTarget,
  type SmartViewDefinition,
} from './structure-helpers';
import './structure-tree.css';

export interface StructureTreeActions {
  readonly onSelectNode: (nodeId: string) => void;
  readonly onMoveNode: (draggedNodeId: string, target: ResolvedDropTarget) => void;
  readonly onSplitNode: (nodeId: string) => void;
  readonly onMergeWithNext: (nodeId: string) => void;
  readonly onPromoteNode: (nodeId: string) => void;
  readonly onDemoteNode: (nodeId: string) => void;
}

export interface StructureTreeProps {
  readonly nodes: readonly StructureNode[];
  readonly levelLabels: LevelLabels | null;
  readonly branchLevelLabel?: string;
  readonly selectedNodeId?: string | null;
  readonly statusFilter?: readonly NodeStatus[];
  readonly smartView?: SmartViewDefinition | null;
  readonly actions: StructureTreeActions;
  readonly disabled?: boolean;
}

interface DropIndicator {
  readonly nodeId: string;
  readonly position: DropPosition;
}

interface TreeNodeEntry {
  readonly node: StructureNode;
  readonly childNodes: readonly TreeNodeEntry[];
  readonly hasNextSibling: boolean;
  readonly hasPreviousSibling: boolean;
}

function buildTreeEntries(nodes: readonly StructureNode[]): TreeNodeEntry[] {
  const sortedNodes = [...nodes].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.nodeId.localeCompare(right.nodeId)
      : left.narrativeOrder - right.narrativeOrder,
  );
  const nodeIds = new Set(sortedNodes.map((node) => node.nodeId));
  const childrenByParent = new Map<string | null, StructureNode[]>();
  for (const node of sortedNodes) {
    const parentKey = node.parentNodeId !== null && nodeIds.has(node.parentNodeId)
      ? node.parentNodeId
      : null;
    const siblingNodes = childrenByParent.get(parentKey) ?? [];
    siblingNodes.push(node);
    childrenByParent.set(parentKey, siblingNodes);
  }

  function toEntries(siblingNodes: readonly StructureNode[]): TreeNodeEntry[] {
    return siblingNodes.map((node, index) => ({
      node,
      childNodes: toEntries(childrenByParent.get(node.nodeId) ?? []),
      hasNextSibling: index < siblingNodes.length - 1,
      hasPreviousSibling: index > 0,
    }));
  }

  return toEntries(childrenByParent.get(null) ?? []);
}

function canContainChildren(node: StructureNode): boolean {
  return node.levelKind !== 'scene';
}

export function StructureTree({
  nodes,
  levelLabels,
  branchLevelLabel,
  selectedNodeId = null,
  statusFilter = [],
  smartView = null,
  actions,
  disabled = false,
}: StructureTreeProps) {
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<readonly string[]>([]);
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);

  const visibleNodes = useMemo(() => {
    const statusFiltered = filterNodesByStatus(nodes, statusFilter);
    return smartView === null ? statusFiltered : filterNodesBySmartView(statusFiltered, smartView);
  }, [nodes, statusFilter, smartView]);

  const treeEntries = useMemo(() => buildTreeEntries(visibleNodes), [visibleNodes]);
  const collapsedSet = new Set(collapsedNodeIds);

  const toggleCollapsed = (nodeId: string) => {
    setCollapsedNodeIds((previous) =>
      previous.includes(nodeId)
        ? previous.filter((candidate) => candidate !== nodeId)
        : [...previous, nodeId],
    );
  };

  const computeDropPosition = (node: StructureNode, clientY: number, boundingRect: DOMRect): DropPosition => {
    const relativeY = (clientY - boundingRect.top) / Math.max(boundingRect.height, 1);
    if (relativeY < 0.25) {
      return 'before';
    }
    if (relativeY > 0.75) {
      return 'after';
    }
    return canContainChildren(node) ? 'inside' : 'after';
  };

  const renderEntry = (entry: TreeNodeEntry): React.ReactNode => {
    const { node, childNodes, hasNextSibling, hasPreviousSibling } = entry;
    const isCollapsed = collapsedSet.has(node.nodeId);
    const hasChildren = childNodes.length > 0;
    const levelDisplayName = getLevelDisplayName(node.levelKind, levelLabels, branchLevelLabel);
    const statusColor = getStatusColor(node.status);
    const isSelected = selectedNodeId === node.nodeId;
    const isDragging = draggedNodeId === node.nodeId;
    const isDropHighlighted = dropIndicator?.nodeId === node.nodeId;
    const dropClass = isDropHighlighted ? ` structure-tree__row--drop-${dropIndicator.position}` : '';

    return (
      <li className="structure-tree__item" key={node.nodeId}>
        <div
          className={`structure-tree__row${isSelected ? ' structure-tree__row--selected' : ''}${isDragging ? ' structure-tree__row--dragging' : ''}${dropClass}`}
          draggable={!disabled}
          aria-selected={isSelected}
          data-node-id={node.nodeId}
          data-level-kind={node.levelKind}
          onDragStart={(dragEvent) => {
            if (disabled) return;
            setDraggedNodeId(node.nodeId);
            dragEvent.dataTransfer.setData('text/plain', node.nodeId);
            dragEvent.dataTransfer.effectAllowed = 'move';
          }}
          onDragEnd={() => {
            setDraggedNodeId(null);
            setDropIndicator(null);
          }}
          onDragOver={(dragEvent) => {
            if (disabled || draggedNodeId === null) return;
            const position = computeDropPosition(node, dragEvent.clientY, dragEvent.currentTarget.getBoundingClientRect());
            const resolved = resolveDropTarget(nodes, draggedNodeId, {
              targetNodeId: node.nodeId,
              position,
            });
            if (resolved === null) {
              setDropIndicator(null);
              dragEvent.dataTransfer.dropEffect = 'none';
              return;
            }
            dragEvent.preventDefault();
            dragEvent.dataTransfer.dropEffect = 'move';
            setDropIndicator({ nodeId: node.nodeId, position });
          }}
          onDragLeave={(dragEvent) => {
            if (!dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)) {
              setDropIndicator((previous) => (previous?.nodeId === node.nodeId ? null : previous));
            }
          }}
          onDrop={(dragEvent) => {
            dragEvent.preventDefault();
            const sourceNodeId = dragEvent.dataTransfer.getData('text/plain') || draggedNodeId;
            setDraggedNodeId(null);
            setDropIndicator(null);
            if (disabled || sourceNodeId === null || sourceNodeId === '') return;
            const position = computeDropPosition(node, dragEvent.clientY, dragEvent.currentTarget.getBoundingClientRect());
            const resolved = resolveDropTarget(nodes, sourceNodeId, {
              targetNodeId: node.nodeId,
              position,
            });
            if (resolved !== null) {
              actions.onMoveNode(sourceNodeId, resolved);
            }
          }}
        >
          <button
            type="button"
            className="structure-tree__toggle"
            aria-label={isCollapsed ? '展开下级单元' : '折叠下级单元'}
            disabled={!hasChildren}
            onClick={() => toggleCollapsed(node.nodeId)}
          >
            {hasChildren ? (isCollapsed ? '▸' : '▾') : '·'}
          </button>
          <span className="structure-tree__level">{levelDisplayName}</span>
          <button
            type="button"
            className="structure-tree__title"
            onClick={() => actions.onSelectNode(node.nodeId)}
          >
            {node.displayTitle}
          </button>
          <span
            className="structure-tree__status"
            style={{ backgroundColor: statusColor }}
            title={getStatusLabel(node.status)}
          >
            {getStatusLabel(node.status)}
          </span>
          {node.tags.length > 0 && (
            <span className="structure-tree__tags">{node.tags.join('、')}</span>
          )}
          <span className="structure-tree__actions">
            <button
              type="button"
              disabled={disabled}
              title="拆分单元"
              onClick={() => actions.onSplitNode(node.nodeId)}
            >
              拆分
            </button>
            <button
              type="button"
              disabled={disabled || !hasNextSibling}
              title="与下一同级单元合并"
              onClick={() => actions.onMergeWithNext(node.nodeId)}
            >
              合并
            </button>
            <button
              type="button"
              disabled={disabled || !hasPreviousSibling}
              title="升级层级"
              onClick={() => actions.onPromoteNode(node.nodeId)}
            >
              升级
            </button>
            <button
              type="button"
              disabled={disabled || !hasPreviousSibling}
              title="降级层级"
              onClick={() => actions.onDemoteNode(node.nodeId)}
            >
              降级
            </button>
          </span>
        </div>
        {hasChildren && !isCollapsed && (
          <ul className="structure-tree__children" role="group">
            {childNodes.map(renderEntry)}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section className="structure-tree" aria-label="结构树">
      {treeEntries.length === 0 ? (
        <p className="structure-tree__empty">当前筛选条件下没有单元</p>
      ) : (
        <ul className="structure-tree__root" role="tree">
          {treeEntries.map(renderEntry)}
        </ul>
      )}
    </section>
  );
}
