import type { CharacterCard } from '../../core/character/character-card';
import type { KeymapBindingView } from '../editor';
import { SettingNetworkGraph } from '../visualization/setting-network-graph';
import {
  AppearanceMatrixHeatmap,
  CharacterRelationshipGraph,
  DualAxisTimeline,
  PacingCurveChart,
  type AppearanceMatrixCell,
  type CharacterGraphNodeInput,
  type CharacterRelationInput,
  type TimelineEventInput,
} from '../visualization';
import { StructureHealthPanel } from '../visualization/statistics-charts';
import type {
  ShellVisualizationData,
  VisualizationTab,
} from './shell-navigation';

const visualizationTabs: ReadonlyArray<{ id: VisualizationTab; label: string }> = [
  { id: 'none', label: '收起可视化' },
  { id: 'graph', label: '角色关系图' },
  { id: 'timeline', label: '双轴时间线' },
  { id: 'appearance', label: '出场矩阵' },
  { id: 'pacing', label: '节奏曲线' },
  { id: 'setting-network', label: '设定关系网' },
];

export function defaultKeymapBindings(): readonly KeymapBindingView[] {
  return [
    { commandId: 'save-scene', label: '保存当前场景', hotkey: 'Mod+S', enabled: true },
    { commandId: 'focus-mode', label: '专注模式', hotkey: 'Mod+Shift+F', enabled: true },
    { commandId: 'insert-mention', label: '插入角色指称', hotkey: 'Mod+@', enabled: true },
  ];
}

export interface VisualizationStripProps {
  readonly activeTab: VisualizationTab;
  readonly onTabChange: (tab: VisualizationTab) => void;
  readonly visualizationData?: ShellVisualizationData;
  readonly defaultCharacters: readonly CharacterCard[];
  readonly defaultRelations: readonly CharacterRelationInput[];
  readonly defaultTimelineEvents: readonly TimelineEventInput[];
}

export function VisualizationStrip({
  activeTab,
  onTabChange,
  visualizationData,
  defaultCharacters,
  defaultRelations,
  defaultTimelineEvents,
}: VisualizationStripProps) {
  return (
    <section className="app-shell__visualization" aria-label="结构可视化">
      <nav className="app-shell__sub-tabs" role="tablist" aria-label="可视化视图">
        {visualizationTabs.map((tab) => (
          <button
            className="app-shell__sub-tab"
            type="button"
            role="tab"
            key={tab.id}
            aria-selected={activeTab === tab.id}
            onClick={() => onTabChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      {activeTab === 'graph' && (
        <CharacterRelationshipGraph
          characters={visualizationData?.graphCharacters ?? characterGraphInputs(defaultCharacters)}
          relations={visualizationData?.graphRelations ?? defaultRelations}
          onDisplayModeChange={visualizationData?.onGraphDisplayModeChange}
          onPageChange={visualizationData?.onPageChange}
        />
      )}
      {activeTab === 'timeline' && (
        visualizationData?.timeline === undefined
          ? (
            <DualAxisTimeline
              events={visualizationData?.timelineEvents ?? defaultTimelineEvents}
              onPageChange={visualizationData?.onPageChange}
              onEventSelect={visualizationData?.onEventSelect}
            />
          )
          : <DualAxisTimeline {...visualizationData.timeline} />
      )}
      {activeTab === 'appearance' && (
        <AppearanceMatrixHeatmap
          cells={visualizationData?.appearanceCells ?? derivedAppearanceCells(defaultTimelineEvents)}
        />
      )}
      {activeTab === 'pacing' && <PacingCurveChart points={visualizationData?.pacingPoints ?? []} />}
      {activeTab === 'setting-network' && (
        <SettingNetworkGraph
          entities={visualizationData?.settingNetworkEntities ?? []}
          references={visualizationData?.settingNetworkReferences ?? []}
          maxNodes={visualizationData?.settingNetworkMaxNodes}
          showMiniMap={visualizationData?.settingNetworkShowMiniMap}
          onSelectEntity={visualizationData?.onSelectSettingEntity}
        />
      )}
      {visualizationData?.structureHealth !== undefined && (
        <StructureHealthPanel {...visualizationData.structureHealth} />
      )}
    </section>
  );
}

function characterGraphInputs(
  cards: readonly CharacterCard[],
): readonly CharacterGraphNodeInput[] {
  return cards.map((card) => ({
    characterId: card.id,
    canonicalName: card.canonicalName,
    importance: card.identityLayer.importance,
  }));
}

function derivedAppearanceCells(
  events: readonly TimelineEventInput[],
): readonly AppearanceMatrixCell[] {
  const seen = new Map<string, AppearanceMatrixCell>();
  for (const event of events) {
    const viewpointId = event.viewpointCharacterId;
    if (viewpointId === null || viewpointId === undefined) {
      continue;
    }
    const key = `${viewpointId}:${event.actId ?? ''}`;
    const existing = seen.get(key);
    seen.set(key, {
      characterName: viewpointId,
      chapterLabel: event.title,
      appearances: (existing?.appearances ?? 0) + 1,
    });
  }
  return [...seen.values()];
}
