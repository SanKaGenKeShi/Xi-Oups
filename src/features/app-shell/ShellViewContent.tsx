import type { ReactNode } from 'react';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import type { CharacterCard } from '../../core/character/character-card';
import type { RelationConflict } from '../../core/character/relation-conflicts';
import type { RelationshipChangeEvent } from '../../core/character/relation-events';
import type { StateEventStream } from '../../core/character/state-event-stream';
import type { ThemeName } from '../app-state/store-types';
import type { WorkspaceStore } from '../app-state/workspace-store';
import { AutomationRulePanel, PromptTemplatePanel } from '../ai';
import { CardImportExportPanel } from '../characters/CardImportExportPanel';
import { CharacterCardPanel, RelationConflictNotice } from '../characters';
import { ExportPanel } from '../export';
import { HistoryPanel } from '../history';
import { AnnotationEditorPane } from '../interaction/annotation-editor';
import { DialoguePolishReview, ReviewQueuePane, type ReviewQueueItem } from '../interaction';
import { OutlineGenerationPanel } from '../outline/OutlineGenerationPanel';
import { OutlinePanel } from '../outline';
import { PlotLinePanel } from '../outline/PlotLinePanel';
import { ReviewPanel, ReviewReportPane, type IssueLocationPayload } from '../review';
import { CustomFormatEditor, SettingsPanel } from '../settings';
import { StatsPanel } from '../stats';
import { VisualizationStrip } from './shell-visualization';
import type {
  CharacterCardTab,
  OutlineSubTab,
  ReviewTab,
  SettingsTab,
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
} from './shell-navigation';
import {
  characterOptionsFromCards,
  relationshipInputsFromCards,
  sceneTimelineEntriesFromNodes,
  timelineInputsFromNodes,
} from './shell-navigation';
import {
  DEFAULT_SHELL_DAILY_GOAL_WORDS,
  DEFAULT_SHELL_EDITOR_PAPER,
  DEFAULT_SHELL_EXPORT_FORMAT,
  DEFAULT_SHELL_EXPORT_LAYOUT,
  DEFAULT_SHELL_WORD_COUNTS,
} from './shell-defaults';
import { defaultKeymapBindings } from './shell-visualization';
import type { StructureNode } from '../../core/workspace/project-model';
import type { StructureTreeActions } from '../workspace/StructureTree';
import type { CharacterTemplateKind, CharacterAppearanceRow } from '../characters/character-card-hub';
import { ItemCardPanel, WorldPanel } from '../world';
import { TermCardPanel } from '../world/TermCardPanel';
import { FactionCardPanel } from '../world/FactionCardPanel';
import { LocationCardPanel } from '../world/LocationCardPanel';
import type { WorldEntryType } from '../world/WorldPanel';

export interface ShellViewContentProps {
  readonly viewId: ShellViewId;
  readonly viewContent?: Partial<Record<ShellViewId, ReactNode>>;
  readonly projectTitle: string;
  readonly currentProjectId: string | null;
  readonly currentSceneId: string | null;
  readonly activeSceneText: string;
  readonly activeTheme: ThemeName;
  readonly activeAutonomyLevel: AutonomyLevel;
  readonly activeCharacterId: string | null;
  readonly activeCharacterCardTab: CharacterCardTab;
  readonly activeOutlineSubTab: OutlineSubTab;
  readonly activeWorldTab: WorldCardTab;
  readonly activeReviewTab: ReviewTab;
  readonly activeSettingsTab: SettingsTab;
  readonly activeVisualizationTab: VisualizationTab;
  readonly activeEntryType?: WorldEntryType;
  readonly onSetActiveCharacterCardTab: (tab: CharacterCardTab) => void;
  readonly onSetActiveOutlineSubTab: (tab: OutlineSubTab) => void;
  readonly onSetActiveWorldTab: (tab: WorldCardTab) => void;
  readonly onSetActiveReviewTab: (tab: ReviewTab) => void;
  readonly onSetActiveSettingsTab: (tab: SettingsTab) => void;
  readonly onSetActiveVisualizationTab: (tab: VisualizationTab) => void;
  readonly onSetActiveCharacterId: (characterId: string | null) => void;
  readonly onSetActiveTheme: (theme: ThemeName) => void;
  readonly onSelectCharacter?: (characterId: string) => void;
  readonly onRestoreSnapshot?: (snapshotId: string) => void | Promise<void>;
  readonly onLocateIssue: (location: IssueLocationPayload) => void;
  readonly onSwitchToWriting: () => void;
  readonly nodes: readonly StructureNode[];
  readonly selectedNodeId: string | null;
  readonly selectedSceneNarrativeOrder?: number;
  readonly structureActions: StructureTreeActions;
  readonly characterCards: readonly CharacterCard[];
  readonly stateEvents: StateEventStream;
  readonly relationEvents?: readonly RelationshipChangeEvent[];
  readonly relationConflicts?: readonly RelationConflict[];
  readonly characterNamesById: Readonly<Record<string, string>>;
  readonly activeSuggestion?: import('../../core/diff/suggestion-block').SuggestionBlock;
  readonly onAcceptSuggestion?: (suggestion: import('../../core/diff/suggestion-block').SuggestionBlock, acceptedText: string) => void;
  readonly onRejectSuggestion?: (suggestion: import('../../core/diff/suggestion-block').SuggestionBlock) => void;
  readonly onPartialAcceptSuggestion?: (suggestion: import('../../core/diff/suggestion-block').SuggestionBlock, acceptance: import('../../core/diff/suggestion-block').PartialAcceptance) => void;
  readonly onUpdateCard?: (characterId: string, change: import('../characters/CharacterCardEditor').CharacterCardChange) => void;
  readonly onAddStateEvent?: (event: import('../../core/character/state-event-stream').StateEvent) => void;
  readonly onDeleteStateEvent?: (eventId: string) => void;
  readonly onAddRelationEvent?: (event: RelationshipChangeEvent) => void;
  readonly onDeleteRelationEvent?: (eventId: string) => void;
  readonly globalRenameTexts?: readonly { readonly label: string; readonly text: string }[];
  readonly onRequestGlobalRename?: (characterId: string, nextCanonicalName: string) => void;
  readonly onRequestGlobalRenameWithAlias?: (characterId: string, nextCanonicalName: string, includeOldNameAsAlias: boolean) => void;
  readonly onCreateFromTemplate?: (templateKind: CharacterTemplateKind, displayName: string) => void;
  readonly onDeriveCharacter?: (sourceCharacterId: string, displayName: string) => void;
  readonly appearanceRowsByCharacter?: Readonly<Record<string, readonly CharacterAppearanceRow[]>>;
  readonly cardImportExportItems?: readonly { readonly kind: import('../characters/card-import-export').CardKind; readonly card: import('../characters/card-import-export').AnyCard }[];
  readonly onImportCards?: (cards: readonly { readonly kind: import('../characters/card-import-export').CardKind; readonly card: import('../characters/card-import-export').AnyCard }[]) => void;
  readonly onExportCards?: (documents: readonly { readonly format: 'json' | 'markdown'; readonly text: string }[]) => void;
  readonly outline?: ShellOutlineData;
  readonly world?: ShellWorldData;
  readonly review?: ShellReviewData;
  readonly history?: ShellHistoryData;
  readonly stats?: ShellStatsData;
  readonly export?: ShellExportData;
  readonly settings?: ShellSettingsData;
  readonly visualization?: ShellVisualizationData;
  readonly workspaceStore: WorkspaceStore;
}

export function ShellViewContent(props: ShellViewContentProps) {
  const {
    visualization, onSelectCharacter, onRestoreSnapshot,
    viewId, viewContent, projectTitle, currentProjectId, currentSceneId, activeSceneText,
    activeTheme, activeAutonomyLevel, activeCharacterId, activeCharacterCardTab,
    activeOutlineSubTab, activeWorldTab, activeReviewTab, activeSettingsTab,
    activeVisualizationTab, onSetActiveCharacterCardTab, onSetActiveOutlineSubTab,
    onSetActiveWorldTab, onSetActiveReviewTab, onSetActiveSettingsTab,
    onSetActiveVisualizationTab, onSetActiveCharacterId, onSetActiveTheme,
    onLocateIssue, onSwitchToWriting, nodes, selectedNodeId, selectedSceneNarrativeOrder,
    structureActions, characterCards, stateEvents, characterNamesById,
    activeSuggestion, onAcceptSuggestion, onRejectSuggestion, onPartialAcceptSuggestion,
    onUpdateCard, onAddStateEvent, onDeleteStateEvent,
    workspaceStore,
  } = props;
  const handleLocateIssue = (location: IssueLocationPayload) => {
    const targetNode = location.sceneId === null
      ? nodes.find((node) => node.narrativeOrder === location.narrativeOrder)
      : nodes.find((node) => node.nodeId === location.sceneId);
    onLocateIssue(location);
    if (targetNode === undefined) {
      return;
    }
    structureActions.onSelectNode(targetNode.nodeId);
    onSwitchToWriting();
  };
  const visualizationStrip = (
    <VisualizationStrip
      activeTab={activeVisualizationTab}
      onTabChange={onSetActiveVisualizationTab}
      visualizationData={props.visualization}
      defaultCharacters={characterCards}
      defaultRelations={relationshipInputsFromCards(characterCards)}
      defaultTimelineEvents={timelineInputsFromNodes(nodes)}
    />
  );
  const reviewQueueFromSuggestion: readonly ReviewQueueItem[] =
    activeSuggestion === undefined
      ? []
      : [{ itemId: activeSuggestion.id, riskLevel: 'high', suggestion: activeSuggestion }];
  const override = viewContent?.[viewId];
  if (override !== undefined) {
    return override;
  }
  const {
    outline, world, review, history, stats, export: exportData, settings,
    relationEvents, relationConflicts, globalRenameTexts,
    onRequestGlobalRename, onRequestGlobalRenameWithAlias,
    onCreateFromTemplate, onDeriveCharacter, appearanceRowsByCharacter,
    cardImportExportItems, onImportCards, onExportCards,
    onAddRelationEvent, onDeleteRelationEvent,
  } = props;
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
                  onClick={() => onSetActiveOutlineSubTab(tab.id)}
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
                  onClick={() => onSetActiveCharacterCardTab(tab.id)}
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
                onSetActiveCharacterId(characterId);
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
              <RelationConflictNotice conflicts={relationConflicts ?? []} characterNamesById={characterNamesById} />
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
                  onClick={() => onSetActiveWorldTab(tab.id)}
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
                  onClick={() => onSetActiveReviewTab(tab.id)}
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
                bookScanReport={review?.bookScanReport}
                ruleSettings={review?.ruleSettings}
                onToggleRule={review?.onToggleRule}
                onChangeRuleSeverity={review?.onChangeRuleSeverity}
                onRestoreRuleSuppressedKey={review?.onRestoreRuleSuppressedKey}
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
            retentionPolicy={history?.retentionPolicy}
            onRetentionPolicyChange={history?.onRetentionPolicyChange}
            onApplyRetentionPolicy={history?.onApplyRetentionPolicy}
            onToggleSnapshotLock={history?.onToggleSnapshotLock}
            cardSnapshotArchives={history?.cardSnapshotArchives}
            onArchiveCardSnapshot={history?.onArchiveCardSnapshot}
            onRestoreCardSnapshot={history?.onRestoreCardSnapshot}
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
                  onClick={() => onSetActiveSettingsTab(tab.id)}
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
                  onSetActiveTheme(nextTheme);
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
}
