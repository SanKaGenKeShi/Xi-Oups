import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { DecorationSet } from '@codemirror/view';
import type { AutomationRule } from '../../core/ai/automation-rule';
import type { PromptTemplate } from '../../core/ai/prompt-template';
import type { CharacterCard } from '../../core/character/character-card';
import type { RelationConflict } from '../../core/character/relation-conflicts';
import type { RelationshipChangeEvent } from '../../core/character/relation-events';
import type { StateEvent, StateEventStream } from '../../core/character/state-event-stream';
import type { ContextSegment, ContextSnapshot } from '../../core/context/context-snapshot';
import type { PartialAcceptance, SuggestionBlock } from '../../core/diff/suggestion-block';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import type { ContextPresetSettings } from '../ai/context-preset-ui';
import type { DraftRecoveryCandidatePayload } from './draft-recovery-types';
import type { StoryTimeKey } from '../../core/storytime/story-time-key';
import type { StoryTimeResolutionContext } from '../../core/workspace/dual-view';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import { useWorkspaceStore, type WorkspaceStore } from '../app-state/workspace-store';
import type { PanelCollapsed, PanelVisibility, SaveStatus as StoreSaveStatus, ThemeName } from '../app-state/store-types';
import { AiAssistantPanel, AutomationRulePanel, ContextPreviewPane, PromptTemplatePanel } from '../ai';
import { CardImportExportPanel } from '../characters/CardImportExportPanel';
import { CharacterCardPanel, RelationConflictNotice } from '../characters';
import type { CharacterCardChange } from '../characters/CharacterCardEditor';
import { EditorPanel } from '../editor';
import type { EditorAppearanceSettings, MentionEntry } from '../editor-infra';
import type { ViewpointViolation } from '../editor-infra/viewpoint-diagnostics';
import type { SceneTextInput } from '../../core/manuscript/screenplay-duration';
import type { EditorWritingMode, KeymapBindingView } from '../editor/editor-ui';
import { ExportPanel } from '../export';
import { HistoryPanel } from '../history';
import type { SnapshotListItem } from '../history/snapshot-ui';
import { AnnotationEditorPane } from '../interaction/annotation-editor';
import { DialoguePolishReview, ReviewQueuePane, type ReviewQueueItem } from '../interaction';
import { OutlineGenerationPanel } from '../outline/OutlineGenerationPanel';
import { OutlinePanel } from '../outline';
import { PlotLinePanel } from '../outline/PlotLinePanel';
import { ReviewPanel, ReviewReportPane, type IssueLocationPayload } from '../review';
import { CustomFormatEditor, SettingsPanel } from '../settings';
import { StatsPanel } from '../stats';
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
import { SettingNetworkGraph } from '../visualization/setting-network-graph';
import { StructureHealthPanel } from '../visualization/statistics-charts';
import { StructureBatchActions } from '../workspace/structure-batch-actions';
import { WorkspacePanel, type WorkspaceProjectOption } from '../workspace';
import type { StructureTreeActions } from '../workspace/StructureTree';
import type { SmartViewDefinition } from '../workspace/structure-helpers';
import { ItemCardPanel, WorldPanel } from '../world';
import { TermCardPanel } from '../world/TermCardPanel';
import { FactionCardPanel } from '../world/FactionCardPanel';
import { LocationCardPanel } from '../world/LocationCardPanel';
import {
  DEFAULT_AVAILABLE_MODELS,
  DEFAULT_CHARACTER_CARDS,
  DEFAULT_FORMAT_PRESET,
  DEFAULT_STATE_EVENTS,
  DEFAULT_TASK_SLOTS,
} from './default-shell-data';
import {
  DEFAULT_SHELL_DAILY_GOAL_WORDS,
  DEFAULT_SHELL_EDITOR_PAPER,
  DEFAULT_SHELL_EXPORT_FORMAT,
  DEFAULT_SHELL_EXPORT_LAYOUT,
  DEFAULT_SHELL_WORD_COUNTS,
} from './shell-defaults';
import {
  SHELL_VIEWS,
  characterNamesByIdFromCards,
  characterOptionsFromCards,
  relationshipInputsFromCards,
  sceneTimelineEntriesFromNodes,
  timelineInputsFromNodes,
  type CharacterCardTab,
  type OutlineSubTab,
  type ReviewTab,
  type SettingsTab,
  type ShellExportData,
  type ShellHistoryData,
  type ShellOutlineData,
  type ShellReviewData,
  type ShellSettingsData,
  type ShellStatsData,
  type ShellViewId,
  type ShellVisualizationData,
  type ShellWorldData,
  type VisualizationTab,
  type WorldCardTab,
} from './shell-navigation';
import './AppShell.css';

export type SaveStatus = StoreSaveStatus;
export type ThemeMode = ThemeName;
export type SidebarTab = 'context' | 'characters' | 'ai';
export type {
  CharacterCardTab,
  OutlineSubTab,
  SettingsTab,
  ReviewTab,
  ShellExportData,
  ShellHistoryData,
  ShellOutlineData,
  ShellReviewData,
  ShellSettingsData,
  ShellStatsData,
  ShellViewId,
  ShellVisualizationData,
  ShellWorldData,
  VisualizationTab,
  WorldCardTab,
};

export interface AppShellProps {
  projectTitle?: string;
  currentSceneTitle?: string;
  saveStatus?: SaveStatus;
  themeMode?: ThemeMode;
  structure?: ReactNode;
  editor?: ReactNode;
  sidebar?: ReactNode;
  readonly projects?: readonly WorkspaceProjectOption[];
  readonly currentProjectId?: string | null;
  readonly formatPresets?: readonly FormatPreset[];
  readonly nodes?: readonly StructureNode[];
  readonly selectedNodeId?: string | null;
  readonly smartViews?: readonly SmartViewDefinition[];
  readonly structureActions?: StructureTreeActions;
  readonly onSelectProject?: (projectId: string) => void;
  readonly onStatusFilterChange?: (statuses: readonly NodeStatus[]) => void;
  readonly sceneText?: string;
  readonly writingMode?: EditorWritingMode;
  readonly onSceneTextChange?: (sceneText: string) => void;
  readonly onWritingModeChange?: (mode: EditorWritingMode) => void;
  readonly onFormatPresetChange?: (presetId: string) => void;
  readonly onFocusModeChange?: (enabled: boolean) => void;
  readonly onComparisonToggle?: (enabled: boolean) => void;
  readonly onSaveRequested?: () => void;
  readonly characterCards?: readonly CharacterCard[];
  readonly stateEvents?: StateEventStream;
  readonly selectedCharacterId?: string | null;
  readonly onSelectCharacter?: (characterId: string) => void;
  readonly onUpdateCard?: (characterId: string, change: CharacterCardChange) => void;
  readonly onAddStateEvent?: (event: StateEvent) => void;
  readonly onDeleteStateEvent?: (eventId: string) => void;
  readonly relationEvents?: readonly RelationshipChangeEvent[];
  readonly relationConflicts?: readonly RelationConflict[];
  readonly characterNamesById?: Readonly<Record<string, string>>;
  readonly onAddRelationEvent?: (event: RelationshipChangeEvent) => void;
  readonly onDeleteRelationEvent?: (eventId: string) => void;
  readonly onAutonomyLevelChange?: (level: AutonomyLevel) => void;
  readonly onShutdownAi?: (next: { readonly level: AutonomyLevel; readonly panels: PanelVisibility }) => void;
  readonly onModelChange?: (slotId: string, modelId: string) => void;
  readonly onRunSlot?: (slotId: string) => void;
  readonly onToggleContextSegment?: (segmentId: string, included: boolean) => void;
  readonly onAddManualContextSegment?: (segment: ContextSegment) => void;
  readonly onSaveContextPreset?: (presetName: string) => void;
  readonly savedContextPresets?: readonly string[];
  readonly contextPresetSettings?: ContextPresetSettings;
  readonly onSelectContextPreset?: (presetName: string | null) => void;
  readonly contextSnapshot?: ContextSnapshot;
  readonly availableModels?: readonly string[];
  readonly activeSuggestion?: SuggestionBlock;
  readonly onAcceptSuggestion?: (suggestion: SuggestionBlock, acceptedText: string) => void;
  readonly onRejectSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onPartialAcceptSuggestion?: (
    suggestion: SuggestionBlock,
    acceptance: PartialAcceptance,
  ) => void;
  readonly onCancelAiOperation?: () => void;
  readonly workspaceStore?: WorkspaceStore;
  readonly initialView?: ShellViewId;
  readonly onViewChange?: (view: ShellViewId) => void;
  readonly outline?: ShellOutlineData;
  readonly world?: ShellWorldData;
  readonly review?: ShellReviewData;
  readonly history?: ShellHistoryData;
  readonly stats?: ShellStatsData;
  readonly export?: ShellExportData;
  readonly settings?: ShellSettingsData;
  readonly visualization?: ShellVisualizationData;
  readonly viewContent?: Partial<Record<ShellViewId, ReactNode>>;
  readonly mentionEntries?: readonly MentionEntry[];
  readonly searchRangeDecorations?: DecorationSet;
  readonly viewpointViolations?: readonly ViewpointViolation[];
  readonly scriptSceneInputs?: readonly SceneTextInput[];
  readonly editorAppearance?: EditorAppearanceSettings;
  readonly onSaveStructure?: (nodes: readonly StructureNode[]) => void | Promise<void>;
  readonly onReorderDuplicateLocations?: () => void;
  readonly onListSnapshots?: (sceneId: string) => readonly SnapshotListItem[] | Promise<readonly SnapshotListItem[]>;
  readonly onRestoreSnapshot?: (snapshotId: string) => void | Promise<void>;
  readonly onDeleteScene?: (nodeId: string) => void | Promise<void>;
  readonly onLocateIssue?: (location: IssueLocationPayload) => void;
  readonly globalRenameTexts?: readonly { readonly label: string; readonly text: string }[];
  readonly onRequestGlobalRename?: (characterId: string, nextCanonicalName: string) => void;
  readonly onRequestGlobalRenameWithAlias?: (
    characterId: string,
    nextCanonicalName: string,
    includeOldNameAsAlias: boolean,
  ) => void;
  readonly onCreateFromTemplate?: (
    templateKind: import('../characters/character-card-hub').CharacterTemplateKind,
    displayName: string,
  ) => void;
  readonly onDeriveCharacter?: (sourceCharacterId: string, displayName: string) => void;
  readonly appearanceRowsByCharacter?: Readonly<
    Record<string, readonly import('../characters/character-card-hub').CharacterAppearanceRow[]>
  >;
  readonly pomodoroEnabled?: boolean;
  readonly typewriterScrollEnabled?: boolean;
  readonly paragraphFadeEnabled?: boolean;
  readonly comparisonSourceText?: string;
  readonly promptTemplates?: readonly PromptTemplate[];
  readonly selectedPromptTemplateId?: string | null;
  readonly onSelectPromptTemplate?: (templateId: string) => void;
  readonly onSavePromptTemplate?: (template: PromptTemplate) => void;
  readonly onRenderPromptPreview?: (systemPrompt: string, delimiter: string | null) => void;
  readonly automationRules?: readonly AutomationRule[];
  readonly onToggleAutomationRule?: (ruleId: string, enabled: boolean) => void;
  readonly onSaveAutomationRule?: (rule: AutomationRule) => void;
  readonly cardImportExportItems?: readonly {
    readonly kind: import('../characters/card-import-export').CardKind;
    readonly card: import('../characters/card-import-export').AnyCard;
  }[];
  readonly onImportCards?: (
    cards: readonly {
      readonly kind: import('../characters/card-import-export').CardKind;
      readonly card: import('../characters/card-import-export').AnyCard;
    }[],
  ) => void;
  readonly onExportCards?: (
    documents: readonly { readonly format: 'json' | 'markdown'; readonly text: string }[],
  ) => void;
  readonly settingNetworkEntities?: readonly import('../visualization/setting-network-graph').SettingNetworkEntity[];
  readonly settingNetworkReferences?: readonly import('../visualization/setting-network-graph').SettingNetworkReference[];
  readonly settingNetworkMaxNodes?: number;
  readonly settingNetworkShowMiniMap?: boolean;
  readonly onSelectSettingEntity?: (entityId: string) => void;
  readonly leftCollapsed?: boolean;
  readonly rightCollapsed?: boolean;
  readonly onTogglePanelCollapsed?: (side: keyof PanelCollapsed, collapsed: boolean) => void;
  readonly draftRecoveryNotice?: string | null;
  readonly draftRecoveryCandidates?: readonly DraftRecoveryCandidatePayload[];
  readonly onInspectDraftRecovery?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onClearDraftMarker?: (candidate: DraftRecoveryCandidatePayload) => void;
  readonly onRestoreDraftSnapshot?: (candidate: DraftRecoveryCandidatePayload) => void;
}

const saveStatusLabels: Record<SaveStatus, string> = {
  saved: '已保存',
  saving: '保存中',
  unsaved: '未保存',
  error: '保存失败',
};

const draftRecoveryStatusLabels: Record<DraftRecoveryCandidatePayload['status'], string> = {
  unchanged: '正文与标记一致',
  modified: '正文已改动',
  missing: '正文文件缺失',
  conflict: '标记或哈希冲突',
};

const sidebarTabs: ReadonlyArray<{ id: SidebarTab; label: string }> = [
  { id: 'context', label: '上下文' },
  { id: 'characters', label: '角色卡' },
  { id: 'ai', label: 'AI' },
];

const characterCardTabs: ReadonlyArray<{ id: CharacterCardTab; label: string }> = [
  { id: 'card', label: '卡面分层' },
  { id: 'import-export', label: '导入导出' },
];

const outlineSubTabs: ReadonlyArray<{ id: OutlineSubTab; label: string }> = [
  { id: 'outline', label: '大纲与场景卡' },
  { id: 'plot-lines', label: '情节线' },
  { id: 'generation', label: '分步生成' },
];

const worldCardTabs: ReadonlyArray<{ id: WorldCardTab; label: string }> = [
  { id: 'overview', label: '设定库' },
  { id: 'items', label: '物品卡' },
  { id: 'locations', label: '地点卡' },
  { id: 'factions', label: '组织/势力卡' },
  { id: 'terms', label: '术语卡' },
  { id: 'network', label: '设定关系网' },
];

const reviewTabs: ReadonlyArray<{ id: ReviewTab; label: string }> = [
  { id: 'consistency', label: '一致性问题' },
  { id: 'queue', label: '待确认队列' },
  { id: 'report', label: '综合审稿报告' },
  { id: 'dialogue', label: '对白打磨审阅' },
  { id: 'annotations', label: '行内批注' },
];

const settingsTabs: ReadonlyArray<{ id: SettingsTab; label: string }> = [
  { id: 'settings', label: '偏好与凭据' },
  { id: 'prompts', label: '提示词模板' },
  { id: 'automation', label: '自动化规则' },
  { id: 'custom-format', label: '自定义格式' },
];

const visualizationTabs: ReadonlyArray<{ id: VisualizationTab; label: string }> = [
  { id: 'none', label: '收起可视化' },
  { id: 'graph', label: '角色关系图' },
  { id: 'timeline', label: '双轴时间线' },
  { id: 'appearance', label: '出场矩阵' },
  { id: 'pacing', label: '节奏曲线' },
  { id: 'setting-network', label: '设定关系网' },
];

const noopStructureActions: StructureTreeActions = {
  onSelectNode: () => {},
  onMoveNode: () => {},
  onSplitNode: () => {},
  onMergeWithNext: () => {},
  onPromoteNode: () => {},
  onDemoteNode: () => {},
};

export function AppShell({
  projectTitle = '未命名作品',
  currentSceneTitle = '未选择场景',
  saveStatus,
  themeMode,
  structure,
  editor,
  sidebar,
  projects = [],
  currentProjectId = null,
  formatPresets = [DEFAULT_FORMAT_PRESET],
  nodes = [],
  selectedNodeId = null,
  smartViews = [],
  structureActions = noopStructureActions,
  onSelectProject,
  onStatusFilterChange,
  sceneText = '',
  writingMode = 'prose',
  onSceneTextChange,
  onWritingModeChange,
  onFormatPresetChange,
  onFocusModeChange,
  onComparisonToggle,
  onSaveRequested,
  characterCards = DEFAULT_CHARACTER_CARDS,
  stateEvents = DEFAULT_STATE_EVENTS,
  selectedCharacterId = null,
  onSelectCharacter,
  onUpdateCard,
  onAddStateEvent,
  onDeleteStateEvent,
  relationEvents,
  relationConflicts = [],
  characterNamesById: characterNamesByIdProp,
  onAddRelationEvent,
  onDeleteRelationEvent,
  onAutonomyLevelChange,
  onShutdownAi,
  onModelChange,
  onRunSlot,
  onToggleContextSegment,
  onAddManualContextSegment,
  onSaveContextPreset,
  savedContextPresets,
  contextPresetSettings,
  onSelectContextPreset,
  contextSnapshot,
  availableModels = DEFAULT_AVAILABLE_MODELS,
  activeSuggestion,
  onAcceptSuggestion,
  onRejectSuggestion,
  onPartialAcceptSuggestion,
  onCancelAiOperation,
  workspaceStore = useWorkspaceStore(),
  initialView = 'writing',
  onViewChange,
  outline,
  world,
  review,
  history,
  stats,
  export: exportData,
  settings,
  visualization,
  viewContent,
  mentionEntries,
  searchRangeDecorations,
  viewpointViolations,
  scriptSceneInputs,
  editorAppearance,
  onSaveStructure,
  onReorderDuplicateLocations,
  onListSnapshots,
  onRestoreSnapshot,
  onDeleteScene,
  onLocateIssue,
  globalRenameTexts,
  onRequestGlobalRename,
  onRequestGlobalRenameWithAlias,
  onCreateFromTemplate,
  onDeriveCharacter,
  appearanceRowsByCharacter,
  pomodoroEnabled,
  typewriterScrollEnabled,
  paragraphFadeEnabled,
  comparisonSourceText,
  cardImportExportItems,
  onImportCards,
  onExportCards,
  draftRecoveryNotice,
  draftRecoveryCandidates = [],
  onInspectDraftRecovery,
  onClearDraftMarker,
  onRestoreDraftSnapshot,
  leftCollapsed = workspaceStore.panelCollapsed.left,
  rightCollapsed = workspaceStore.panelCollapsed.right,
  onTogglePanelCollapsed,
}: AppShellProps) {
  // 结构持久化与快照读取由调用方持有真源；AppShell 只透传回调，不缓存第二份结构或快照列表。
  void onListSnapshots;
  void onDeleteScene;
  const storyTimeContext: StoryTimeResolutionContext = {
    keyById: new Map<string, StoryTimeKey>(
      nodes
        .filter((node) => node.storyTimeKey !== null && typeof node.storyTimeKey !== 'string')
        .map((node) => [node.nodeId, node.storyTimeKey as StoryTimeKey]),
    ),
    anchorTicksById: new Map(),
  };
  const handleBatchSaveStructure = (updatedNodes: readonly StructureNode[]) => {
    void onSaveStructure?.(updatedNodes);
  };
  const isLeftCollapsed = leftCollapsed;
  const isRightCollapsed = rightCollapsed;
  const [activeTheme, setActiveTheme] = useState<ThemeMode>(themeMode ?? workspaceStore.themeName);
  const [activeView, setActiveView] = useState<ShellViewId>(initialView);
  const [activeSidebarTab, setActiveSidebarTab] = useState<SidebarTab>('characters');
  const [activeCharacterCardTab, setActiveCharacterCardTab] = useState<CharacterCardTab>('card');
  const [activeOutlineSubTab, setActiveOutlineSubTab] = useState<OutlineSubTab>('outline');
  const [activeWorldTab, setActiveWorldTab] = useState<WorldCardTab>('overview');
  const [activeReviewTab, setActiveReviewTab] = useState<ReviewTab>('consistency');
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('settings');
  const [activeVisualizationTab, setActiveVisualizationTab] = useState<VisualizationTab>('none');
  const [activeWritingMode, setActiveWritingMode] = useState<EditorWritingMode>(writingMode);
  const [activePresetId, setActivePresetId] = useState<string>(
    formatPresets[0]?.presetId ?? DEFAULT_FORMAT_PRESET.presetId,
  );
  const [activeSceneText, setActiveSceneText] = useState<string>(sceneText);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [activeCharacterId, setActiveCharacterId] = useState<string | null>(selectedCharacterId);
  const [activeAutonomyLevel, setActiveAutonomyLevel] = useState<AutonomyLevel>(
    workspaceStore.autonomyLevel,
  );
  const [activePanels, setActivePanels] = useState<PanelVisibility>(workspaceStore.panels);
  const [isDraftRecoveryOpen, setIsDraftRecoveryOpen] = useState(false);

  useEffect(() => {
    if (themeMode !== undefined) {
      setActiveTheme(themeMode);
    }
  }, [themeMode]);

  useEffect(() => {
    if (selectedCharacterId !== undefined) {
      setActiveCharacterId(selectedCharacterId);
    }
  }, [selectedCharacterId]);

  const handleViewChange = (nextView: ShellViewId) => {
    setActiveView(nextView);
    onViewChange?.(nextView);
  };

  const handleLocateIssue = (location: IssueLocationPayload) => {
    const targetNode = location.sceneId === null
      ? nodes.find((node) => node.narrativeOrder === location.narrativeOrder)
      : nodes.find((node) => node.nodeId === location.sceneId);
    onLocateIssue?.(location);
    if (targetNode === undefined) {
      return;
    }
    structureActions.onSelectNode(targetNode.nodeId);
    handleViewChange('writing');
  };

  const activeFormatPreset =
    formatPresets.find((preset) => preset.presetId === activePresetId) ?? DEFAULT_FORMAT_PRESET;
  const activeSaveStatus = saveStatus ?? workspaceStore.saveStatus;
  const resolvedContextSnapshot = contextSnapshot ?? {
    snapshotId: 'app-shell-context',
    modelId: '未装配模型',
    tokenBudget: 4096,
    includedSegments: [],
    excludedSegmentIds: [],
    excludedSegments: [],
    reservedOutputTokens: 512,
  };
  const selectedSceneNarrativeOrder = nodes.find((node) => node.nodeId === selectedNodeId)?.narrativeOrder;
  const currentSceneId = selectedNodeId ?? null;
  const characterNamesById = characterNamesByIdProp ?? characterNamesByIdFromCards(characterCards);

  const handleThemeToggle = () => {
    const nextTheme: ThemeMode = activeTheme === 'light' ? 'dark' : 'light';
    setActiveTheme(nextTheme);
    workspaceStore.setThemeName(nextTheme);
  };

  const sidebarContent = sidebar ?? (
    <>
      {activeSidebarTab === 'context' && (
        <ContextPreviewPane
          snapshot={resolvedContextSnapshot}
          onToggleSegment={(segmentId, included) => onToggleContextSegment?.(segmentId, included)}
          onAddManualSegment={(segment) => onAddManualContextSegment?.(segment)}
          onSavePreset={onSaveContextPreset}
          savedPresets={savedContextPresets}
          presetSettings={contextPresetSettings}
          onSelectPreset={onSelectContextPreset}
        />
      )}
      {activeSidebarTab === 'characters' && (
        <CharacterCardPanel
          cards={characterCards}
          stateEvents={stateEvents}
          selectedCharacterId={activeCharacterId}
          currentNarrativeOrder={selectedSceneNarrativeOrder}
          globalRenameTexts={globalRenameTexts}
          onRequestGlobalRename={onRequestGlobalRename}
          onRequestGlobalRenameWithAlias={onRequestGlobalRenameWithAlias}
          onCreateFromTemplate={onCreateFromTemplate}
          onDeriveCharacter={onDeriveCharacter}
          appearanceRowsByCharacter={appearanceRowsByCharacter}
          disabled={onUpdateCard === undefined}
          onSelectCharacter={(characterId) => {
            setActiveCharacterId(characterId);
            onSelectCharacter?.(characterId);
          }}
          onUpdateCard={(characterId, change) => onUpdateCard?.(characterId, change)}
          onAddStateEvent={(event) => onAddStateEvent?.(event)}
          onDeleteStateEvent={(eventId) => onDeleteStateEvent?.(eventId)}
          relationEvents={relationEvents}
          onAddRelationEvent={onAddRelationEvent}
          onDeleteRelationEvent={onDeleteRelationEvent}
        />
      )}
      {activeSidebarTab === 'characters' && (
        <RelationConflictNotice conflicts={relationConflicts} characterNamesById={characterNamesById} />
      )}
      {activeSidebarTab === 'ai' && (
        <>
          {activeAutonomyLevel === 'L0' && onAutonomyLevelChange !== undefined && (
            <div className="app-shell__upgrade-bar" role="group" aria-label="自主度升档">
              <span>当前 L0 纯手写</span>
              <button
                className="app-shell__button"
                type="button"
                onClick={() => {
                  setActiveAutonomyLevel('L1');
                  onAutonomyLevelChange('L1');
                }}
              >
                升档至 L1 建议模式
              </button>
            </div>
          )}
          <AiAssistantPanel
            slots={DEFAULT_TASK_SLOTS}
            availableModels={availableModels}
            autonomyLevel={activeAutonomyLevel}
            panels={activePanels}
            contextSnapshot={resolvedContextSnapshot}
            activeSuggestion={activeSuggestion}
            onAutonomyLevelChange={(level) => {
              setActiveAutonomyLevel(level);
              onAutonomyLevelChange?.(level);
            }}
            onShutdownAi={(next) => {
              setActiveAutonomyLevel(next.level);
              setActivePanels(next.panels);
              onShutdownAi?.(next);
            }}
            onModelChange={(slotId, modelId) => onModelChange?.(slotId, modelId)}
            onRunSlot={(slotId) => onRunSlot?.(slotId)}
            onToggleContextSegment={(segmentId, included) =>
              onToggleContextSegment?.(segmentId, included)
            }
            onAddManualContextSegment={(segment) => onAddManualContextSegment?.(segment)}
            onSaveContextPreset={onSaveContextPreset}
            savedContextPresets={savedContextPresets}
            contextPresetSettings={contextPresetSettings}
            onSelectContextPreset={onSelectContextPreset}
            onAcceptSuggestion={onAcceptSuggestion}
            onRejectSuggestion={onRejectSuggestion}
            onPartialAcceptSuggestion={onPartialAcceptSuggestion}
          />
          {onCancelAiOperation !== undefined && (
            <div className="app-shell__upgrade-bar">
              <button className="app-shell__button" type="button" onClick={onCancelAiOperation}>
                取消当前 AI 操作
              </button>
            </div>
          )}
        </>
      )}
    </>
  );

  const visualizationStrip = (
    <VisualizationStrip
      activeTab={activeVisualizationTab}
      onTabChange={setActiveVisualizationTab}
      visualizationData={visualization}
      defaultCharacters={characterCards}
      defaultRelations={relationshipInputsFromCards(characterCards)}
      defaultTimelineEvents={timelineInputsFromNodes(nodes)}
    />
  );

  const reviewQueueFromSuggestion: readonly ReviewQueueItem[] =
    activeSuggestion === undefined
      ? []
      : [{ itemId: activeSuggestion.id, riskLevel: 'high', suggestion: activeSuggestion }];

  const viewContentByTab = (viewId: ShellViewId): ReactNode => {
    const override = viewContent?.[viewId];
    if (override !== undefined) {
      return override;
    }
    switch (viewId) {
      case 'writing':
        return null;
      case 'outline':
        return (
          <div className="app-shell__view-stack">
            <nav className="app-shell__sub-tabs" role="tablist" aria-label="大纲子视图">
              {outlineSubTabs.map((tab) => (
                <button
                  className="app-shell__sub-tab"
                  type="button"
                  role="tab"
                  key={tab.id}
                  aria-selected={activeOutlineSubTab === tab.id}
                  onClick={() => setActiveOutlineSubTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeOutlineSubTab === 'outline' && (
            <OutlinePanel
              nodes={nodes}
              selectedNodeId={selectedNodeId}
              sceneCard={outline?.sceneCard ?? null}
              blueprints={outline?.blueprints ?? []}
              foreshadows={outline?.foreshadows ?? []}
              characterOptions={characterOptionsFromCards(characterCards)}
              maxNarrativePositions={outline?.maxNarrativePositions ?? Math.max(0, nodes.length)}
              onSelectNode={outline?.onSelectNode ?? structureActions.onSelectNode}
              onSceneCardChange={outline?.onSceneCardChange ?? (() => {})}
              onExpandToManuscript={outline?.onExpandToManuscript ?? (() => {})}
              onBlueprintChange={outline?.onBlueprintChange}
              onCreateBlueprint={outline?.onCreateBlueprint}
              onCreateForeshadow={outline?.onCreateForeshadow}
              onUpdateForeshadow={outline?.onUpdateForeshadow}
              onDeleteForeshadow={outline?.onDeleteForeshadow}
              overdueWarnings={outline?.overdueWarnings}
              onChangeViewMode={outline?.onChangeViewMode}
              onReorderNodes={outline?.onReorderNodes}
              onChangeNodeStatus={outline?.onChangeNodeStatus}
              disabled={outline?.onSceneCardChange === undefined}
            />
            )}
            {activeOutlineSubTab === 'plot-lines' && (
              <PlotLinePanel
                plotLines={outline?.plotLines ?? []}
                nodes={nodes}
                selectedNodeId={selectedNodeId}
                onCreatePlotLine={outline?.onCreatePlotLine}
                onUpdatePlotLine={outline?.onUpdatePlotLine}
                onAttachScene={outline?.onAttachScene}
                onDetachScene={outline?.onDetachScene}
              />
            )}
            {activeOutlineSubTab === 'generation' && (
              <OutlineGenerationPanel
                onRequestStepDraft={outline?.onRequestStepDraft}
                streamedDraft={outline?.streamedDraft}
                streamingStepId={outline?.streamingStepId}
                onConfirmStepDraft={outline?.onConfirmStepDraft}
                onRejectStepDraft={outline?.onRejectStepDraft}
              />
            )}
            {visualizationStrip}
          </div>
        );
      case 'characters':
        return (
          <div className="app-shell__view-stack">
            <nav className="app-shell__sub-tabs" role="tablist" aria-label="角色卡子视图">
              {characterCardTabs.map((tab) => (
                <button
                  className="app-shell__sub-tab"
                  type="button"
                  role="tab"
                  key={tab.id}
                  aria-selected={activeCharacterCardTab === tab.id}
                  onClick={() => setActiveCharacterCardTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeCharacterCardTab === 'card' && (
            <CharacterCardPanel
              cards={characterCards}
              stateEvents={stateEvents}
              selectedCharacterId={activeCharacterId}
              currentNarrativeOrder={selectedSceneNarrativeOrder}
              globalRenameTexts={globalRenameTexts}
              onRequestGlobalRename={onRequestGlobalRename}
              onRequestGlobalRenameWithAlias={onRequestGlobalRenameWithAlias}
              onCreateFromTemplate={onCreateFromTemplate}
              onDeriveCharacter={onDeriveCharacter}
              appearanceRowsByCharacter={appearanceRowsByCharacter}
              disabled={onUpdateCard === undefined}
              onSelectCharacter={(characterId) => {
                setActiveCharacterId(characterId);
                onSelectCharacter?.(characterId);
              }}
              onUpdateCard={(characterId, change) => onUpdateCard?.(characterId, change)}
              onAddStateEvent={(event) => onAddStateEvent?.(event)}
              onDeleteStateEvent={(eventId) => onDeleteStateEvent?.(eventId)}
              relationEvents={relationEvents}
              onAddRelationEvent={onAddRelationEvent}
              onDeleteRelationEvent={onDeleteRelationEvent}
            />
            )}
            {activeCharacterCardTab === 'card' && (
              <RelationConflictNotice conflicts={relationConflicts} characterNamesById={characterNamesById} />
            )}
            {activeCharacterCardTab === 'import-export' && (
              <CardImportExportPanel
                existingCards={cardImportExportItems}
                disabled={onImportCards === undefined && onExportCards === undefined}
                onImportCards={onImportCards}
                onExportCards={onExportCards}
              />
            )}
            {visualizationStrip}
          </div>
        );
      case 'world':
        return (
          <div className="app-shell__view-stack">
            <nav className="app-shell__sub-tabs" role="tablist" aria-label="世界设定视图">
              {worldCardTabs.map((tab) => (
                <button
                  className="app-shell__sub-tab"
                  type="button"
                  role="tab"
                  key={tab.id}
                  aria-selected={activeWorldTab === tab.id}
                  onClick={() => setActiveWorldTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeWorldTab === 'overview' && (
              <WorldPanel
                entries={world?.entries ?? []}
                activeEntryType={world?.activeEntryType}
                ruleVisibility={world?.ruleVisibility}
                worldRules={world?.worldRules}
                termCards={world?.termCards}
                selectedRuleId={world?.selectedRuleId}
                onEntryTypeSelect={world?.onEntryTypeSelect ?? (() => {})}
                onQuickCapture={world?.onQuickCapture ?? (() => {})}
                onEntryOpen={world?.onEntryOpen}
                onRuleVisibilityChange={world?.onRuleVisibilityChange}
                onScrapbookDragStart={world?.onScrapbookDragStart}
                onCreateFaction={world?.onCreateFaction}
                onCreateScrapbook={world?.onCreateScrapbook}
                onCreateRule={world?.onCreateRule}
                onUpdateRule={world?.onUpdateRule}
                onDeleteRule={world?.onDeleteRule}
                onSelectTerm={world?.onSelectTerm}
                onCreateTerm={world?.onCreateTerm}
                onUpdateTerm={world?.onUpdateTerm}
                onDeleteTerm={world?.onDeleteTerm}
                locationCards={world?.locationCards}
                onCreateLocationFromDraft={world?.onCreateLocationFromDraft}
                locationDraftContext={world?.locationDraftContext}
                onCaptureScrapbookEntry={world?.onCaptureScrapbookEntry}
                scrapbookCaptureContext={world?.scrapbookCaptureContext}
                onScrapbookDraftChange={world?.onScrapbookDraftChange}
              />
            )}
            {activeWorldTab === 'items' && (
              <ItemCardPanel
                cards={world?.items ?? []}
                possessionEvents={world?.possessionEvents ?? []}
                selectedItemId={world?.selectedItemId ?? null}
                currentNarrativeOrder={selectedSceneNarrativeOrder}
                disabled={world?.onUpdateItem === undefined}
                onSelectItem={world?.onSelectItem ?? (() => {})}
                onCreateItem={world?.onCreateItem ?? (() => {})}
                onUpdateItem={world?.onUpdateItem ?? (() => {})}
                onAddPossessionEvent={world?.onAddPossessionEvent ?? (() => {})}
              />
            )}
            {activeWorldTab === 'locations' && (
              <LocationCardPanel
                cards={world?.locations ?? []}
                characterNamesById={characterNamesById}
                sceneTitlesById={Object.fromEntries(
                  nodes.map((node) => [node.nodeId, node.displayTitle]),
                )}
                worldRules={world?.worldRules}
                selectedLocationId={world?.selectedLocationId ?? null}
                disabled={world?.onUpdateLocation === undefined}
                onSelectLocation={world?.onSelectLocation ?? (() => {})}
                onUpdateLocation={world?.onUpdateLocation}
              />
            )}
            {activeWorldTab === 'factions' && (
              <FactionCardPanel
                cards={world?.factions ?? []}
                characterNamesById={characterNamesById}
                locationNamesById={Object.fromEntries(
                  (world?.locations ?? []).map((card) => [card.locationId, card.canonicalName]),
                )}
                selectedFactionId={world?.selectedFactionId ?? null}
                disabled={world?.onUpdateFaction === undefined}
                onSelectFaction={world?.onSelectFaction ?? (() => {})}
                onUpdateFaction={world?.onUpdateFaction}
              />
            )}
            {activeWorldTab === 'terms' && (
              <TermCardPanel
                cards={world?.termCards ?? []}
                selectedTermId={world?.selectedTermId ?? null}
                disabled={world?.onUpdateTerm === undefined}
                onSelectTerm={world?.onSelectTerm}
                onCreateTerm={world?.onCreateTerm}
                onUpdateTerm={world?.onUpdateTerm}
                onDeleteTerm={world?.onDeleteTerm}
              />
            )}
          </div>
        );
      case 'review':
        return (
          <div className="app-shell__view-stack">
            <nav className="app-shell__sub-tabs" role="tablist" aria-label="审稿视图">
              {reviewTabs.map((tab) => (
                <button
                  className="app-shell__sub-tab"
                  type="button"
                  role="tab"
                  key={tab.id}
                  aria-selected={activeReviewTab === tab.id}
                  onClick={() => setActiveReviewTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeReviewTab === 'consistency' && (
              <ReviewPanel
                issues={review?.issues ?? []}
                scenes={review?.scenes ?? sceneTimelineEntriesFromNodes(nodes)}
                suppressedKeys={review?.suppressedKeys ?? []}
                onLocateOriginal={review?.onLocateOriginal ?? (() => {})}
                onLocateIssue={onLocateIssue === undefined ? undefined : handleLocateIssue}
                onSuppressIssues={review?.onSuppressIssues ?? (() => {})}
                onRestoreSuppressedKey={review?.onRestoreSuppressedKey}
                onScanBook={review?.onScanBook}
                disabled={review?.onSuppressIssues === undefined}
              />
            )}
            {activeReviewTab === 'queue' && (
              <ReviewQueuePane
                items={review?.reviewQueueItems ?? reviewQueueFromSuggestion}
                disabled={onAcceptSuggestion === undefined && review?.onAcceptFact === undefined}
                onAcceptSuggestion={onAcceptSuggestion ?? (() => {})}
                onRejectSuggestion={onRejectSuggestion ?? (() => {})}
                onPartialAcceptSuggestion={onPartialAcceptSuggestion ?? (() => {})}
                onAcceptFact={review?.onAcceptFact ?? (() => {})}
                onRejectFact={review?.onRejectFact ?? (() => {})}
                onBatchApproveLowRisk={review?.onBatchApproveLowRisk ?? (() => {})}
                onAcceptSummary={review?.onAcceptSummary}
                onRejectSummary={review?.onRejectSummary}
                onAcceptActTitle={review?.onAcceptActTitle}
                onRejectActTitle={review?.onRejectActTitle}
                onAcceptIdentityFact={review?.onAcceptIdentityFact}
                onRejectIdentityFact={review?.onRejectIdentityFact}
              />
            )}
            {activeReviewTab === 'report' && (
              <ReviewReportPane
                report={review?.reviewReport ?? null}
                onIssueToSuggestion={review?.onIssueToSuggestion}
                onLocateIssue={review?.onLocateReviewIssue}
                onSuppressIssue={review?.onSuppressReviewIssue}
              />
            )}
            {activeReviewTab === 'dialogue' &&
              review?.dialoguePolishTask !== undefined &&
              review?.dialogueVoiceScore !== undefined && (
                <DialoguePolishReview
                  task={review.dialoguePolishTask}
                  score={review.dialogueVoiceScore}
                  onCandidateSelected={review.onDialogueCandidateSelected}
                  onSubmitCandidateAsSuggestion={review.onDialogueSubmitSuggestion}
                  onLocalError={review.onDialogueLocalError}
                />
              )}
            {activeReviewTab === 'annotations' && currentSceneId !== null && (
              <AnnotationEditorPane
                sceneId={currentSceneId}
                sceneText={activeSceneText}
                annotations={review?.annotations ?? []}
                selection={review?.annotationSelection}
                currentAuthor={review?.annotationAuthor}
                onCreateAnnotation={review?.onCreateAnnotation}
                onUpdateAnnotation={review?.onUpdateAnnotation}
                onDeleteAnnotation={review?.onDeleteAnnotation}
                onJumpToAnnotation={review?.onJumpToAnnotation}
              />
            )}
          </div>
        );
      case 'history':
        return (
          <HistoryPanel
            snapshots={history?.snapshots ?? []}
            currentSceneId={currentSceneId}
            currentSceneText={activeSceneText}
            onNamedCheckpoint={history?.onNamedCheckpoint ?? (() => {})}
            onCompareSnapshot={history?.onCompareSnapshot ?? (() => {})}
            onRestoreSnapshot={onRestoreSnapshot ?? history?.onRestoreSnapshot ?? (() => {})}
            onBeforeRestoreBackup={history?.onBeforeRestoreBackup}
            disabled={onRestoreSnapshot === undefined && history?.onRestoreSnapshot === undefined}
          />
        );
      case 'stats':
        return (
          <div className="app-shell__view-stack">
            <StatsPanel
              wordCounts={stats?.wordCounts ?? DEFAULT_SHELL_WORD_COUNTS}
              dailyGoalWords={stats?.dailyGoalWords ?? DEFAULT_SHELL_DAILY_GOAL_WORDS}
              dailyGoalMinutes={stats?.dailyGoalMinutes}
              dailyRecords={stats?.dailyRecords ?? []}
              pacingPoints={stats?.pacingPoints ?? visualization?.pacingPoints}
              onDailyGoalChange={stats?.onDailyGoalChange ?? (() => {})}
              onOpenPacingCurve={stats?.onOpenPacingCurve}
              wordCountMetrics={stats?.wordCountMetrics}
              lengthComparison={stats?.lengthComparison}
              savedDailyGoal={stats?.savedDailyGoal}
              onExportWordCountReport={stats?.onExportWordCountReport}
            />
            {visualizationStrip}
          </div>
        );
      case 'export':
        return (
          <ExportPanel
            projectTitle={projectTitle}
            selectedFormat={exportData?.selectedFormat ?? DEFAULT_SHELL_EXPORT_FORMAT}
            layoutOptions={exportData?.layoutOptions ?? DEFAULT_SHELL_EXPORT_LAYOUT}
            isExporting={exportData?.isExporting}
            isBackingUp={exportData?.isBackingUp}
            onFormatChange={exportData?.onFormatChange ?? (() => {})}
            onLayoutOptionsChange={exportData?.onLayoutOptionsChange ?? (() => {})}
            onExportRequested={exportData?.onExportRequested ?? (() => {})}
            onProjectArchiveRequested={exportData?.onProjectArchiveRequested ?? (() => {})}
            manuscript={exportData?.manuscript}
            webNovelOptions={exportData?.webNovelOptions}
            onWebNovelOptionsChange={exportData?.onWebNovelOptionsChange}
            onWebNovelExport={exportData?.onWebNovelExport}
          />
        );
      case 'settings':
        return (
          <div className="app-shell__view-stack">
            <nav className="app-shell__sub-tabs" role="tablist" aria-label="设置视图">
              {settingsTabs.map((tab) => (
                <button
                  className="app-shell__sub-tab"
                  type="button"
                  role="tab"
                  key={tab.id}
                  aria-selected={activeSettingsTab === tab.id}
                  onClick={() => setActiveSettingsTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeSettingsTab === 'settings' && (
              <SettingsPanel
                themeName={activeTheme}
                editorPaper={settings?.editorPaper ?? DEFAULT_SHELL_EDITOR_PAPER}
                keymapBindings={settings?.keymapBindings ?? defaultKeymapBindings()}
                credentialProviders={settings?.credentialProviders ?? []}
                onThemeChange={(nextTheme) => {
                  setActiveTheme(nextTheme);
                  workspaceStore.setThemeName(nextTheme);
                  settings?.onThemeChange?.(nextTheme);
                }}
                onEditorPaperChange={settings?.onEditorPaperChange ?? (() => {})}
                onKeymapBindingChange={settings?.onKeymapBindingChange ?? (() => {})}
                onCredentialManageRequested={settings?.onCredentialManageRequested ?? (() => {})}
                onIntegrityCheckRequested={settings?.onIntegrityCheckRequested}
                onTestProviderConnection={settings?.onTestProviderConnection}
                onCustomBaseUrlChange={settings?.onCustomBaseUrlChange}
                onPersistKeymap={settings?.onPersistKeymap}
                onPersistEditorPaper={settings?.onPersistEditorPaper}
              />
            )}
            {activeSettingsTab === 'settings' && settings?.onContrastModeChange !== undefined && (
              <div className="xi-feature-toolbar" role="group" aria-label="高对比度显示">
                <span>高对比度显示</span>
                <button
                  className="xi-feature-button"
                  type="button"
                  aria-pressed={(settings.contrastMode ?? 'normal') === 'high'}
                  onClick={() => settings.onContrastModeChange?.(
                    (settings.contrastMode ?? 'normal') === 'high' ? 'normal' : 'high',
                  )}
                >
                  {(settings.contrastMode ?? 'normal') === 'high' ? '关闭高对比度' : '开启高对比度'}
                </button>
              </div>
            )}
            {activeSettingsTab === 'prompts' && (
              <PromptTemplatePanel
                templates={settings?.promptTemplates ?? []}
                selectedTemplateId={settings?.selectedPromptTemplateId ?? null}
                currentProjectId={currentProjectId}
                onSelectTemplate={settings?.onSelectPromptTemplate}
                onSaveTemplate={settings?.onSavePromptTemplate}
                onRenderPreview={settings?.onRenderPromptPreview}
              />
            )}
            {activeSettingsTab === 'automation' && (
              <AutomationRulePanel
                rules={settings?.automationRules ?? []}
                currentAutonomyLevel={activeAutonomyLevel}
                currentProjectId={currentProjectId}
                onToggleRule={settings?.onToggleAutomationRule}
                onSaveRule={settings?.onSaveAutomationRule}
              />
            )}
            {activeSettingsTab === 'custom-format' && (
              <CustomFormatEditor />
            )}
          </div>
        );
    }
  };

  return (
    <div className="app-shell" data-theme={activeTheme}>
      <header className="app-shell__toolbar">
        <div className="app-shell__toolbar-group">
          <button
            className="app-shell__button"
            type="button"
            aria-label={isLeftCollapsed ? '展开结构树' : '折叠结构树'}
            aria-expanded={!isLeftCollapsed}
            onClick={() => {
              workspaceStore.setPanelCollapsed('left', !isLeftCollapsed);
              onTogglePanelCollapsed?.('left', !isLeftCollapsed);
            }}
          >
            {isLeftCollapsed ? '展开结构树' : '折叠结构树'}
          </button>
          <span className="app-shell__brand">XiOpus</span>
          <span className="app-shell__project-title">{projectTitle}</span>
        </div>
        <div className="app-shell__toolbar-group">
          <span className="app-shell__scene">当前场景：{currentSceneTitle}</span>
          <span className={`app-shell__save-status app-shell__save-status--${activeSaveStatus}`} role="status">
            {saveStatusLabels[activeSaveStatus]}
          </span>
          <button
            className="app-shell__button"
            type="button"
            onClick={handleThemeToggle}
          >
            {activeTheme === 'light' ? '深色主题' : '浅色主题'}
          </button>
          <button
            className="app-shell__button"
            type="button"
            aria-label={isRightCollapsed ? '展开侧栏' : '折叠侧栏'}
            aria-expanded={!isRightCollapsed}
            onClick={() => {
              workspaceStore.setPanelCollapsed('right', !isRightCollapsed);
              onTogglePanelCollapsed?.('right', !isRightCollapsed);
            }}
          >
            {isRightCollapsed ? '展开侧栏' : '折叠侧栏'}
          </button>
        </div>
      </header>
      {(draftRecoveryNotice !== null && draftRecoveryNotice !== undefined) ||
      draftRecoveryCandidates.length > 0 ? (
        <section className="app-shell__recovery" aria-label="草稿恢复">
          <div className="app-shell__recovery-bar">
            <span>
              {draftRecoveryNotice ?? `检测到 ${draftRecoveryCandidates.length} 条未正常关闭的场景草稿标记`}
            </span>
            <button
              className="app-shell__button"
              type="button"
              aria-expanded={isDraftRecoveryOpen}
              onClick={() => setIsDraftRecoveryOpen((open) => !open)}
            >
              {isDraftRecoveryOpen ? '收起草稿恢复' : '查看草稿恢复'}
            </button>
          </div>
          {isDraftRecoveryOpen && (
            <div className="app-shell__recovery-body">
              {draftRecoveryCandidates.length === 0 ? (
                <p className="app-shell__recovery-hint">
                  候选列表尚未传入；请由主进程提供 list_draft_recovery_candidates 的结果后再核对正文。
                </p>
              ) : (
                <ul className="app-shell__recovery-list">
                  {draftRecoveryCandidates.map((candidate) => {
                    const candidateKey = `${candidate.projectId}\u0000${candidate.sceneRelativePath}\u0000${candidate.markedAt}`;
                    return (
                      <li className="app-shell__recovery-item" key={candidateKey}>
                        <div className="app-shell__recovery-meta">
                          <span>项目：{candidate.projectId}</span>
                          <span>场景：{candidate.sceneRelativePath}</span>
                          <span>状态：{draftRecoveryStatusLabels[candidate.status]}</span>
                          <span>标记时间：{candidate.markedAt}</span>
                        </div>
                        <div className="app-shell__recovery-actions">
                          <button
                            className="app-shell__button"
                            type="button"
                            disabled={onInspectDraftRecovery === undefined}
                            onClick={() => onInspectDraftRecovery?.(candidate)}
                          >
                            核对正文
                          </button>
                          <button
                            className="app-shell__button"
                            type="button"
                            disabled={onClearDraftMarker === undefined}
                            onClick={() => onClearDraftMarker?.(candidate)}
                          >
                            清除标记
                          </button>
                          <button
                            className="app-shell__button"
                            type="button"
                            disabled={onRestoreDraftSnapshot === undefined}
                            onClick={() => onRestoreDraftSnapshot?.(candidate)}
                          >
                            回退到快照
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      ) : null}
      <nav className="app-shell__nav" role="tablist" aria-label="主导航视图">
        {SHELL_VIEWS.map((view) => (
          <button
            className="app-shell__nav-button"
            type="button"
            role="tab"
            key={view.id}
            aria-selected={activeView === view.id}
            onClick={() => handleViewChange(view.id)}
          >
            {view.label}
          </button>
        ))}
      </nav>
      {activeView === 'writing' ? (
        <div
          className="app-shell__body"
          data-left-collapsed={isLeftCollapsed}
          data-right-collapsed={isRightCollapsed}
        >
          {!isLeftCollapsed && (
            <aside className="app-shell__pane app-shell__pane--left" aria-label="结构树">
              {structure ?? (
                <>
                  <WorkspacePanel
                    projects={projects}
                    currentProjectId={currentProjectId}
                    formatPresets={formatPresets}
                    nodes={nodes}
                    selectedNodeId={selectedNodeId}
                    smartViews={smartViews}
                    actions={structureActions}
                    onSelectProject={(projectId) => onSelectProject?.(projectId)}
                    onStatusFilterChange={onStatusFilterChange}
                  />
                  <StructureBatchActions
                    mode="standalone"
                    nodes={nodes}
                    storyTimeContext={storyTimeContext}
                    onBatchUpdateNodes={handleBatchSaveStructure}
                    onDuplicateNodes={handleBatchSaveStructure}
                  />
                </>
              )}
            </aside>
          )}
          <main className="app-shell__pane app-shell__pane--center" aria-label="编辑区">
            {editor ?? (
              <EditorPanel
                sceneTitle={currentSceneTitle}
                sceneText={activeSceneText}
                writingMode={activeWritingMode}
                formatPreset={activeFormatPreset}
                availablePresets={formatPresets}
                saveStatus={activeSaveStatus}
                focusMode={isFocusMode}
                mentionEntries={mentionEntries}
                searchRangeDecorations={searchRangeDecorations}
                viewpointViolations={viewpointViolations}
                scriptSceneInputs={scriptSceneInputs}
                appearance={editorAppearance}
                pomodoroEnabled={pomodoroEnabled}
                typewriterScrollEnabled={typewriterScrollEnabled}
                paragraphFadeEnabled={paragraphFadeEnabled}
                comparisonSourceText={comparisonSourceText}
                onReorderDuplicateLocations={onReorderDuplicateLocations}
                onWritingModeChange={(mode) => {
                  setActiveWritingMode(mode);
                  onWritingModeChange?.(mode);
                }}
                onFormatPresetChange={(presetId) => {
                  setActivePresetId(presetId);
                  onFormatPresetChange?.(presetId);
                }}
                onFocusModeChange={(enabled) => {
                  setIsFocusMode(enabled);
                  onFocusModeChange?.(enabled);
                }}
                onComparisonToggle={(enabled) => onComparisonToggle?.(enabled)}
                onSceneTextChange={(updatedText) => {
                  setActiveSceneText(updatedText);
                  onSceneTextChange?.(updatedText);
                }}
                onSaveRequested={onSaveRequested}
              />
            )}
          </main>
          {!isRightCollapsed && (
            <aside className="app-shell__pane app-shell__pane--right" aria-label="上下文与角色卡侧栏">
              <nav className="app-shell__tabs" role="tablist" aria-label="侧栏视图">
                {sidebarTabs.map((tab) => (
                  <button
                    className="app-shell__tab"
                    type="button"
                    role="tab"
                    key={tab.id}
                    aria-selected={activeSidebarTab === tab.id}
                    onClick={() => setActiveSidebarTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>
              <div className="app-shell__tab-content" role="tabpanel">
                {sidebarContent}
              </div>
            </aside>
          )}
        </div>
      ) : (
        <div
          className="app-shell__single-body"
          data-left-collapsed={isLeftCollapsed}
          data-right-collapsed={isRightCollapsed}
        >
          {!isLeftCollapsed && (
            <aside className="app-shell__pane app-shell__pane--left" aria-label="结构树">
              {structure ?? (
                <>
                  <WorkspacePanel
                    projects={projects}
                    currentProjectId={currentProjectId}
                    formatPresets={formatPresets}
                    nodes={nodes}
                    selectedNodeId={selectedNodeId}
                    smartViews={smartViews}
                    actions={structureActions}
                    onSelectProject={(projectId) => onSelectProject?.(projectId)}
                    onStatusFilterChange={onStatusFilterChange}
                  />
                  <StructureBatchActions
                    mode="standalone"
                    nodes={nodes}
                    storyTimeContext={storyTimeContext}
                    onBatchUpdateNodes={handleBatchSaveStructure}
                    onDuplicateNodes={handleBatchSaveStructure}
                  />
                </>
              )}
            </aside>
          )}
          <main className="app-shell__pane app-shell__single-center" aria-label={activeView}>
            {viewContentByTab(activeView)}
          </main>
          {!isRightCollapsed && (
            <aside className="app-shell__pane app-shell__pane--right" aria-label="上下文与角色卡侧栏">
              <nav className="app-shell__tabs" role="tablist" aria-label="侧栏视图">
                {sidebarTabs.map((tab) => (
                  <button
                    className="app-shell__tab"
                    type="button"
                    role="tab"
                    key={tab.id}
                    aria-selected={activeSidebarTab === tab.id}
                    onClick={() => setActiveSidebarTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>
              <div className="app-shell__tab-content" role="tabpanel">
                {sidebarContent}
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function defaultKeymapBindings(): readonly KeymapBindingView[] {
  return [
    { commandId: 'save-scene', label: '保存当前场景', hotkey: 'Mod+S', enabled: true },
    { commandId: 'focus-mode', label: '专注模式', hotkey: 'Mod+Shift+F', enabled: true },
    { commandId: 'insert-mention', label: '插入角色指称', hotkey: 'Mod+@', enabled: true },
  ];
}

interface VisualizationStripProps {
  readonly activeTab: VisualizationTab;
  readonly onTabChange: (tab: VisualizationTab) => void;
  readonly visualizationData?: ShellVisualizationData;
  readonly defaultCharacters: readonly CharacterCard[];
  readonly defaultRelations: readonly CharacterRelationInput[];
  readonly defaultTimelineEvents: readonly TimelineEventInput[];
}

function VisualizationStrip({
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
