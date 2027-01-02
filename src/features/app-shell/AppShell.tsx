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
import type { IssueLocationPayload } from '../review';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import { useWorkspaceStore, type WorkspaceStore } from '../app-state/workspace-store';
import type { PanelCollapsed, PanelVisibility, SaveStatus as StoreSaveStatus, ThemeName } from '../app-state/store-types';
import { AiAssistantPanel, ContextPreviewPane } from '../ai';
import { CharacterCardPanel, RelationConflictNotice } from '../characters';
import type { CharacterCardChange } from '../characters/CharacterCardEditor';
import { EditorPanel } from '../editor';
import type { EditorAppearanceSettings, MentionEntry } from '../editor-infra';
import type { ViewpointViolation } from '../editor-infra/viewpoint-diagnostics';
import type { SceneTextInput } from '../../core/manuscript/screenplay-duration';
import type { EditorWritingMode } from '../editor/editor-ui';
import type { SnapshotListItem } from '../history/snapshot-ui';
import { DraftRecoveryBanner } from './DraftRecoveryBanner';
import { ShellLeftPane, ShellRightPane } from './ShellSidebar';
import { ShellViewContent, type ShellViewContentProps } from './ShellViewContent';
import { ShellToolbar } from './ShellToolbar';
import type { WorkspaceProjectOption } from '../workspace';
import type { StructureTreeActions } from '../workspace/StructureTree';
import type { SmartViewDefinition } from '../workspace/structure-helpers';
import {
  DEFAULT_AVAILABLE_MODELS,
  DEFAULT_CHARACTER_CARDS,
  DEFAULT_FORMAT_PRESET,
  DEFAULT_STATE_EVENTS,
  DEFAULT_TASK_SLOTS,
} from './default-shell-data';
import {
  SHELL_VIEWS,
  characterNamesByIdFromCards,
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

  const viewContentProps: ShellViewContentProps = {
    viewId: activeView,
    viewContent,
    projectTitle,
    currentProjectId,
    currentSceneId,
    activeSceneText,
    activeTheme,
    activeAutonomyLevel,
    activeCharacterId,
    activeCharacterCardTab,
    activeOutlineSubTab,
    activeWorldTab,
    activeReviewTab,
    activeSettingsTab,
    activeVisualizationTab,
    onSetActiveCharacterCardTab: setActiveCharacterCardTab,
    onSetActiveOutlineSubTab: setActiveOutlineSubTab,
    onSetActiveWorldTab: setActiveWorldTab,
    onSetActiveReviewTab: setActiveReviewTab,
    onSetActiveSettingsTab: setActiveSettingsTab,
    onSetActiveVisualizationTab: setActiveVisualizationTab,
    onSetActiveCharacterId: setActiveCharacterId,
    onSetActiveTheme: setActiveTheme,
    onLocateIssue: onLocateIssue ?? (() => {}),
    onSwitchToWriting: () => handleViewChange('writing'),
    onSelectCharacter,
    onRestoreSnapshot,
    nodes,
    selectedNodeId,
    selectedSceneNarrativeOrder,
    structureActions,
    characterCards,
    stateEvents,
    relationEvents,
    relationConflicts,
    characterNamesById,
    activeSuggestion,
    onAcceptSuggestion,
    onRejectSuggestion,
    onPartialAcceptSuggestion,
    onUpdateCard,
    onAddStateEvent,
    onDeleteStateEvent,
    onAddRelationEvent,
    onDeleteRelationEvent,
    globalRenameTexts,
    onRequestGlobalRename,
    onRequestGlobalRenameWithAlias,
    onCreateFromTemplate,
    onDeriveCharacter,
    appearanceRowsByCharacter,
    cardImportExportItems,
    onImportCards,
    onExportCards,
    outline,
    world,
    review,
    history,
    stats,
    export: exportData,
    settings,
    visualization,
    workspaceStore,
  };

  return (
    <div className="app-shell" data-theme={activeTheme}>
      <ShellToolbar
        projectTitle={projectTitle}
        currentSceneTitle={currentSceneTitle}
        saveStatus={activeSaveStatus}
        activeTheme={activeTheme}
        isLeftCollapsed={isLeftCollapsed}
        isRightCollapsed={isRightCollapsed}
        onToggleLeftCollapsed={() => {
          workspaceStore.setPanelCollapsed('left', !isLeftCollapsed);
          onTogglePanelCollapsed?.('left', !isLeftCollapsed);
        }}
        onToggleRightCollapsed={() => {
          workspaceStore.setPanelCollapsed('right', !isRightCollapsed);
          onTogglePanelCollapsed?.('right', !isRightCollapsed);
        }}
        onThemeToggle={handleThemeToggle}
      />
      <DraftRecoveryBanner
        notice={draftRecoveryNotice}
        candidates={draftRecoveryCandidates}
        isOpen={isDraftRecoveryOpen}
        onToggleOpen={() => setIsDraftRecoveryOpen((open) => !open)}
        onInspectDraftRecovery={onInspectDraftRecovery}
        onClearDraftMarker={onClearDraftMarker}
        onRestoreDraftSnapshot={onRestoreDraftSnapshot}
      />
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
            <ShellLeftPane
              structure={structure}
              projects={projects}
              currentProjectId={currentProjectId}
              formatPresets={formatPresets}
              nodes={nodes}
              selectedNodeId={selectedNodeId}
              smartViews={smartViews}
              structureActions={structureActions}
              storyTimeContext={storyTimeContext}
              onSelectProject={onSelectProject}
              onStatusFilterChange={onStatusFilterChange}
              onSaveStructure={handleBatchSaveStructure}
            />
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
                onSceneTextChange={(_sceneId, updatedText) => {
                  setActiveSceneText(updatedText);
                  onSceneTextChange?.(updatedText);
                }}
                onSaveRequested={onSaveRequested}
              />
            )}
          </main>
          {!isRightCollapsed && (
            <ShellRightPane
              sidebarContent={sidebarContent}
              activeSidebarTab={activeSidebarTab}
              onSidebarTabChange={setActiveSidebarTab}
            />
          )}
        </div>
      ) : (
        <div
          className="app-shell__single-body"
          data-left-collapsed={isLeftCollapsed}
          data-right-collapsed={isRightCollapsed}
        >
          {!isLeftCollapsed && (
            <ShellLeftPane
              structure={structure}
              projects={projects}
              currentProjectId={currentProjectId}
              formatPresets={formatPresets}
              nodes={nodes}
              selectedNodeId={selectedNodeId}
              smartViews={smartViews}
              structureActions={structureActions}
              storyTimeContext={storyTimeContext}
              onSelectProject={onSelectProject}
              onStatusFilterChange={onStatusFilterChange}
              onSaveStructure={handleBatchSaveStructure}
            />
          )}
          <main className="app-shell__pane app-shell__single-center" aria-label={activeView}>
            <ShellViewContent {...viewContentProps} />
          </main>
          {!isRightCollapsed && (
            <ShellRightPane
              sidebarContent={sidebarContent}
              activeSidebarTab={activeSidebarTab}
              onSidebarTabChange={setActiveSidebarTab}
            />
          )}
        </div>
      )}
    </div>
  );
}

