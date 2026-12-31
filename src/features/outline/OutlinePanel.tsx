import { useState } from 'react';
import type { ForeshadowEntry } from '../../core/outline/foreshadow-tracker';
import type { ActBlueprint, SceneCard } from '../../core/outline/scene-card';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import { NODE_STATUS_LABELS, NODE_STATUS_ORDER, getStatusColor } from '../workspace/structure-helpers';
import { ForeshadowBoard } from './ForeshadowBoard';
import { SceneCardEditor, type CharacterOption } from './SceneCardEditor';
import { findNodeTitleById } from './outline-helpers';
import './outline-ui.css';

export type OutlineViewMode = 'scene-card' | 'blueprint' | 'foreshadow';
export type OutlineCardViewMode = 'wall' | 'board' | 'list';

export interface OutlinePanelProps {
  readonly nodes: readonly StructureNode[];
  readonly selectedNodeId: string | null;
  readonly sceneCard: SceneCard | null;
  readonly blueprints: readonly ActBlueprint[];
  readonly foreshadows: readonly ForeshadowEntry[];
  readonly characterOptions: readonly CharacterOption[];
  readonly maxNarrativePositions: number;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onSceneCardChange: (updatedCard: SceneCard) => void;
  readonly onExpandToManuscript: (card: SceneCard) => void;
  readonly onBlueprintChange?: (updatedBlueprint: ActBlueprint) => void;
  readonly onCreateBlueprint?: (blueprint: ActBlueprint) => void;
  readonly onCreateForeshadow?: (entry: ForeshadowEntry) => void;
  readonly onUpdateForeshadow?: (entry: ForeshadowEntry) => void;
  readonly onDeleteForeshadow?: (foreshadowId: string) => void;
  readonly overdueWarnings?: readonly string[];
  readonly onChangeViewMode?: (viewMode: OutlineViewMode, cardViewMode: OutlineCardViewMode) => void;
  readonly onReorderNodes?: (draggedNodeId: string, targetNodeId: string) => void;
  readonly onChangeNodeStatus?: (nodeId: string, status: NodeStatus) => void;
  readonly disabled?: boolean;
}

const CARD_VIEW_LABELS: Readonly<Record<OutlineCardViewMode, string>> = {
  wall: '卡片墙',
  board: '看板',
  list: '列表',
};

export function OutlinePanel({
  nodes,
  selectedNodeId,
  sceneCard,
  blueprints,
  foreshadows,
  characterOptions,
  maxNarrativePositions,
  onSelectNode,
  onSceneCardChange,
  onExpandToManuscript,
  onBlueprintChange,
  onCreateBlueprint,
  onCreateForeshadow,
  onUpdateForeshadow,
  onDeleteForeshadow,
  overdueWarnings,
  onChangeViewMode,
  onReorderNodes,
  onChangeNodeStatus,
  disabled = false,
}: OutlinePanelProps) {
  const [viewMode, setViewMode] = useState<OutlineViewMode>('scene-card');
  const [cardViewMode, setCardViewMode] = useState<OutlineCardViewMode>('wall');
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [dropTargetNodeId, setDropTargetNodeId] = useState<string | null>(null);

  const selectViewMode = (nextViewMode: OutlineViewMode) => {
    setViewMode(nextViewMode);
    onChangeViewMode?.(nextViewMode, cardViewMode);
  };

  const selectCardViewMode = (nextCardViewMode: OutlineCardViewMode) => {
    setCardViewMode(nextCardViewMode);
    onChangeViewMode?.(viewMode, nextCardViewMode);
  };

  const sortedNodes = [...nodes].sort((left, right) => left.narrativeOrder - right.narrativeOrder);
  const selectedNode = sortedNodes.find((node) => node.nodeId === selectedNodeId) ?? null;
  const currentNarrativeOrder =
    selectedNode?.narrativeOrder ??
    Math.max(0, ...sortedNodes.map((node) => node.narrativeOrder));
  const activeBlueprints = blueprints.filter(
    (blueprint) =>
      selectedNode === null ||
      selectedNode.levelKind !== 'act' ||
      blueprint.nodeId === selectedNode.nodeId,
  );

  const renderSceneCardTile = (node: StructureNode) => {
    const isSelected = node.nodeId === selectedNodeId;
    const isDraggable = onReorderNodes !== undefined && !disabled;
    return (
      <article
        className={`outline-panel__card${isSelected ? ' outline-panel__card--selected' : ''}${dropTargetNodeId === node.nodeId ? ' outline-panel__card--drop' : ''}`}
        key={node.nodeId}
        draggable={isDraggable}
        data-node-id={node.nodeId}
        data-status={node.status}
        onDragStart={(dragEvent) => {
          if (!isDraggable) return;
          setDraggedNodeId(node.nodeId);
          dragEvent.dataTransfer.setData('text/plain', node.nodeId);
          dragEvent.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDraggedNodeId(null);
          setDropTargetNodeId(null);
        }}
        onDragOver={(dragEvent) => {
          if (!isDraggable || draggedNodeId === null || draggedNodeId === node.nodeId) return;
          dragEvent.preventDefault();
          dragEvent.dataTransfer.dropEffect = 'move';
          setDropTargetNodeId(node.nodeId);
        }}
        onDragLeave={(dragEvent) => {
          if (!dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)) {
            setDropTargetNodeId((previous) => (previous === node.nodeId ? null : previous));
          }
        }}
        onDrop={(dragEvent) => {
          dragEvent.preventDefault();
          const sourceNodeId = dragEvent.dataTransfer.getData('text/plain') || draggedNodeId;
          setDraggedNodeId(null);
          setDropTargetNodeId(null);
          if (isDraggable && sourceNodeId !== null && sourceNodeId !== '' && sourceNodeId !== node.nodeId) {
            onReorderNodes?.(sourceNodeId, node.nodeId);
          }
        }}
      >
        <header className="outline-panel__card-header">
          <button type="button" onClick={() => onSelectNode(node.nodeId)}>
            {node.displayTitle}
          </button>
          <span
            className="structure-tree__status"
            style={{ backgroundColor: getStatusColor(node.status) }}
          >
            {NODE_STATUS_LABELS[node.status]}
          </span>
        </header>
        <p className="outline-pane__hint xi-numeric">叙事顺序 {node.narrativeOrder}</p>
        {node.summary !== '' && <p>{node.summary}</p>}
        {onChangeNodeStatus !== undefined && !disabled && (
          <select
            aria-label={`${node.displayTitle}状态`}
            value={node.status}
            onChange={(changeEvent) =>
              onChangeNodeStatus?.(node.nodeId, changeEvent.target.value as NodeStatus)
            }
          >
            {NODE_STATUS_ORDER.map((status) => (
              <option key={status} value={status}>
                {NODE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        )}
      </article>
    );
  };

  const renderCardViews = () => {
    if (cardViewMode === 'board') {
      return (
        <div className="foreshadow-board__columns" aria-label="状态看板">
          {NODE_STATUS_ORDER.map((status) => {
            const statusNodes = sortedNodes.filter((node) => node.status === status);
            return (
              <section className="foreshadow-board__column" key={status}>
                <h4>
                  <span
                    className="structure-tree__status"
                    style={{ backgroundColor: getStatusColor(status) }}
                  >
                    {NODE_STATUS_LABELS[status]}
                  </span>
                  <span className="xi-numeric"> {statusNodes.length}</span>
                </h4>
                {statusNodes.map(renderSceneCardTile)}
              </section>
            );
          })}
        </div>
      );
    }
    if (cardViewMode === 'list') {
      return (
        <ul className="foreshadow-board__list" aria-label="场景列表">
          {sortedNodes.map((node) => (
            <li key={node.nodeId}>{renderSceneCardTile(node)}</li>
          ))}
        </ul>
      );
    }
    return (
      <div className="foreshadow-board__columns" aria-label="卡片墙">
        {sortedNodes.map(renderSceneCardTile)}
      </div>
    );
  };

  return (
    <section className="feature-panel outline-panel" aria-label="大纲与规划">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">大纲与规划</h2>
        <p className="feature-panel__scope">F4 大纲与规划</p>
      </header>

      <nav className="outline-pane__tab-bar" aria-label="大纲视图">
        <button
          type="button"
          aria-pressed={viewMode === 'scene-card'}
          onClick={() => selectViewMode('scene-card')}
        >
          场景卡
        </button>
        <button
          type="button"
          aria-pressed={viewMode === 'blueprint'}
          onClick={() => selectViewMode('blueprint')}
        >
          卷/幕蓝图
        </button>
        <button
          type="button"
          aria-pressed={viewMode === 'foreshadow'}
          onClick={() => selectViewMode('foreshadow')}
        >
          伏笔追踪
        </button>
      </nav>

      {viewMode === 'scene-card' && (
        <>
          <div className="outline-pane__tab-bar" aria-label="大纲三视图">
            {(['wall', 'board', 'list'] as const).map((cardView) => (
              <button
                key={cardView}
                type="button"
                aria-pressed={cardViewMode === cardView}
                onClick={() => selectCardViewMode(cardView)}
              >
                {CARD_VIEW_LABELS[cardView]}
              </button>
            ))}
          </div>
          <div className="outline-pane__section" aria-label="场景卡三视图">
            {renderCardViews()}
          </div>
          <SceneCardEditor
            card={sceneCard}
            sceneNode={selectedNode}
            characterOptions={characterOptions}
            onChange={onSceneCardChange}
            onExpandToManuscript={onExpandToManuscript}
            disabled={disabled}
          />
        </>
      )}

      {viewMode === 'blueprint' && (
        <div className="outline-pane outline-pane__section">
          <header className="outline-pane__header">
            <h3>卷/幕蓝图</h3>
            <span className="outline-pane__hint">宏观核心冲突、起止、高潮与字数目标</span>
          </header>
          {onCreateBlueprint !== undefined && !disabled && (
            <div className="outline-pane__actions">
              <button
                type="button"
                onClick={() =>
                  onCreateBlueprint({
                    blueprintId: '',
                    nodeId: selectedNode?.nodeId ?? '',
                    coreConflict: '',
                    startNodeId: null,
                    endNodeId: null,
                    climaxNodeId: null,
                    targetWordCount: 0,
                    segmentSummary: '',
                  })
                }
              >
                新建蓝图
              </button>
            </div>
          )}
          {activeBlueprints.length === 0 ? (
            <p className="outline-pane__hint">暂无卷/幕蓝图</p>
          ) : (
            <div className="foreshadow-board__columns">
              {activeBlueprints.map((blueprint) => (
                <article className="outline-panel__blueprint" key={blueprint.blueprintId}>
                  <h4>{findNodeTitleById(nodes, blueprint.nodeId)}</h4>
                  <p>核心冲突：{blueprint.coreConflict || '未设定'}</p>
                  <div className="outline-panel__blueprint-fields">
                    <p>起始：{findNodeTitleById(nodes, blueprint.startNodeId)}</p>
                    <p>结束：{findNodeTitleById(nodes, blueprint.endNodeId)}</p>
                    <p>高潮：{findNodeTitleById(nodes, blueprint.climaxNodeId)}</p>
                    <p className="xi-numeric">字数目标：{blueprint.targetWordCount}</p>
                  </div>
                  {blueprint.segmentSummary !== '' && (
                    <p className="outline-pane__hint">{blueprint.segmentSummary}</p>
                  )}
                  {onBlueprintChange !== undefined && !disabled && (
                    <div className="outline-pane__actions">
                      <button
                        type="button"
                        onClick={() =>
                          onBlueprintChange({
                            ...blueprint,
                            targetWordCount: blueprint.targetWordCount + 1000,
                          })
                        }
                      >
                        调整字数目标
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {viewMode === 'foreshadow' && (
        <ForeshadowBoard
          entries={foreshadows}
          nodes={nodes}
          currentNarrativeOrder={currentNarrativeOrder}
          maxNarrativePositions={maxNarrativePositions}
          onSelectAnchorNode={onSelectNode}
          onCreateForeshadow={onCreateForeshadow}
          onUpdateForeshadow={onUpdateForeshadow}
          onDeleteForeshadow={onDeleteForeshadow}
          overdueWarnings={overdueWarnings}
          disabled={disabled}
        />
      )}
    </section>
  );
}
