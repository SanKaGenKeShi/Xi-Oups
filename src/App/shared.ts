import type { NodeStatus, StructureNode } from '../core/workspace/project-model';
import type { FormatPreset } from '../core/manuscript/format-preset';
import type { ExportFormatId } from '../features/export/ExportPanel';
import type { SuggestionBlock, PartialAcceptance } from '../core/diff/suggestion-block';
import type { CharacterCard } from '../core/character/character-card';
import type { StateEventStream } from '../core/character/state-event-stream';
import type { ActBlueprint, SceneCard } from '../core/outline/scene-card';
import type { ForeshadowEntry } from '../core/outline/foreshadow-tracker';
import type { ItemCard } from '../core/item/item-card';
import type { PossessionEvent } from '../core/item/possession-stream';
import type { LocationCard } from '../core/world/location-card';
import type { FactionCard } from '../core/world/faction-card';
import type { WorldRule } from '../core/world/world-rules';
import type { TermCard } from '../core/world/term-card';
import type { PlotLine } from '../core/outline/plot-line';
import type { InlineAnnotation } from '../core/manuscript/annotation-model';
import type { RelationshipChangeEvent } from '../core/character/relation-events';
import type { ScrapbookEntry } from '../core/world/scrapbook-capture';
import type { PromptTemplate } from '../core/ai/prompt-template';
import type { AutomationRule } from '../core/ai/automation-rule';
import type { ConsistencyIssue } from '../core/consistency/rule-engine';
import type { ImportStructureNodePreview, ManuscriptSearchHit } from '../platform/commands';

export const AUTOSAVE_DEBOUNCE_MS = 2500;
export const CONTEXT_TOKEN_BUDGET = 4096;
export const CONTEXT_RESERVED_OUTPUT_TOKENS = 512;
export const DEFAULT_AI_PROVIDER_ID = 'deepseek';
export const MAX_UNDO_HISTORY = 40;
export const MAX_SEARCH_HITS = 50;
export const KEYMAP_STORAGE_KEY = 'xiopus.keymap.bindings.v1';
export const CONTEXT_PRESET_STORAGE_KEY = 'xiopus.context.presets.v1';
export const PROVIDER_IDS = ['deepseek', 'openai', 'anthropic', 'qwen', 'moonshot', 'zhipu'] as const;
export const CARD_STATUS_SET = new Set<NodeStatus>([
  'concept', 'draft', 'first_draft_complete', 'revising', 'needs_patch', 'finalized', 'discarded',
]);
export const DEFAULT_EXPORT_TARGET_EXTENSIONS: Readonly<Record<ExportFormatId, string>> = {
  txt: 'txt', markdown: 'md', docx: 'docx', epub: 'epub', pdf: 'pdf',
  fountain: 'fountain', fdx: 'fdx', 'storyboard-csv': 'csv',
};

export interface WorkspaceProject {
  readonly projectId: string;
  readonly title: string;
  readonly projectDirectory: string;
  readonly creationMode: 'novel' | 'screenplay' | 'hybrid';
  readonly formatPresetId: string;
  readonly updatedAt: string | null;
}

export interface BackendProbeState {
  readonly statusText: string;
  readonly fts5Text: string;
  readonly errorText: string | null;
}

export interface UndoEntry {
  readonly sceneId: string;
  readonly beforeText: string;
  readonly afterText: string;
}

export interface SnapshotRetentionPolicyState {
  readonly maxCountPerScene: number;
  readonly retainDays: number;
  readonly keepLocked: boolean;
}

export interface CardBundle {
  readonly characterCards: readonly CharacterCard[];
  readonly stateEvents: StateEventStream;
  readonly sceneCards: Record<string, SceneCard>;
  readonly blueprints: readonly ActBlueprint[];
  readonly foreshadows: readonly ForeshadowEntry[];
  readonly itemCards: readonly ItemCard[];
  readonly possessionEvents: readonly PossessionEvent[];
  readonly locationCards: readonly LocationCard[];
  readonly factionCards: readonly FactionCard[];
  readonly worldRules: readonly WorldRule[];
  readonly termCards: readonly TermCard[];
  readonly plotLines: readonly PlotLine[];
  readonly annotations: readonly InlineAnnotation[];
  readonly relationEvents: readonly RelationshipChangeEvent[];
  readonly scrapbookEntries: readonly ScrapbookEntry[];
  readonly suppressedReviewKeys: readonly string[];
  readonly promptTemplates?: readonly PromptTemplate[];
  readonly automationRules?: readonly AutomationRule[];
}

export interface SearchState {
  readonly query: string;
  readonly replacementText: string;
  readonly useRegex: boolean;
  readonly matchWholeWord: boolean;
  readonly fromNarrativeOrder: string;
  readonly toNarrativeOrder: string;
  readonly hits: readonly ManuscriptSearchHit[];
  readonly selectedHitIds: readonly string[];
  readonly previewOnly: boolean;
  readonly totalCount: number;
  readonly undoSnapshotId: string | null;
  readonly statusText: string | null;
}

export interface ExternalImportState {
  readonly sourcePath: string;
  readonly format: 'markdown' | 'txt' | 'fountain' | 'fdx';
  readonly encoding: 'auto' | 'utf-8' | 'gb18030' | 'utf-16le' | 'utf-16be';
  readonly preview: {
    readonly importPreviewId: string;
    readonly detectedEncoding: string;
    readonly nodes: readonly ImportStructureNodePreview[];
  } | null;
  readonly statusText: string | null;
}

export interface SavedContextPresetRecord {
  readonly presetName: string;
  readonly excludedSegmentIds: readonly string[];
}

export interface ExportManuscriptInput {
  readonly projectTitle: string;
  readonly nodes: readonly StructureNode[];
  readonly sceneTextByNode: Readonly<Record<string, string>>;
  readonly formatPresets: readonly FormatPreset[];
}

export interface AutomationEventEmitter {
  (eventType: 'scene_saved' | 'chapter_completed' | 'suggestion_accepted' | 'card_updated' | 'consistency_issue_found' | 'schedule_tick'): void;
}

export interface BookScanState {
  readonly issues: readonly ConsistencyIssue[];
  readonly suppressionKeys: readonly string[];
  readonly statusText: string | null;
}

export type SuggestionDecisionCallbacks = {
  readonly onAcceptSuggestion?: (suggestion: SuggestionBlock, acceptedText: string) => void;
  readonly onRejectSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onPartialAcceptSuggestion?: (suggestion: SuggestionBlock, acceptance: PartialAcceptance) => void;
};
