import type { DialoguePolishTask, VoiceConsistencyScore } from '../../core/ai/dialogue-polish';
import type {
  CharacterCard,
  CharacterRelationEntry,
} from '../../core/character/character-card';
import type { AutomationRule } from '../../core/ai/automation-rule';
import type { PromptTemplate } from '../../core/ai/prompt-template';
import type { ReviewIssue, ReviewReport } from '../../core/ai/review-report';
import type { BookScanMode } from '../../core/consistency/book-scan';
import type { ConsistencyIssue, SceneTimelineEntry } from '../../core/consistency/rule-engine';
import type { SuggestionBlock } from '../../core/diff/suggestion-block';
import type { ExportManuscript } from '../../core/export/export-options';
import type { WebNovelSplitResult } from '../../core/export/web-novel-adapter';
import type { InlineAnnotation } from '../../core/manuscript/annotation-model';
import type { PlotLine } from '../../core/outline/plot-line';
import type { ItemCard } from '../../core/item/item-card';
import type { PossessionEvent } from '../../core/item/possession-stream';
import type { ActBlueprint, SceneCard } from '../../core/outline/scene-card';
import type { ForeshadowEntry } from '../../core/outline/foreshadow-tracker';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import type { FactionCard } from '../../core/world/faction-card';
import type { LocationCard } from '../../core/world/location-card';
import type { TermCard } from '../../core/world/term-card';
import type { ScrapbookCaptureDraft, ScrapbookEntry } from '../../core/world/scrapbook-capture';
import type { WorldRule } from '../../core/world/world-rules';
import type { KeymapBindingView } from '../editor/editor-ui';
import type { ExportFormatId, ExportLayoutOptions, WebNovelExportOptions } from '../export/ExportPanel';
import type { SnapshotListItem } from '../history/snapshot-ui';
import type { OutlineCardViewMode, OutlineViewMode } from '../outline/OutlinePanel';
import type { OutlineGenerationConfirmation, OutlineGenerationRequestPayload } from '../outline/OutlineGenerationPanel';
import type { PlotLineCreateDraft } from '../outline/PlotLinePanel';
import type { CharacterOption } from '../outline/SceneCardEditor';
import type { AnnotationSelection } from '../interaction/annotation-editor';
import type { CredentialProviderStatus, EditorPaperSettings } from '../settings/SettingsPanel';
import type {
  DailyGoalState,
  DailyWritingRecord,
  LengthComparisonSegment,
  WordCountBreakdown,
  WordCountMetrics,
  WordCountReport,
} from '../stats/StatsPanel';
import type {
  AppearanceMatrixCell,
  CharacterGraphNodeInput,
  CharacterRelationInput,
  PacingPoint,
  TimelineEventInput,
} from '../visualization';
import type { SettingNetworkEntity, SettingNetworkReference } from '../visualization/setting-network-graph';
import type {
  WorldEntrySummary,
  WorldPanelLocationDraftContext,
  WorldPanelScrapbookCaptureContext,
} from '../world/WorldPanel';
import type { ThemeName } from '../app-state/store-types';
import type { ContrastMode } from '../theme/contrast-mode';
import type { ReviewQueueItem } from '../interaction';
import type {
  ReviewQueueActTitleCandidate,
  ReviewQueueIdentityFactCandidate,
  ReviewQueueSummaryCandidate,
} from '../interaction/review-queue';

export type ShellViewId =
  | 'writing'
  | 'outline'
  | 'characters'
  | 'world'
  | 'review'
  | 'history'
  | 'stats'
  | 'export'
  | 'settings';

export const SHELL_VIEWS: readonly { readonly id: ShellViewId; readonly label: string }[] = [
  { id: 'writing', label: '写作' },
  { id: 'outline', label: '大纲' },
  { id: 'characters', label: '角色卡' },
  { id: 'world', label: '世界设定' },
  { id: 'review', label: '审稿与待办' },
  { id: 'history', label: '快照历史' },
  { id: 'stats', label: '统计' },
  { id: 'export', label: '导出' },
  { id: 'settings', label: '设置' },
];

export type WorldCardTab = 'overview' | 'items' | 'locations' | 'factions' | 'terms' | 'network';
export type ReviewTab = 'consistency' | 'queue' | 'report' | 'dialogue' | 'annotations';
export type VisualizationTab = 'none' | 'graph' | 'timeline' | 'appearance' | 'pacing' | 'setting-network';
export type SettingsTab = 'settings' | 'prompts' | 'automation' | 'custom-format';
export type CharacterCardTab = 'card' | 'import-export';
export type OutlineSubTab = 'outline' | 'plot-lines' | 'generation';

export interface ShellOutlineData {
  readonly sceneCard: SceneCard | null;
  readonly blueprints?: readonly ActBlueprint[];
  readonly foreshadows?: readonly ForeshadowEntry[];
  readonly maxNarrativePositions?: number;
  readonly onSelectNode?: (nodeId: string) => void;
  readonly onSceneCardChange?: (updatedCard: SceneCard) => void;
  readonly onExpandToManuscript?: (card: SceneCard) => void;
  readonly onBlueprintChange?: (updatedBlueprint: ActBlueprint) => void;
  readonly onCreateBlueprint?: (blueprint: ActBlueprint) => void;
  readonly onCreateForeshadow?: (entry: ForeshadowEntry) => void;
  readonly onUpdateForeshadow?: (entry: ForeshadowEntry) => void;
  readonly onDeleteForeshadow?: (foreshadowId: string) => void;
  readonly overdueWarnings?: readonly string[];
  readonly onChangeViewMode?: (
    viewMode: OutlineViewMode,
    cardViewMode: OutlineCardViewMode,
  ) => void;
  readonly onReorderNodes?: (draggedNodeId: string, targetNodeId: string) => void;
  readonly onChangeNodeStatus?: (nodeId: string, status: NodeStatus) => void;
  readonly plotLines?: readonly PlotLine[];
  readonly onCreatePlotLine?: (draft: PlotLineCreateDraft) => void;
  readonly onUpdatePlotLine?: (plotLine: PlotLine) => void;
  readonly onAttachScene?: (plotLineId: string, nodeId: string) => void;
  readonly onDetachScene?: (plotLineId: string, nodeId: string) => void;
  readonly onRequestStepDraft?: (request: OutlineGenerationRequestPayload) => void;
  readonly streamedDraft?: string;
  readonly streamingStepId?: OutlineGenerationConfirmation['stepId'];
  readonly onConfirmStepDraft?: (confirmation: OutlineGenerationConfirmation) => void;
  readonly onRejectStepDraft?: (stepId: OutlineGenerationConfirmation['stepId']) => void;
}

export interface ShellWorldData {
  readonly entries?: readonly WorldEntrySummary[];
  readonly activeEntryType?: WorldEntrySummary['entryType'];
  readonly ruleVisibility?: 'all' | 'few' | 'author';
  readonly selectedRuleId?: string | null;
  readonly items?: readonly ItemCard[];
  readonly possessionEvents?: readonly PossessionEvent[];
  readonly locations?: readonly LocationCard[];
  readonly factions?: readonly FactionCard[];
  readonly worldRules?: readonly WorldRule[];
  readonly selectedItemId?: string | null;
  readonly selectedLocationId?: string | null;
  readonly selectedFactionId?: string | null;
  readonly selectedTermId?: string | null;
  readonly termCards?: readonly TermCard[];
  readonly onEntryTypeSelect?: (entryType: WorldEntrySummary['entryType']) => void;
  readonly onQuickCapture?: (entryType: WorldEntrySummary['entryType']) => void;
  readonly onEntryOpen?: (entry: WorldEntrySummary) => void;
  readonly onRuleVisibilityChange?: (visibility: 'all' | 'few' | 'author') => void;
  readonly onScrapbookDragStart?: (entryId: string) => void;
  readonly onSelectItem?: (itemId: string) => void;
  readonly onCreateItem?: () => void;
  readonly onUpdateItem?: (itemId: string, patch: Partial<ItemCard>) => void;
  readonly onAddPossessionEvent?: (event: PossessionEvent) => void;
  readonly onSelectLocation?: (locationId: string) => void;
  readonly onUpdateLocation?: (card: LocationCard) => void;
  readonly onSelectFaction?: (factionId: string) => void;
  readonly onUpdateFaction?: (card: FactionCard) => void;
  readonly onCreateFaction?: () => void;
  readonly onCreateScrapbook?: (text: string) => void;
  readonly onCreateRule?: (rule: WorldRule) => void;
  readonly onUpdateRule?: (rule: WorldRule) => void;
  readonly onDeleteRule?: (ruleId: string) => void;
  readonly onSelectTerm?: (termId: string) => void;
  readonly onCreateTerm?: (card: TermCard) => void;
  readonly onUpdateTerm?: (card: TermCard) => void;
  readonly onDeleteTerm?: (termId: string) => void;
  readonly locationCards?: readonly LocationCard[];
  readonly onCreateLocationFromDraft?: (card: LocationCard) => void;
  readonly locationDraftContext?: WorldPanelLocationDraftContext;
  readonly onCaptureScrapbookEntry?: (entry: ScrapbookEntry) => void;
  readonly scrapbookCaptureContext?: WorldPanelScrapbookCaptureContext;
  readonly onScrapbookDraftChange?: (draft: ScrapbookCaptureDraft) => void;
}

export interface ShellReviewData {
  readonly issues?: readonly ConsistencyIssue[];
  readonly scenes?: readonly SceneTimelineEntry[];
  readonly suppressedKeys?: readonly string[];
  readonly reviewQueueItems?: readonly ReviewQueueItem[];
  readonly onLocateOriginal?: (issue: ConsistencyIssue) => void;
  readonly onSuppressIssues?: (keys: readonly string[]) => void;
  readonly onRestoreSuppressedKey?: (key: string) => void;
  readonly onAcceptFact?: (fact: import('../../core/consistency/incremental-fact-validator').IncrementalFact) => void;
  readonly onRejectFact?: (fact: import('../../core/consistency/incremental-fact-validator').IncrementalFact) => void;
  readonly onBatchApproveLowRisk?: (itemIds: readonly string[]) => void;
  readonly onAcceptSummary?: (candidate: ReviewQueueSummaryCandidate) => void;
  readonly onRejectSummary?: (candidate: ReviewQueueSummaryCandidate) => void;
  readonly onAcceptActTitle?: (candidate: ReviewQueueActTitleCandidate) => void;
  readonly onRejectActTitle?: (candidate: ReviewQueueActTitleCandidate) => void;
  readonly onAcceptIdentityFact?: (candidate: ReviewQueueIdentityFactCandidate) => void;
  readonly onRejectIdentityFact?: (candidate: ReviewQueueIdentityFactCandidate) => void;
  readonly reviewReport?: ReviewReport | null;
  readonly onIssueToSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onLocateReviewIssue?: (issue: ReviewIssue) => void;
  readonly onSuppressReviewIssue?: (suppressionKey: string) => void;
  readonly dialoguePolishTask?: DialoguePolishTask;
  readonly dialogueVoiceScore?: VoiceConsistencyScore;
  readonly onDialogueCandidateSelected?: (candidate: string, score: VoiceConsistencyScore) => void;
  readonly onDialogueSubmitSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onDialogueLocalError?: (message: string) => void;
  readonly annotations?: readonly InlineAnnotation[];
  readonly annotationSelection?: AnnotationSelection;
  readonly annotationAuthor?: string;
  readonly onCreateAnnotation?: (annotation: InlineAnnotation) => void;
  readonly onUpdateAnnotation?: (annotation: InlineAnnotation) => void;
  readonly onDeleteAnnotation?: (annotationId: string) => void;
  readonly onJumpToAnnotation?: (target: import('../interaction/annotation-ui').AnnotationJumpTarget) => void;
  readonly onScanBook?: (mode: BookScanMode) => void;
  readonly bookScanReport?: import('../../core/consistency/book-scan').BookScanReport | null;
  readonly ruleSettings?: readonly import('../../core/consistency/rule-settings').RuleSetting[];
  readonly onToggleRule?: (ruleId: string, enabled: boolean) => void;
  readonly onChangeRuleSeverity?: (ruleId: string, severity: 'error' | 'warning' | 'info') => void;
  readonly onRestoreRuleSuppressedKey?: (ruleId: string, suppressionKey: string) => void;
}

export interface ShellHistoryData {
  readonly snapshots?: readonly SnapshotListItem[];
  readonly onNamedCheckpoint?: (sceneId: string, label: string) => void;
  readonly onCompareSnapshot?: (snapshotId: string, otherSnapshotId?: string) => void;
  readonly onRestoreSnapshot?: (snapshotId: string) => void;
  readonly onBeforeRestoreBackup?: (snapshotId: string) => void;
  readonly retentionPolicy?: import('../history/snapshot-ui').SnapshotRetentionPolicy;
  readonly onRetentionPolicyChange?: (policy: import('../history/snapshot-ui').SnapshotRetentionPolicy) => void;
  readonly onApplyRetentionPolicy?: (snapshotIds: readonly string[]) => void;
  readonly onToggleSnapshotLock?: (snapshotId: string, locked: boolean) => void;
  readonly cardSnapshotArchives?: readonly import('../history/snapshot-ui').CardSnapshotArchive[];
  readonly onArchiveCardSnapshot?: () => void;
  readonly onRestoreCardSnapshot?: (manifestHash: string) => void;
}

export interface ShellStatsData {
  readonly wordCounts?: WordCountBreakdown;
  readonly dailyGoalWords?: number;
  readonly dailyGoalMinutes?: number;
  readonly dailyRecords?: readonly DailyWritingRecord[];
  readonly pacingPoints?: readonly PacingPoint[];
  readonly onDailyGoalChange?: (goal: { words: number; minutes?: number }) => void;
  readonly onOpenPacingCurve?: () => void;
  readonly wordCountMetrics?: WordCountMetrics;
  readonly lengthComparison?: readonly LengthComparisonSegment[];
  readonly savedDailyGoal?: DailyGoalState;
  readonly onExportWordCountReport?: (report: WordCountReport) => void;
}

export interface ShellExportData {
  readonly selectedFormat?: ExportFormatId;
  readonly layoutOptions?: ExportLayoutOptions;
  readonly isExporting?: boolean;
  readonly isBackingUp?: boolean;
  readonly onFormatChange?: (format: ExportFormatId) => void;
  readonly onLayoutOptionsChange?: (options: ExportLayoutOptions) => void;
  readonly onExportRequested?: (format: ExportFormatId, options: ExportLayoutOptions) => void;
  readonly onProjectArchiveRequested?: () => void;
  readonly manuscript?: ExportManuscript;
  readonly webNovelOptions?: WebNovelExportOptions;
  readonly onWebNovelOptionsChange?: (options: WebNovelExportOptions) => void;
  readonly onWebNovelExport?: (
    result: WebNovelSplitResult,
    options: WebNovelExportOptions,
  ) => void;
}

export interface ShellSettingsData {
  readonly editorPaper?: EditorPaperSettings;
  readonly keymapBindings?: readonly KeymapBindingView[];
  readonly credentialProviders?: readonly CredentialProviderStatus[];
  readonly onThemeChange?: (themeName: ThemeName) => void;
  readonly onEditorPaperChange?: (paper: EditorPaperSettings) => void;
  readonly onKeymapBindingChange?: (commandId: string, hotkey: string) => void;
  readonly onCredentialManageRequested?: (providerId: string) => void;
  readonly onIntegrityCheckRequested?: () => void;
  readonly onTestProviderConnection?: (providerId: string, baseUrl?: string) => void;
  readonly onCustomBaseUrlChange?: (providerId: string, baseUrl: string) => void;
  readonly onPersistKeymap?: (bindings: readonly KeymapBindingView[]) => void;
  readonly onPersistEditorPaper?: (paper: EditorPaperSettings) => void;
  readonly promptTemplates?: readonly PromptTemplate[];
  readonly selectedPromptTemplateId?: string | null;
  readonly onSelectPromptTemplate?: (templateId: string) => void;
  readonly onSavePromptTemplate?: (template: PromptTemplate) => void;
  readonly onRenderPromptPreview?: (systemPrompt: string, delimiter: string | null) => void;
  readonly automationRules?: readonly AutomationRule[];
  readonly onToggleAutomationRule?: (ruleId: string, enabled: boolean) => void;
  readonly onSaveAutomationRule?: (rule: AutomationRule) => void;
  readonly contrastMode?: ContrastMode;
  readonly onContrastModeChange?: (mode: ContrastMode) => void;
}

export interface ShellVisualizationData {
  readonly graphCharacters?: readonly CharacterGraphNodeInput[];
  readonly graphRelations?: readonly CharacterRelationInput[];
  readonly timelineEvents?: readonly TimelineEventInput[];
  readonly appearanceCells?: readonly AppearanceMatrixCell[];
  readonly pacingPoints?: readonly PacingPoint[];
  readonly onGraphDisplayModeChange?: (displayMode: 'public' | 'true') => void;
  readonly onPageChange?: (page: { actId: string | null; sequenceId: string | null }) => void;
  readonly onEventSelect?: (eventId: string) => void;
  readonly settingNetworkEntities?: readonly SettingNetworkEntity[];
  readonly settingNetworkReferences?: readonly SettingNetworkReference[];
  readonly settingNetworkMaxNodes?: number;
  readonly settingNetworkShowMiniMap?: boolean;
  readonly onSelectSettingEntity?: (entityId: string) => void;
  readonly timeline?: import('../visualization/story-time-adapter').DualAxisTimelinePreparedProps;
  readonly structureHealth?: import('../visualization/statistics-charts').StructureHealthPanelProps;
}

export function characterOptionsFromCards(
  cards: readonly CharacterCard[],
): readonly CharacterOption[] {
  return cards.map((card) => ({
    characterId: card.id,
    canonicalName: card.canonicalName,
  }));
}

export function characterNamesByIdFromCards(
  cards: readonly CharacterCard[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(cards.map((card) => [card.id, card.canonicalName]));
}

export function characterNamesFromCards(cards: readonly CharacterCard[]): readonly string[] {
  return cards.map((card) => card.canonicalName);
}

export function relationshipInputsFromCards(
  cards: readonly CharacterCard[],
): readonly CharacterRelationInput[] {
  const relations: CharacterRelationInput[] = [];
  for (const card of cards) {
    for (const relation of card.relationLayer as readonly CharacterRelationEntry[]) {
      relations.push({
        relationId: relation.id,
        sourceCharacterId: card.id,
        targetCharacterId: relation.targetCharacterId,
        publicAttitude: relation.publicAttitude,
        trueAttitude: relation.trueAttitude,
        trustLevel: relation.trustLevel,
        powerDifference: relation.powerDifference,
        startActId: relation.startSceneId,
      });
    }
  }
  return relations;
}

export function timelineInputsFromNodes(
  nodes: readonly StructureNode[],
): readonly TimelineEventInput[] {
  return [...nodes]
    .filter((node) => node.levelKind === 'scene')
    .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
    .map((node) => ({
      eventId: node.nodeId,
      title: node.displayTitle,
      narrativeOrder: node.narrativeOrder,
      actId: node.parentNodeId,
    }));
}

export function sceneTimelineEntriesFromNodes(
  nodes: readonly StructureNode[],
): readonly SceneTimelineEntry[] {
  return [...nodes]
    .filter((node) => node.levelKind === 'scene')
    .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
    .map((node) => ({
      sceneId: node.nodeId,
      narrativeOrder: node.narrativeOrder,
      timeWindow: null,
    }));
}
