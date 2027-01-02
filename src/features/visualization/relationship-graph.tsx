import { memo, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from '@xyflow/react';
import './visualization.css';
import '@xyflow/react/dist/style.css';
import { createDerivationCache } from './derivation-cache';
import {
  adaptRelationshipGraph,
  buildPaginationEntries,
  pageRangesFromEntries,
  type CharacterGraphNodeInput,
  type CharacterRelationInput,
  type RelationDisplayMode,
  type VisualPaginationEntry,
  type VisualPageRange,
} from './graph-data-adapter';

const NODE_WIDTH = 156;
const NODE_HEIGHT = 44;
const COLUMNS = 6;
const HORIZONTAL_GAP = 64;
const VERTICAL_GAP = 42;

interface CharacterNodeData extends Record<string, unknown> {
  label: string;
  importance: string;
  isolated: boolean;
}

interface CharacterEdgeData extends Record<string, unknown> {
  label: string;
  markedAsCyclic: boolean;
}

type CharacterFlowNode = Node<CharacterNodeData, 'character'>;
type CharacterFlowEdge = Edge<CharacterEdgeData>;

const CharacterNode = memo(function CharacterNode({ data }: { data: CharacterNodeData }) {
  return (
    <div
      className={`xi-character-node${data.isolated ? ' xi-character-node--isolated' : ''}`}
      title={`${data.label}（${data.importance}${data.isolated ? '，孤立节点' : ''}）`}
    >
      <span className="xi-character-node__name">{data.label}</span>
      {data.isolated && <span className="xi-character-node__badge">孤立</span>}
    </div>
  );
});

const nodeTypes = { character: CharacterNode };

export interface CharacterRelationshipGraphProps {
  characters: readonly CharacterGraphNodeInput[];
  relations: readonly CharacterRelationInput[];
  paginationEntries?: readonly VisualPaginationEntry[];
  actId?: string | null;
  sequenceId?: string | null;
  displayMode?: RelationDisplayMode;
  showMiniMap?: boolean;
  maxNodes?: number;
  onDisplayModeChange?: (displayMode: RelationDisplayMode) => void;
  onPageChange?: (page: { actId: string | null; sequenceId: string | null }) => void;
}

const createLayoutedGraph = createDerivationCache(
  (
    nodes: readonly { id: string; label: string; importance: string; isolated: boolean }[],
    edges: readonly {
      id: string;
      source: string;
      target: string;
      label: string;
      strokeWidth: number;
      color: string;
      markedAsCyclic: boolean;
    }[],
  ): { flowNodes: CharacterFlowNode[]; flowEdges: CharacterFlowEdge[] } => {
    const flowNodes: CharacterFlowNode[] = nodes.map((node, index) => ({
      id: node.id,
      type: 'character',
      data: {
        label: node.label,
        importance: node.importance,
        isolated: node.isolated,
      },
      position: {
        x: (index % COLUMNS) * (NODE_WIDTH + HORIZONTAL_GAP),
        y: Math.floor(index / COLUMNS) * (NODE_HEIGHT + VERTICAL_GAP),
      },
      memoized: true,
    }));

    const flowEdges: CharacterFlowEdge[] = edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'default',
      label: edge.label,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: edge.color,
        width: 16,
        height: 16,
      },
      style: {
        stroke: edge.color,
        strokeWidth: edge.strokeWidth,
        strokeDasharray: edge.markedAsCyclic ? '6 4' : undefined,
      },
      labelStyle: { fill: '#475569' },
      labelBgStyle: { fill: '#ffffff', fillOpacity: 0.88 },
      labelBgPadding: [4, 2] as [number, number],
      data: {
        label: edge.label,
        markedAsCyclic: edge.markedAsCyclic,
      },
    }));

    return { flowNodes, flowEdges };
  },
);

const relationshipPaginationEntries = createDerivationCache(
  (
    characters: readonly CharacterGraphNodeInput[],
    relations: readonly CharacterRelationInput[],
  ): VisualPaginationEntry[] =>
    buildPaginationEntries([
      ...characters.map((character) => ({
        eventId: character.characterId,
        title: character.canonicalName,
        narrativeOrder: 0,
        actId: character.actId,
        sequenceId: character.sequenceId,
      })),
      ...relations.map((relation) => ({
        eventId: relation.relationId,
        title: '',
        narrativeOrder: 0,
        actId: relation.startActId,
        sequenceId: relation.startSequenceId,
      })),
    ]),
);

interface RelationshipGraphCanvasProps extends CharacterRelationshipGraphProps {
  pageOptions: readonly VisualPageRange[];
}

const RelationshipGraphCanvas = memo(function RelationshipGraphCanvas({
  characters,
  relations,
  actId,
  sequenceId,
  displayMode = 'true',
  showMiniMap = true,
  maxNodes,
  onDisplayModeChange,
  onPageChange,
  pageOptions,
}: RelationshipGraphCanvasProps) {
  const [miniMapEnabled, setMiniMapEnabled] = useState(showMiniMap);
  const miniMapVisible = onDisplayModeChange === undefined ? showMiniMap : miniMapEnabled;

  const graphData = useMemo(
    () => adaptRelationshipGraph(characters, relations, { actId, sequenceId, displayMode, maxNodes }),
    [characters, relations, actId, sequenceId, displayMode, maxNodes],
  );

  const { flowNodes, flowEdges } = useMemo(
    () => createLayoutedGraph(graphData.nodes, graphData.edges),
    [graphData.nodes, graphData.edges],
  );

  const selectedPageId = `${graphData.page.actId ?? 'none'}:${graphData.page.sequenceId ?? 'all'}`;

  return (
    <div className="xi-relationship-graph">
      <div className="xi-visualization-toolbar">
        <label className="xi-visualization-toolbar__field">
          卷/幕分页
          <select
            value={selectedPageId}
            onChange={(changeEvent) => {
              const selected = pageOptions.find((option) => option.pageId === changeEvent.target.value);
              if (selected) {
                onPageChange?.({ actId: selected.actId, sequenceId: selected.sequenceId });
              }
            }}
          >
            {pageOptions.length === 0 && <option value={selectedPageId}>全部角色</option>}
            {pageOptions.map((option) => (
              <option key={option.pageId} value={option.pageId}>
                {option.pageLabel}
              </option>
            ))}
          </select>
        </label>
        <label className="xi-visualization-toolbar__field">
          态度口径
          <select
            value={displayMode}
            onChange={(changeEvent) => {
              onDisplayModeChange?.(changeEvent.target.value as RelationDisplayMode);
            }}
            disabled={onDisplayModeChange === undefined}
          >
            <option value="true">真实态度</option>
            <option value="public">公开态度</option>
          </select>
        </label>
        <label className="xi-visualization-toolbar__field xi-visualization-toolbar__checkbox">
          <input
            type="checkbox"
            checked={miniMapVisible}
            onChange={() => {
              setMiniMapEnabled(!miniMapVisible);
            }}
          />
          显示缩略图
        </label>
        <span className="xi-visualization-toolbar__summary">
          当前页：{graphData.page.pageLabel} · 角色 <span className="xi-numeric">{graphData.nodes.length}</span> · 有向关系 <span className="xi-numeric">{graphData.edges.length}</span>
          {graphData.cyclicRelationIds.length > 0 && (
            <> · 环状关系 <span className="xi-numeric">{graphData.cyclicRelationIds.length}</span></>
          )}
        </span>
      </div>

      <div className="xi-relationship-graph__canvas">
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          onlyRenderVisibleElements
          nodesDraggable={false}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
          {miniMapVisible && <MiniMap pannable zoomable nodeColor="#cbd5e1" />}
        </ReactFlow>
      </div>
      {(graphData.truncatedNodes > 0 || graphData.truncatedEdges > 0) && (
        <p className="xi-visualization-notice">
          已达单页节点上限，另有 <span className="xi-numeric">{graphData.truncatedNodes}</span> 个角色与 <span className="xi-numeric">{graphData.truncatedEdges}</span> 条重复关系未显示，请缩小分页范围。
        </p>
      )}
    </div>
  );
});

export const CharacterRelationshipGraph = memo(function CharacterRelationshipGraph(
  props: CharacterRelationshipGraphProps,
) {
  const pageOptions = useMemo(
    () =>
      pageRangesFromEntries(
        props.paginationEntries ?? relationshipPaginationEntries(props.characters, props.relations),
      ),
    [props.paginationEntries, props.characters, props.relations],
  );
  return (
    <ReactFlowProvider>
      <RelationshipGraphCanvas {...props} pageOptions={pageOptions} />
    </ReactFlowProvider>
  );
});
