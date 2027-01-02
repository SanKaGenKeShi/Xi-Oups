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
import {
  MAX_GRAPH_NODES,
  buildPaginationEntries,
  pageRangesFromEntries,
  type VisualPaginationEntry,
  type VisualPageRange,
} from './graph-data-adapter';
import './visualization.css';
import '@xyflow/react/dist/style.css';
import { createDerivationCache } from './derivation-cache';

export type SettingEntityKind =
  | 'location'
  | 'faction'
  | 'item'
  | 'character'
  | 'term'
  | 'worldRule';

export interface SettingNetworkEntity {
  readonly entityId: string;
  readonly displayName: string;
  readonly kind: SettingEntityKind;
}

export interface SettingNetworkReference {
  readonly referenceId: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationLabel: string;
}

export interface SettingNetworkNodeData extends Record<string, unknown> {
  label: string;
  kindLabel: string;
  kind: SettingEntityKind;
}

export interface SettingNetworkLayout {
  readonly nodes: Node<SettingNetworkNodeData, 'setting'>[];
  readonly edges: Edge[];
  readonly truncatedNodes: number;
  readonly truncatedEdges: number;
}

const ENTITY_KIND_LABELS: Readonly<Record<SettingEntityKind, string>> = {
  location: '地点卡',
  faction: '势力卡',
  item: '物品卡',
  character: '角色卡',
  term: '术语卡',
  worldRule: '世界观规则',
};

const NODE_WIDTH = 156;
const NODE_HEIGHT = 44;
const COLUMNS = 5;
const HORIZONTAL_GAP = 64;
const VERTICAL_GAP = 42;

/** 按引用两端实体构网；未知 ID 不生成悬空节点或边，保证图可直接交由 ReactFlow 渲染。 */
export const buildSettingNetworkLayout = createDerivationCache(
  (
    entities: readonly SettingNetworkEntity[],
    references: readonly SettingNetworkReference[],
    maxNodes: number = MAX_GRAPH_NODES,
  ): SettingNetworkLayout => {
    const limit = Math.max(1, Math.floor(maxNodes));
    const uniqueEntities = [...new Map(entities.map((entity) => [entity.entityId, entity])).values()];
    const visibleEntities = uniqueEntities.slice(0, limit);
    const visibleIds = new Set(visibleEntities.map((entity) => entity.entityId));
    const nodes: Node<SettingNetworkNodeData, 'setting'>[] = visibleEntities.map((entity, index) => ({
      id: entity.entityId,
      type: 'setting',
      data: {
        label: entity.displayName,
        kindLabel: ENTITY_KIND_LABELS[entity.kind],
        kind: entity.kind,
      },
      position: {
        x: (index % COLUMNS) * (NODE_WIDTH + HORIZONTAL_GAP),
        y: Math.floor(index / COLUMNS) * (NODE_HEIGHT + VERTICAL_GAP),
      },
      memoized: true,
    }));

    const seenPairs = new Set<string>();
    const edges: Edge[] = [];
    let truncatedEdges = 0;
    for (const reference of references) {
      if (!visibleIds.has(reference.sourceEntityId) || !visibleIds.has(reference.targetEntityId)) {
        continue;
      }
      const pairKey = `${reference.sourceEntityId}\u0000${reference.relationLabel}\u0000${reference.targetEntityId}`;
      if (seenPairs.has(pairKey)) {
        truncatedEdges += 1;
        continue;
      }
      seenPairs.add(pairKey);
      edges.push({
        id: reference.referenceId,
        source: reference.sourceEntityId,
        target: reference.targetEntityId,
        type: 'default',
        label: reference.relationLabel,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
        labelStyle: { fill: '#475569' },
        labelBgStyle: { fill: '#ffffff', fillOpacity: 0.88 },
        labelBgPadding: [4, 2] as [number, number],
      });
    }

    return {
      nodes,
      edges,
      truncatedNodes: Math.max(0, uniqueEntities.length - limit),
      truncatedEdges,
    };
  },
);

export interface SettingNetworkGraphProps {
  readonly entities: readonly SettingNetworkEntity[];
  readonly references: readonly SettingNetworkReference[];
  readonly maxNodes?: number;
  readonly showMiniMap?: boolean;
  readonly onSelectEntity?: (entityId: string) => void;
}

const SettingNode = memo(function SettingNode({
  data,
  selected,
}: {
  data: SettingNetworkNodeData;
  selected: boolean;
}) {
  return (
    <div
      className={`xi-character-node${selected ? ' xi-character-node--isolated' : ''}`}
      data-setting-kind={data.kind}
      title={`${data.label}（${data.kindLabel}）`}
    >
      <span className="xi-character-node__name">{data.label}</span>
      <span className="interaction-pane__badge">{data.kindLabel}</span>
    </div>
  );
});

const nodeTypes = { setting: SettingNode };

const SettingNetworkCanvas = memo(function SettingNetworkCanvas({
  entities,
  references,
  maxNodes,
  showMiniMap = false,
  onSelectEntity,
}: SettingNetworkGraphProps) {
  const [miniMapEnabled, setMiniMapEnabled] = useState(showMiniMap);
  const layout = useMemo(
    () => buildSettingNetworkLayout(entities, references, maxNodes),
    [entities, references, maxNodes],
  );
  const countsByKind = useMemo(() => {
    const counts: Record<SettingEntityKind, number> = {
      location: 0,
      faction: 0,
      item: 0,
      character: 0,
      term: 0,
      worldRule: 0,
    };
    for (const node of layout.nodes) {
      counts[node.data.kind] += 1;
    }
    return counts;
  }, [layout.nodes]);

  return (
    <div className="xi-relationship-graph" aria-label="设定关联网络">
      <div className="xi-visualization-toolbar">
        <span className="xi-visualization-toolbar__summary">
          实体 <span className="xi-numeric">{layout.nodes.length}</span> · 引用{' '}
          <span className="xi-numeric">{layout.edges.length}</span> · 地点{' '}
          <span className="xi-numeric">{countsByKind.location}</span> · 势力{' '}
          <span className="xi-numeric">{countsByKind.faction}</span> · 物品{' '}
          <span className="xi-numeric">{countsByKind.item}</span> · 角色卡{' '}
          <span className="xi-numeric">{countsByKind.character}</span> · 术语{' '}
          <span className="xi-numeric">{countsByKind.term}</span> · 规则{' '}
          <span className="xi-numeric">{countsByKind.worldRule}</span>
        </span>
        <label className="xi-visualization-toolbar__field xi-visualization-toolbar__checkbox">
          <input
            type="checkbox"
            checked={miniMapEnabled}
            onChange={() => setMiniMapEnabled(!miniMapEnabled)}
          />
          显示缩略图
        </label>
      </div>
      <div className="xi-relationship-graph__canvas">
        <ReactFlow
          nodes={layout.nodes}
          edges={layout.edges}
          nodeTypes={nodeTypes}
          onlyRenderVisibleElements
          nodesDraggable={false}
          fitView
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_clickEvent, node) => onSelectEntity?.(node.id)}
        >
          <Background />
          <Controls />
          {miniMapEnabled && <MiniMap pannable zoomable nodeColor="#cbd5e1" />}
        </ReactFlow>
      </div>
      {(layout.truncatedNodes > 0 || layout.truncatedEdges > 0) && (
        <p className="xi-visualization-notice">
          已达节点上限，另有 <span className="xi-numeric">{layout.truncatedNodes}</span> 个实体与{' '}
          <span className="xi-numeric">{layout.truncatedEdges}</span> 条重复引用未显示。
        </p>
      )}
    </div>
  );
});

export const SettingNetworkGraph = memo(function SettingNetworkGraph(
  props: SettingNetworkGraphProps,
) {
  return (
    <ReactFlowProvider>
      <SettingNetworkCanvas {...props} />
    </ReactFlowProvider>
  );
});

export const settingNetworkPaginationEntries = createDerivationCache(
  (
    entities: readonly SettingNetworkEntity[],
    actLabels: ReadonlyMap<string, string> = new Map(),
  ): VisualPaginationEntry[] =>
    buildPaginationEntries(
      entities.map((entity) => ({
        eventId: entity.entityId,
        title: entity.displayName,
        narrativeOrder: 0,
        actId: entity.entityId,
        sequenceId: entity.entityId,
      })),
      actLabels,
      new Map(entities.map((entity) => [entity.entityId, entity.displayName])),
    ),
);

export const settingNetworkPageRanges = createDerivationCache(
  (
    entities: readonly SettingNetworkEntity[],
    actLabels: ReadonlyMap<string, string> = new Map(),
  ): VisualPageRange[] =>
    pageRangesFromEntries(settingNetworkPaginationEntries(entities, actLabels)),
);
