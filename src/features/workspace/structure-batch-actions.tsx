import { useState } from "react";
import { NODE_STATUS_LABELS, NODE_STATUS_ORDER, getStatusColor, getStatusLabel } from "./structure-helpers";
import type { NodeStatus, StructureNode } from "../../core/workspace/project-model";
import type { DualViewSortMode, StoryTimeResolutionContext } from "../../core/workspace/dual-view";
import {
  applyBatchStatus,
  buildDualViewComparison,
  clearNodeSelection,
  duplicateSelectedNodes,
  listStatusFilteredNodes,
  selectAllVisibleNodes,
  toggleNodeSelection,
  type DualViewComparison,
} from "./structure-batch-actions-ui";

export interface StructureBatchActionCallbacks {
  readonly onBatchUpdateNodes?: (nodes: readonly StructureNode[], changedNodeIds: readonly string[]) => void;
  readonly onDuplicateNodes?: (nodes: readonly StructureNode[], copiedNodeIds: readonly string[]) => void;
  readonly onSelectNodes?: (selectedNodeIds: readonly string[]) => void;
}

export type StructureBatchActionMode = "tree-options" | "standalone";

export interface StructureBatchActionsProps extends StructureBatchActionCallbacks {
  readonly nodes: readonly StructureNode[];
  readonly storyTimeContext: StoryTimeResolutionContext;
  readonly initialSelectedNodeIds?: readonly string[];
  readonly mode?: StructureBatchActionMode;
  readonly defaultExpanded?: boolean;
}

export function StructureBatchActions({
  nodes,
  storyTimeContext,
  initialSelectedNodeIds = [],
  mode = "standalone",
  defaultExpanded = false,
  onBatchUpdateNodes,
  onDuplicateNodes,
  onSelectNodes,
}: StructureBatchActionsProps) {
  const [selectedNodeIds, setSelectedNodeIds] = useState<readonly string[]>(initialSelectedNodeIds);
  const [targetStatus, setTargetStatus] = useState<NodeStatus>("revising");
  const [dualViewMode, setDualViewMode] = useState<DualViewSortMode>("narrative");
  const [showDualView, setShowDualView] = useState(false);
  const [showOptions, setShowOptions] = useState(defaultExpanded);
  const [feedback, setFeedback] = useState<string | null>(null);

  const orderedNodes = [...nodes].sort((left, right) => left.narrativeOrder - right.narrativeOrder);
  const selectedSet = new Set(selectedNodeIds);
  const comparison: DualViewComparison = buildDualViewComparison(orderedNodes, dualViewMode, storyTimeContext);

  const updateSelection = (nextSelectedNodeIds: readonly string[]) => {
    setSelectedNodeIds(nextSelectedNodeIds);
    onSelectNodes?.(nextSelectedNodeIds);
  };

  const handleBatchStatus = () => {
    const result = applyBatchStatus(orderedNodes, selectedNodeIds, targetStatus);
    if (result.changedNodeIds.length === 0) {
      setFeedback("所选单元已处于目标状态");
      return;
    }
    onBatchUpdateNodes?.(result.updatedNodes, result.changedNodeIds);
    setFeedback("批量状态流转已提交，正文真源未改动");
  };

  const handleBatchDuplicate = () => {
    const result = duplicateSelectedNodes(orderedNodes, selectedNodeIds);
    if (!result.ok) {
      setFeedback("批量复制失败：所选单元不存在或父节点不合法");
      return;
    }
    onDuplicateNodes?.(result.nodes, result.copiedNodeIds);
    setFeedback(null);
  };

  // 选项区模式只保留结构树入口与渐进披露开关，完整批操作待展开后再渲染。
  if (mode === "tree-options") {
    return (
      <section className="structure-tree__batch" aria-label="结构树批操作选项">
        <div className="structure-tree__actions">
          <button
            type="button"
            aria-pressed={showOptions}
            onClick={() => setShowOptions((previous) => !previous)}
          >
            {showOptions ? "收起批操作" : "批操作"}
          </button>
          <span className="structure-tree__tags">
            已选 <span className="xi-numeric">{selectedNodeIds.length}</span> / <span className="xi-numeric">{orderedNodes.length}</span>
          </span>
        </div>
        {showOptions && (
          <div className="structure-tree__batch-content">
            <div className="structure-tree__actions">
              <button type="button" onClick={() => updateSelection(selectAllVisibleNodes(orderedNodes))}>
                全选
              </button>
              <button
                type="button"
                disabled={selectedNodeIds.length === 0}
                onClick={() => updateSelection(clearNodeSelection())}
              >
                清空选择
              </button>
              <button type="button" onClick={() => setShowDualView((previous) => !previous)}>
                {showDualView ? "收起双轴对照" : "双轴对照"}
              </button>
            </div>
            <div className="structure-tree__batch-list">
              {orderedNodes.map((node) => (
                <label className="structure-tree__batch-row" key={node.nodeId}>
                  <input
                    type="checkbox"
                    checked={selectedSet.has(node.nodeId)}
                    onChange={() => updateSelection(toggleNodeSelection(selectedNodeIds, node.nodeId))}
                  />
                  <span className="structure-tree__level">{NODE_STATUS_LABELS[node.status]}</span>
                  <span
                    className="structure-tree__status"
                    style={{ backgroundColor: getStatusColor(node.status) }}
                    title={getStatusLabel(node.status)}
                  >
                    <span className="xi-numeric">{node.narrativeOrder}</span>
                  </span>
                  <span>{node.displayTitle}</span>
                </label>
              ))}
            </div>
            <div className="structure-tree__actions">
              <label>
                目标状态
                <select
                  value={targetStatus}
                  onChange={(event) => setTargetStatus(event.target.value as NodeStatus)}
                >
                  {NODE_STATUS_ORDER.map((status) => (
                    <option key={status} value={status}>
                      {NODE_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={selectedNodeIds.length === 0 || onBatchUpdateNodes === undefined}
                onClick={handleBatchStatus}
              >
                批量流转状态
              </button>
              <button
                type="button"
                disabled={selectedNodeIds.length === 0 || onDuplicateNodes === undefined}
                onClick={handleBatchDuplicate}
              >
                批量复制（新 UUIDv7）
              </button>
            </div>
            {feedback !== null && <p className="structure-tree__tags">{feedback}</p>}
            {showDualView && (
              <div className="structure-tree__batch-list">
                <p className="structure-tree__tags">
                  倒叙 <span className="xi-numeric">{comparison.flashbackCount}</span> 处
                </p>
                {comparison.rows.map((row) => {
                  const displacement = comparison.displacements.find(
                    (entry) => entry.nodeId === row.node.nodeId,
                  );
                  return (
                    <p className="structure-tree__batch-row" key={`dual-${row.node.nodeId}`}>
                      {row.node.displayTitle} · 文档序{" "}
                      <span className="xi-numeric">{row.narrativeOrder}</span> · 故事时序{" "}
                      <span className="xi-numeric">{row.storyTimeOrder ?? "未定"}</span> · 偏移{" "}
                      <span className="xi-numeric">{displacement?.orderDelta ?? "未定"}</span>
                    </p>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="interaction-pane" aria-label="结构树批操作与双轴对照">
      <header className="interaction-pane__header">
        <h3>结构树批操作</h3>
        <span className="interaction-pane__hint">
          批量流转与复制均经回调提交，不直接改动正文真源
        </span>
      </header>

      <div className="interaction-pane__section">
        <h4>多选单元（已选 <span className="xi-numeric">{selectedNodeIds.length}</span> / <span className="xi-numeric">{orderedNodes.length}</span>）</h4>
        <div className="interaction-pane__actions">
          <button type="button" onClick={() => updateSelection(selectAllVisibleNodes(orderedNodes))}>
            全选
          </button>
          <button type="button" disabled={selectedNodeIds.length === 0} onClick={() => updateSelection(clearNodeSelection())}>
            清空选择
          </button>
          <button type="button" onClick={() => setShowDualView((previous) => !previous)}>
            {showDualView ? "收起双轴对照" : "展开双轴对照"}
          </button>
        </div>
        <ul className="review-queue-pane__list">
          {orderedNodes.map((node) => (
            <li key={node.nodeId}>
              <label>
                <input
                  type="checkbox"
                  checked={selectedSet.has(node.nodeId)}
                  onChange={() => updateSelection(toggleNodeSelection(selectedNodeIds, node.nodeId))}
                />
                <span>
                  <span className="xi-numeric">{node.narrativeOrder}</span> · {node.displayTitle} ·{" "}
                  {NODE_STATUS_LABELS[node.status]}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>

      <div className="interaction-pane__section">
        <h4>批量操作</h4>
        <label>
          目标状态
          <select value={targetStatus} onChange={(event) => setTargetStatus(event.target.value as NodeStatus)}>
            {NODE_STATUS_ORDER.map((status) => (
              <option key={status} value={status}>
                {NODE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <div className="interaction-pane__actions">
          <button
            type="button"
            disabled={selectedNodeIds.length === 0}
            onClick={handleBatchStatus}
          >
            批量流转状态
          </button>
          <button
            type="button"
            disabled={selectedNodeIds.length === 0}
            onClick={handleBatchDuplicate}
          >
            批量复制（新稳定 ID）
          </button>
        </div>
      </div>

      {feedback !== null && <p className="interaction-pane__hint">{feedback}</p>}

      {showDualView && (
        <div className="interaction-pane__section">
          <h4>文档序与故事时序对照</h4>
          <p className="interaction-pane__hint">
            倒叙 <span className="xi-numeric">{comparison.flashbackCount}</span> 处 · 偏移条目{" "}
            <span className="xi-numeric">{comparison.displacements.filter((entry) => entry.orderDelta !== null && entry.orderDelta !== 0).length}</span>
          </p>
          <label>
            排序依据
            <select value={dualViewMode} onChange={(event) => setDualViewMode(event.target.value as DualViewSortMode)}>
              <option value="narrative">文档序</option>
              <option value="story-time">故事时序</option>
            </select>
          </label>
          <ul className="review-queue-pane__list">
            {comparison.rows.map((row) => {
              const displacement = comparison.displacements.find((entry) => entry.nodeId === row.node.nodeId);
              return (
                <li key={row.node.nodeId}>
                  <span className="xi-numeric">{row.node.displayTitle}</span> · 文档序{" "}
                  <span className="xi-numeric">{row.narrativeOrder}</span> · 故事时序{" "}
                  <span className="xi-numeric">{row.storyTimeOrder ?? "未定"}</span> · 偏移{" "}
                  <span className="xi-numeric">{displacement?.orderDelta ?? "未定"}</span>
                  {row.isFlashback === true && " · 倒叙"}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

export { listStatusFilteredNodes };
