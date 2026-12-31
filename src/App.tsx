import type { ReviewQueueItem } from './features/interaction/review-queue';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { AppShell, type AppShellProps } from './features/app-shell';
import { useWorkspaceStore } from './features/app-state/workspace-store';
import type { PanelVisibility } from './features/app-state/store-types';
import type { AutonomyLevel } from './core/automation/autonomy-policy';
import { CharacterCardSchema, type CharacterCard } from './core/character/character-card';
import { buildGenerationPrompt, type GenerationMode } from './core/ai/generation-modes';
import { PromptTemplateSchema, renderPromptTemplate, validatePromptTemplate, type PromptTemplate } from './core/ai/prompt-template';
import { ReviewReportSchema, type ReviewIssue as AiReviewIssue, type ReviewReport } from './core/ai/review-report';
import { scoreDialogueVoiceConsistency, type DialoguePolishTask, type DialogueSample } from './core/ai/dialogue-polish';
import { diagnosePacing } from './core/consistency/pacing-diagnostics';
import { createKeymapRuntime, type KeymapRuntime } from './features/interaction/keymap-runtime';
import { wrapManuscriptForPrompt } from './core/context/prompt-guard';
import type { IncrementalFact } from './core/consistency/incremental-fact-validator';
import { appendOperationHistory, buildRetryOperationParams, queryOperationHistory, type OperationHistoryEntry } from './core/ai/operation-history';
import { generateInitialStructureTree } from './core/workspace/project-templates';
import type { ProjectWizardConfig } from './core/workspace/project-wizard';
import { buildGlobalRenamePlan, findUtf16Occurrences, previewGlobalRename, type GlobalRenameInputs } from './core/character/global-rename';
import { AutomationRuleSchema, type AutomationRule } from './core/ai/automation-rule';
import { StateEventSchema, type StateEvent, type StateEventStream } from './core/character/state-event-stream';
import { assembleSevenLayerContext } from './core/context/context-assembler';
import type { ContextLayer, LayerTextInput, LayeredContextSnapshot } from './core/context/context-assembler';
import type { ContextSegment } from './core/context/context-snapshot';
import { buildReviewIssueSummary, reviewIssueCounts, type ReviewBundleInput } from './core/consistency/review-inputs';
import { markSnapshotBeforeAcceptance, SuggestionBlockSchema, type PartialAcceptance, type SuggestionBlock } from './core/diff/suggestion-block';
import {
  exportStoryboardCsv, exportToDocxHtml, exportToEpubHtml, exportToFountain,
  exportToMarkdown, exportToTxt, resolveExportOptions,
  type ExportManuscript, type ExportOptions,
} from './core/export';
import { exportToFdx } from './core/export/fdx-exporter';
import { exportDocx } from './core/export/docx-exporter';
import { exportEpub } from './core/export/epub-exporter';
import { buildPrintableDocument } from './core/export/pdf-print-flow';
import { ItemCardSchema, type ItemCard } from './core/item/item-card';
import { PossessionEventSchema, type PossessionEvent } from './core/item/possession-stream';
import { assertValidFormatPreset, type FormatPreset } from './core/manuscript/format-preset';
import { ActBlueprintSchema, SceneCardSchema, type ActBlueprint, type SceneCard } from './core/outline/scene-card';
import { ForeshadowEntrySchema, type ForeshadowEntry } from './core/outline/foreshadow-tracker';
import { StructureNodeSchema, type NodeStatus, type StructureNode } from './core/workspace/project-model';
import { planFinalizationSnapshot, type ExistingSnapshot } from './core/workspace/finalization-policy';
import { detectOverdueForeshadows } from './core/outline/foreshadow-tracker';
import { FactionCardSchema, type FactionCard } from './core/world/faction-card';
import { LocationCardSchema, type LocationCard } from './core/world/location-card';
import { TermCardSchema, type TermCard } from './core/world/term-card';
import { WorldRuleSchema, type WorldRule } from './core/world/world-rules';
import { PlotLineSchema, type PlotLine } from './core/outline/plot-line';
import { computeAnchorHash, InlineAnnotationSchema, type InlineAnnotation } from './core/manuscript/annotation-model';
import { parseCardImportText, resolveCardImport, type AnyCard, type CardKind } from './features/characters/card-import-export';
import type { OutlineGenerationConfirmation, OutlineGenerationRequestPayload } from './features/outline/OutlineGenerationPanel';
import type { PlotLineCreateDraft } from './features/outline/PlotLinePanel';
import type { SettingNetworkEntity, SettingNetworkReference } from './features/visualization/setting-network-graph';
import { DEFAULT_SNAPSHOT_RETENTION_POLICY, isSnapshotLockToggleAllowed } from './features/history/snapshot-ui';
import {
  NODE_STATUS_LABELS,
  formatChineseProjectPath,
  type ResolvedDropTarget,
  type SmartViewDefinition,
  type StructureTreeActions,
} from './features/workspace';
import { ForeshadowBoard } from './features/outline';
import { SnapshotHistoryPanel } from './features/history/SnapshotHistoryPanel';
import { ProjectWizardPanel } from './features/workspace/ProjectWizardPanel';
import { MentionHoverCard } from './features/interaction/mention-hover-card';
import { buildMentionLookup, createMentionRegex, findMentionsInRanges } from './features/editor-infra/mention-decoration';
import { REASON_LABELS, type SnapshotListItem, type SnapshotReasonLabel } from './features/history/snapshot-ui';
import type { DailyWritingRecord, WordCountBreakdown } from './features/stats';
import { DEFAULT_EXPORT_LAYOUT_OPTIONS, ExportPanel, type ExportFormatId, type ExportLayoutOptions } from './features/export';
import { DEFAULT_WEB_NOVEL_EXPORT_OPTIONS, type WebNovelExportOptions } from './features/export/ExportPanel';
import { computeWordCountMetrics, type WordCountMetrics, type WordCountReport } from './features/stats/StatsPanel';
import { splitManuscriptForWebNovel } from './core/export/web-novel-adapter';
import { SettingsPanel, type CredentialProviderStatus, type EditorPaperSettings } from './features/settings';
import type { CharacterAppearanceRow } from './features/characters/character-card-hub';
import { DEFAULT_SHELL_EDITOR_PAPER } from './features/app-shell/shell-defaults';
import type { WorldEntrySummary } from './features/world';
import type { CharacterCardChange } from './features/characters';
import { createMentionEntriesFromCardBundle, createSearchRangeDecorations, type EditorAppearanceSettings, type MentionEntry } from './features/editor-infra';
import { EditorPanel } from './features/editor';
import type { EditorWritingMode } from './features/editor';
import type { DecorationSet } from '@codemirror/view';
import { platformClient, startAiStream, type AiStreamHandle } from './platform';
import type {
  AiStreamCompletion,
  TrashEntryPayload,
  SearchScope,
  CardFileRecord,
  ImportStructureNodePreview,
  ManuscriptSearchHit,
  ProjectSummary,
  WordCountBucket,
} from './platform/commands';
import commercialPresetJson from '../presets/formats/commercial.json';
import customTemplatePresetJson from '../presets/formats/custom-template.json';
import documentaryPresetJson from '../presets/formats/documentary.json';
import filmScreenplayPresetJson from '../presets/formats/film-screenplay.json';
import interactiveNarrativePresetJson from '../presets/formats/interactive-narrative.json';
import radioDramaPresetJson from '../presets/formats/radio-drama.json';
import shortDramaPresetJson from '../presets/formats/short-drama.json';
import stagePlayPresetJson from '../presets/formats/stage-play.json';
import storyboardPresetJson from '../presets/formats/storyboard.json';
import tvSeriesPresetJson from '../presets/formats/tv-series.json';
import './features/theme/theme.css';
import './App.css';

const FORMAT_PRESETS: readonly FormatPreset[] = [
  filmScreenplayPresetJson,
  tvSeriesPresetJson,
  shortDramaPresetJson,
  stagePlayPresetJson,
  storyboardPresetJson,
  commercialPresetJson,
  documentaryPresetJson,
  radioDramaPresetJson,
  interactiveNarrativePresetJson,
  customTemplatePresetJson,
].map((presetJson) => assertValidFormatPreset(presetJson));

const FILM_SCREENPLAY_PRESET = FORMAT_PRESETS[0];
const DEFAULT_EXPORT_TARGET_EXTENSIONS: Readonly<Record<ExportFormatId, string>> = {
  txt: 'txt',
  markdown: 'md',
  docx: 'docx.html',
  epub: 'epub.html',
  pdf: 'pdf.html',
  fountain: 'fountain',
  fdx: 'fdx',
  'storyboard-csv': 'csv',
};
const PROVIDER_IDS = ['deepseek', 'openai', 'anthropic', 'qwen', 'moonshot', 'zhipu'] as const;
const CARD_STATUS_SET = new Set<NodeStatus>(['concept', 'draft', 'first_draft_complete', 'revising', 'needs_patch', 'finalized', 'discarded']);

const AUTOSAVE_DEBOUNCE_MS = 2500;
const CONTEXT_TOKEN_BUDGET = 4096;
const CONTEXT_RESERVED_OUTPUT_TOKENS = 512;
const DEFAULT_AI_PROVIDER_ID = 'deepseek';
const MAX_UNDO_HISTORY = 40;
const MAX_SEARCH_HITS = 50;

interface WorkspaceProject {
  readonly projectId: string;
  readonly title: string;
  readonly projectDirectory: string;
  readonly creationMode: 'novel' | 'screenplay' | 'hybrid';
  readonly formatPresetId: string;
  readonly updatedAt: string | null;
}

interface BackendProbeState {
  readonly statusText: string;
  readonly fts5Text: string;
  readonly errorText: string | null;
}

interface UndoEntry {
  readonly sceneId: string;
  readonly beforeText: string;
  readonly afterText: string;
}

interface CardBundle {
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
  readonly suppressedReviewKeys: readonly string[];
  readonly promptTemplates?: readonly PromptTemplate[];
  readonly automationRules?: readonly AutomationRule[];
}

interface SearchState {
  readonly query: string;
  readonly replacementText: string;
  readonly useRegex: boolean;
  readonly matchWholeWord: boolean;
  readonly hits: readonly ManuscriptSearchHit[];
  readonly selectedHitIds: readonly string[];
  readonly previewOnly: boolean;
  readonly totalCount: number;
  readonly statusText: string | null;
}

interface ExternalImportState {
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

const EMPTY_CARD_BUNDLE: CardBundle = {
  characterCards: [],
  stateEvents: [],
  sceneCards: {},
  blueprints: [],
  foreshadows: [],
  itemCards: [],
  possessionEvents: [],
  locationCards: [],
  factionCards: [],
  worldRules: [],
  termCards: [],
  plotLines: [],
  annotations: [],
  suppressedReviewKeys: [],
};

const EMPTY_SEARCH_STATE: SearchState = {
  query: '',
  replacementText: '',
  useRegex: false,
  matchWholeWord: false,
  hits: [],
  selectedHitIds: [],
  previewOnly: true,
  totalCount: 0,
  statusText: null,
};

const EMPTY_IMPORT_STATE: ExternalImportState = {
  sourcePath: '',
  format: 'markdown',
  encoding: 'auto',
  preview: null,
  statusText: null,
};

const DEFAULT_KEYMAP_BINDINGS = [
  { commandId: 'save-scene', label: '保存当前场景', hotkey: 'Mod+S', enabled: true },
  { commandId: 'focus-mode', label: '专注模式', hotkey: 'Mod+Shift+F', enabled: true },
  { commandId: 'insert-mention', label: '插入角色指称', hotkey: 'Mod+@', enabled: true },
];

function sceneRelativePathForNode(node: StructureNode | null, nodeId: string): string {
  return node?.sceneFileRelativePath ?? `scenes/0002-${nodeId}.md`;
}

function buildSnapshot(
  sceneText: string,
  cards: readonly CharacterCard[],
  manualSegments: readonly ContextSegment[],
  stateEvents: StateEventStream,
  narrativeOrder: number,
  worldRules: readonly WorldRule[],
): LayeredContextSnapshot {
  const layerTexts: LayerTextInput[] = [
    ...manualSegments.map((segment) => ({ layer: 'task-instruction' as ContextLayer, text: segment.text, priority: segment.priority, indivisible: segment.indivisible, fixed: true })),
    ...cards.map((card) => ({ layer: 'viewpoint-full-card' as ContextLayer, text: `${card.canonicalName}：${card.identityLayer.occupation || '未设职业'}`, fixed: true })),
    ...worldRules.map((rule) => ({ layer: 'project-setting' as ContextLayer, text: `${rule.title}：${rule.ruleText}`, fixed: true })),
    { layer: 'surrounding-context' as ContextLayer, text: sceneText, fixed: false },
  ];
  return assembleSevenLayerContext({
    snapshotId: 'xiopus-workspace-context',
    modelId: '示例上下文快照',
    tokenBudget: CONTEXT_TOKEN_BUDGET,
    reservedOutputTokens: CONTEXT_RESERVED_OUTPUT_TOKENS,
    layerTexts,
    viewpointStateEvents: stateEvents,
    narrativeOrder,
  });
}

function slotToTaskKind(slotId: string): 'continue_writing' | 'consistency_review' | 'incremental_fact_extraction' | 'summary' {
  if (slotId === 'long-form-review') return 'consistency_review';
  if (slotId === 'card-fact-extraction') return 'incremental_fact_extraction';
  if (slotId === 'summary-extraction') return 'summary';
  return 'continue_writing';
}


function restoreCardBundleFromRecords(records: readonly CardFileRecord[]): {
  readonly bundle: CardBundle;
  readonly invalidCount: number;
} {
  const characterCards: CharacterCard[] = [];
  const sceneCards: Record<string, SceneCard> = {};
  const blueprints: ActBlueprint[] = [];
  const foreshadows: ForeshadowEntry[] = [];
  const itemCards: ItemCard[] = [];
  const locationCards: LocationCard[] = [];
  const factionCards: FactionCard[] = [];
  const worldRules: WorldRule[] = [];
  const termCards: TermCard[] = [];
  const plotLines: PlotLine[] = [];
  const annotations: InlineAnnotation[] = [];
  const promptTemplates: PromptTemplate[] = [];
  const automationRules: AutomationRule[] = [];
  const stateEvents: StateEvent[] = [];
  const possessionEvents: PossessionEvent[] = [];
  let suppressedReviewKeys: string[] = [];
  let invalidCount = 0;

  for (const record of records) {
    const content: unknown = record.content;
    switch (record.cardType) {
      case 'character': {
        const parsed = CharacterCardSchema.safeParse(content);
        if (parsed.success) {
          characterCards.push(parsed.data);
          if (Array.isArray(content) === false && typeof content === 'object' && content !== null) {
            const rawStateEvents = (content as Record<string, unknown>)['stateEvents'];
            if (Array.isArray(rawStateEvents)) {
              for (const rawEvent of rawStateEvents) {
                const event = StateEventSchema.safeParse(rawEvent);
                if (event.success) stateEvents.push(event.data);
                else invalidCount += 1;
              }
            }
          }
        } else invalidCount += 1;
        break;
      }
      case 'state_events': {
        if (Array.isArray(content)) {
          for (const rawEvent of content) {
            const parsed = StateEventSchema.safeParse(rawEvent);
            if (parsed.success) stateEvents.push(parsed.data);
            else invalidCount += 1;
          }
        } else if (typeof content === 'object' && content !== null && 'events' in content && Array.isArray(content.events)) {
          for (const rawEvent of content.events) {
            const parsed = StateEventSchema.safeParse(rawEvent);
            if (parsed.success) stateEvents.push(parsed.data);
            else invalidCount += 1;
          }
        }
        break;
      }
      case 'possession_events': {
        const rawEvents = Array.isArray(content)
          ? content
          : (typeof content === 'object' && content !== null && 'events' in content && Array.isArray(content.events) ? content.events : []);
        for (const rawEvent of rawEvents) {
          const parsed = PossessionEventSchema.safeParse(rawEvent);
          if (parsed.success) possessionEvents.push(parsed.data);
          else invalidCount += 1;
        }
        break;
      }
      case 'review_suppressions': {
        const rawKeys = typeof content === 'object' && content !== null && 'suppressedKeys' in content
          ? (content as { suppressedKeys: unknown }).suppressedKeys
          : content;
        if (Array.isArray(rawKeys)) {
          suppressedReviewKeys = rawKeys.filter((key): key is string => typeof key === 'string');
        }
        break;
      }
      case 'scene': {
        const parsed = SceneCardSchema.safeParse(content);
        if (parsed.success) sceneCards[parsed.data.nodeId] = parsed.data;
        else invalidCount += 1;
        break;
      }
      case 'act_blueprint': {
        const parsed = ActBlueprintSchema.safeParse(content);
        if (parsed.success) blueprints.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'foreshadow': {
        const parsed = ForeshadowEntrySchema.safeParse(content);
        if (parsed.success) foreshadows.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'item': {
        const parsed = ItemCardSchema.safeParse(content);
        if (parsed.success) itemCards.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'location': {
        const parsed = LocationCardSchema.safeParse(content);
        if (parsed.success) locationCards.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'faction': {
        const parsed = FactionCardSchema.safeParse(content);
        if (parsed.success) factionCards.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'plot_line': {
        const parsed = PlotLineSchema.safeParse(content);
        if (parsed.success) plotLines.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'annotation': {
        const parsed = InlineAnnotationSchema.safeParse(content);
        if (parsed.success) annotations.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'prompt_template': {
        const parsed = PromptTemplateSchema.safeParse(content);
        if (parsed.success) promptTemplates.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'automation_rule': {
        const parsed = AutomationRuleSchema.safeParse(content);
        if (parsed.success) automationRules.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'term': {
        const parsed = TermCardSchema.safeParse(content);
        if (parsed.success) termCards.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      case 'world_rule': {
        const parsed = WorldRuleSchema.safeParse(content);
        if (parsed.success) worldRules.push(parsed.data);
        else invalidCount += 1;
        break;
      }
      default:
        break;
    }
  }

  return {
    bundle: {
      characterCards,
      stateEvents,
      sceneCards,
      blueprints,
      foreshadows,
      itemCards,
      possessionEvents,
      locationCards,
      factionCards,
      worldRules,
      termCards,
      plotLines,
      annotations,
      suppressedReviewKeys,
      promptTemplates,
      automationRules,
    },
    invalidCount,
  };
}

function buildExportManuscript(
  projectTitle: string,
  nodes: readonly StructureNode[],
  sceneTextByNode: Readonly<Record<string, string>>,
): ExportManuscript {
  const ordered = [...nodes].sort((left, right) => left.narrativeOrder - right.narrativeOrder);
  const sceneEntries = ordered
    .filter((node) => node.levelKind === 'scene')
    .map((node) => ({
      sceneId: node.nodeId,
      title: node.displayTitle,
      relativePath: node.sceneFileRelativePath ?? undefined,
      text: sceneTextByNode[node.nodeId] ?? '',
    }));
  return {
    volumes: [{
      volumeId: 'default-volume',
      title: projectTitle,
      chapters: [{
        chapterId: 'default-chapter',
        title: projectTitle,
        scenes: sceneEntries,
      }],
    }],
  };
}

function renderExportContent(
  format: ExportFormatId,
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: ExportOptions,
): string | null {
  switch (format) {
    case 'txt': return exportToTxt(manuscript, options);
    case 'markdown': return exportToMarkdown(manuscript, options);
    case 'fountain': return exportToFountain(manuscript, preset, options);
    case 'storyboard-csv': return exportStoryboardCsv(manuscript, preset, options);
    case 'docx': return exportToDocxHtml(manuscript, options);
    case 'epub': return exportToEpubHtml(manuscript, options);
    case 'pdf': return buildPrintableDocument(manuscript, preset, options).html;
    case 'fdx': return exportToFdx(manuscript, preset, options);
  }
}

// 分块编码避免大字节数组展开为参数时触发栈溢出；不依赖 Node Buffer。
function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(''));
}

function suggestedExportTargetPath(projectDirectory: string, format: ExportFormatId): string {
  const directoryName = projectDirectory.split(/[\\/]/).filter(Boolean).pop() ?? 'manuscript';
  return `${projectDirectory}/exports/${directoryName}.${DEFAULT_EXPORT_TARGET_EXTENSIONS[format]}`;
}

// 主进程以 SHA-256(UTF-8 正文) 记录真源哈希，前端须使用同一算法才能判定外部修改。
function sha256HexUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const constants = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const bitLength = bytes.length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  const schedule = new Uint32Array(64);
  const rotateRight = (value: number, shift: number) => (value >>> shift) | (value << (32 - shift));
  for (let blockOffset = 0; blockOffset < paddedLength; blockOffset += 64) {
    for (let wordIndex = 0; wordIndex < 16; wordIndex += 1) {
      schedule[wordIndex] = view.getUint32(blockOffset + wordIndex * 4, false);
    }
    for (let wordIndex = 16; wordIndex < 64; wordIndex += 1) {
      const previous = schedule[wordIndex - 15];
      const earlier = schedule[wordIndex - 2];
      const sigma0 = rotateRight(previous, 7) ^ rotateRight(previous, 18) ^ (previous >>> 3);
      const sigma1 = rotateRight(earlier, 17) ^ rotateRight(earlier, 19) ^ (earlier >>> 10);
      schedule[wordIndex] = (schedule[wordIndex - 16] + sigma0 + schedule[wordIndex - 7] + sigma1) >>> 0;
    }
    let [alpha, beta, gamma, delta, epsilon, zeta, eta, theta] = state;
    for (let wordIndex = 0; wordIndex < 64; wordIndex += 1) {
      const sum1 = rotateRight(epsilon, 6) ^ rotateRight(epsilon, 11) ^ rotateRight(epsilon, 25);
      const choose = (epsilon & zeta) ^ (~epsilon & eta);
      const temp1 = (theta + sum1 + choose + constants[wordIndex] + schedule[wordIndex]) >>> 0;
      const sum0 = rotateRight(alpha, 2) ^ rotateRight(alpha, 13) ^ rotateRight(alpha, 22);
      const majority = (alpha & beta) ^ (alpha & gamma) ^ (beta & gamma);
      const temp2 = (sum0 + majority) >>> 0;
      theta = eta;
      eta = zeta;
      zeta = epsilon;
      epsilon = (delta + temp1) >>> 0;
      delta = gamma;
      gamma = beta;
      beta = alpha;
      alpha = (temp1 + temp2) >>> 0;
    }
    state[0] = (state[0] + alpha) >>> 0;
    state[1] = (state[1] + beta) >>> 0;
    state[2] = (state[2] + gamma) >>> 0;
    state[3] = (state[3] + delta) >>> 0;
    state[4] = (state[4] + epsilon) >>> 0;
    state[5] = (state[5] + zeta) >>> 0;
    state[6] = (state[6] + eta) >>> 0;
    state[7] = (state[7] + theta) >>> 0;
  }
  return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
}

function toWorkspaceProject(summary: ProjectSummary | {
  project_id: string;
  title: string;
  creation_mode: string;
  project_directory: string;
}): WorkspaceProject {
  if ('projectId' in summary) {
    return {
      projectId: summary.projectId,
      title: summary.title,
      projectDirectory: summary.projectDirectory,
      creationMode: summary.creationMode,
      formatPresetId: FILM_SCREENPLAY_PRESET.presetId,
      updatedAt: summary.updatedAt,
    };
  }
  const creationMode = summary.creation_mode === 'novel' || summary.creation_mode === 'hybrid'
    ? summary.creation_mode
    : 'screenplay';
  return {
    projectId: summary.project_id,
    title: summary.title,
    projectDirectory: summary.project_directory,
    creationMode,
    formatPresetId: FILM_SCREENPLAY_PRESET.presetId,
    updatedAt: null,
  };
}

function App() {
  const workspaceStore = useWorkspaceStore();
  const [backendProbe, setBackendProbe] = useState<BackendProbeState>({
    statusText: '后端探测中',
    fts5Text: 'FTS5 检测中',
    errorText: null,
  });
  const [projects, setProjects] = useState<readonly WorkspaceProject[]>([]);
  const [project, setProject] = useState<WorkspaceProject | null>(null);
  const [nodes, setNodes] = useState<readonly StructureNode[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [sceneTextByNode, setSceneTextByNode] = useState<Record<string, string>>({});
  const [writingModeByNode, setWritingModeByNode] = useState<Record<string, EditorWritingMode>>({});
  const [formatPresetIdByNode, setFormatPresetIdByNode] = useState<Record<string, string>>({});
  const [cardBundle, setCardBundle] = useState<CardBundle>(EMPTY_CARD_BUNDLE);
  const cardBundleRef = useRef<CardBundle>(cardBundle);
  cardBundleRef.current = cardBundle;
  const [cardsPersisted, setCardsPersisted] = useState(false);
  const [cardsDirty, setCardsDirty] = useState(false);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [selectedFactionId, setSelectedFactionId] = useState<string | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);
  const [undoHistory, setUndoHistory] = useState<readonly UndoEntry[]>([]);
  const [redoHistory, setRedoHistory] = useState<readonly UndoEntry[]>([]);
  const [activeSuggestion, setActiveSuggestion] = useState<SuggestionBlock | null>(null);
  const [draftSuggestion, setDraftSuggestion] = useState<SuggestionBlock | null>(null);
  const [lastAcceptedSuggestion, setLastAcceptedSuggestion] = useState<{ suggestion: SuggestionBlock; beforeText: string } | null>(null);
  const [saveErrorText, setSaveErrorText] = useState<string | null>(null);
  const [statusFilterText, setStatusFilterText] = useState<string | null>(null);
  const [slotStatusText, setSlotStatusText] = useState<string | null>(null);
  const [contextPresetNames, setContextPresetNames] = useState<readonly string[]>([]);
  const [manualContextSegments, setManualContextSegments] = useState<readonly ContextSegment[]>([]);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isComparisonVisible, setIsComparisonVisible] = useState(false);
  const [modelBySlot, setModelBySlot] = useState<Record<string, string>>({});
  const [streamState, setStreamState] = useState<{
    readonly operationId: string;
    readonly slotId: string;
    readonly draftText: string;
  } | null>(null);
  const [aiErrorText, setAiErrorText] = useState<string | null>(null);
  const [searchState, setSearchState] = useState<SearchState>(EMPTY_SEARCH_STATE);
  const [importState, setImportState] = useState<ExternalImportState>(EMPTY_IMPORT_STATE);
  const [wordCountResult, setWordCountResult] = useState<WordCountBucket[] | null>(null);
  const [wordCountStatusText, setWordCountStatusText] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<readonly SnapshotListItem[]>([]);
  const [searchScopes, setSearchScopes] = useState<readonly SearchScope[]>(['manuscript']);
  const [activeSearchDecorations, setActiveSearchDecorations] = useState<DecorationSet | undefined>(undefined);
  const [snapshotStatusText, setSnapshotStatusText] = useState<string | null>(null);
  const [dailyGoalWords, setDailyGoalWords] = useState(2000);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number | undefined>(undefined);
  const [exportFormat, setExportFormat] = useState<ExportFormatId>('markdown');
  const [editorPaperApplied, setEditorPaperApplied] = useState<EditorPaperSettings>(DEFAULT_SHELL_EDITOR_PAPER);
  const [exportLayoutOptions, setExportLayoutOptions] = useState<ExportLayoutOptions>(DEFAULT_EXPORT_LAYOUT_OPTIONS);
  const [exportStatusText, setExportStatusText] = useState<string | null>(null);
  const [editorPaper, setEditorPaper] = useState<EditorPaperSettings>(DEFAULT_SHELL_EDITOR_PAPER);
  const [exportTargetPath, setExportTargetPath] = useState('');
  const [backupTargetPath, setBackupTargetPath] = useState('');
  const [integrityStatusText, setIntegrityStatusText] = useState<string | null>(null);
  const [credentialDraftByProvider, setCredentialDraftByProvider] = useState<Record<string, string>>({});
  const [credentialStatusByProvider, setCredentialStatusByProvider] = useState<Record<string, CredentialProviderStatus>>({});
  const [secretInputVisibleByProvider, setSecretInputVisibleByProvider] = useState<Record<string, boolean>>({});
  const [trashEntries, setTrashEntries] = useState<readonly TrashEntryPayload[]>([]);
  const [trashStatusText, setTrashStatusText] = useState<string | null>(null);
  const [externalConflictText, setExternalConflictText] = useState<string | null>(null);
  const [uncleanDraftNotice, setUncleanDraftNotice] = useState<string | null>(null);
  const [pomodoroEnabled, setPomodoroEnabled] = useState(false);
  const [typewriterScrollEnabled, setTypewriterScrollEnabled] = useState(false);
  const [paragraphFadeEnabled, setParagraphFadeEnabled] = useState(false);
  const [comparisonSourceSceneId, setComparisonSourceSceneId] = useState<string | null>(null);
  const [promptTemplates, setPromptTemplates] = useState<readonly PromptTemplate[]>([]);
  const [selectedPromptTemplateId, setSelectedPromptTemplateId] = useState<string | null>(null);
  const [automationRules, setAutomationRules] = useState<readonly AutomationRule[]>([]);
  const [webNovelExportOptions, setWebNovelExportOptions] = useState<WebNovelExportOptions>(DEFAULT_WEB_NOVEL_EXPORT_OPTIONS);
  const [isWizardVisible, setIsWizardVisible] = useState(false);
  const [selectedHoverMention, setSelectedHoverMention] = useState<string | null>(null);
  const [generationMode, setGenerationMode] = useState<GenerationMode>('continue');
  const [operationHistory, setOperationHistory] = useState<readonly OperationHistoryEntry[]>([]);
  const keymapRuntimeRef = useRef<KeymapRuntime | null>(null);
  const [customBaseUrlByProvider, setCustomBaseUrlByProvider] = useState<Record<string, string>>({});
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSceneIdRef = useRef<string | null>(null);
  const activeSceneTextRef = useRef('');
  const activeSceneRelativePathRef = useRef('');
  const projectRef = useRef<WorkspaceProject | null>(null);
  const sceneTextByNodeRef = useRef<Record<string, string>>({});
  const flushPendingSaveRef = useRef<() => void>(() => {});
  const aiHandleRef = useRef<AiStreamHandle | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((node) => node.nodeId === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );
  const activeSceneId = selectedNode?.levelKind === 'scene' ? selectedNode.nodeId : null;
  const activeSceneText = activeSceneId === null ? '' : (sceneTextByNode[activeSceneId] ?? '');
  activeSceneIdRef.current = activeSceneId;
  activeSceneTextRef.current = activeSceneText;
  sceneTextByNodeRef.current = sceneTextByNode;
  projectRef.current = project;
  const activeWritingMode = activeSceneId === null ? 'prose' : (writingModeByNode[activeSceneId] ?? 'prose');
  const activePresetId = activeSceneId === null
    ? FILM_SCREENPLAY_PRESET.presetId
    : (formatPresetIdByNode[activeSceneId] ?? FILM_SCREENPLAY_PRESET.presetId);
  const activeFormatPreset =
    FORMAT_PRESETS.find((preset) => preset.presetId === activePresetId) ??
    FILM_SCREENPLAY_PRESET;
  const activeSceneCard = activeSceneId === null ? null : (cardBundle.sceneCards[activeSceneId] ?? null);
  const viewpointCharacter =
    cardBundle.characterCards.find((card) => card.id === activeSceneCard?.viewpointCharacterId)?.canonicalName ?? null;
  const activeSceneNode = nodes.find((node) => node.nodeId === activeSceneId) ?? null;
  const activeSceneRelativePath = activeSceneId === null
    ? ''
    : sceneRelativePathForNode(activeSceneNode, activeSceneId);
  // 当前场景相对路径以数据库投影记录为准，避免新场景落盘后与实际文件名脱节。
  const persistedSceneRelativePathByNode = useMemo(() => {
    const mapping: Record<string, string> = {};
    for (const node of nodes) {
      if (node.sceneFileRelativePath !== null) {
        mapping[node.nodeId] = node.sceneFileRelativePath;
      }
    }
    return mapping;
  }, [nodes]);
  activeSceneRelativePathRef.current = persistedSceneRelativePathByNode[activeSceneId ?? ''] ?? activeSceneRelativePath;
  const contextSnapshot = useMemo(
    () => buildSnapshot(activeSceneText, cardBundle.characterCards, manualContextSegments, cardBundle.stateEvents, selectedNode?.narrativeOrder ?? 0, cardBundle.worldRules),
    [activeSceneText, cardBundle.characterCards, cardBundle.stateEvents, cardBundle.worldRules, manualContextSegments, selectedNode?.narrativeOrder],
  );
  const mentionEntries: readonly MentionEntry[] = useMemo(
    () => createMentionEntriesFromCardBundle({
      characterCards: cardBundle.characterCards,
      stateEvents: cardBundle.stateEvents,
      worldRules: [
        ...cardBundle.worldRules,
        ...cardBundle.termCards.map((term) => ({
          ruleId: term.termId,
          version: term.version,
          title: term.canonicalName,
          category: 'other' as const,
          ruleText: term.definition,
          costAndLimits: term.forbiddenMisspellings.join('、'),
          visibility: 'all_known' as const,
          relatedLocationIds: [],
          relatedFactionIds: [],
        })),
      ],
    }, { narrativeOrder: selectedNode?.narrativeOrder }),
    [cardBundle.characterCards, cardBundle.stateEvents, cardBundle.worldRules, cardBundle.termCards, selectedNode?.narrativeOrder],
  );
  const editorAppearance: EditorAppearanceSettings = useMemo(() => ({
    fontSize: editorPaperApplied.fontSize,
    lineHeight: editorPaperApplied.lineHeight,
    paperColor: editorPaperApplied.paperColor,
    pageWidth: editorPaperApplied.pageWidth,
  }), [editorPaperApplied]);
  const wordCountMetrics: WordCountMetrics = useMemo(() => {
    const allText = Object.values(sceneTextByNode).join('\n');
    return computeWordCountMetrics(allText);
  }, [sceneTextByNode]);
  const lengthComparison = useMemo(() => nodes
    .filter((node) => node.levelKind === 'scene')
    .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
    .map((node) => ({ label: node.displayTitle, words: (sceneTextByNode[node.nodeId] ?? '').length })),
  [nodes, sceneTextByNode]);
  const overdueWarnings = useMemo(() => detectOverdueForeshadows(
    cardBundle.foreshadows,
    selectedNode?.narrativeOrder ?? 0,
    Math.max(0, ...nodes.map((node) => node.narrativeOrder)),
  ).map((entry) => `${entry.entry.description}（超时 ${entry.overdueByNarrativePositions} 个叙事位置）`),
  [cardBundle.foreshadows, nodes, selectedNode?.narrativeOrder]);
  const appearanceRowsByCharacter = useMemo(() => {
    const rowsByCharacter: Record<string, CharacterAppearanceRow[]> = {};
    for (const node of nodes.filter((candidate) => candidate.levelKind === 'scene').sort((left, right) => left.narrativeOrder - right.narrativeOrder)) {
      const text = sceneTextByNode[node.nodeId] ?? '';
      const sceneCard = cardBundle.sceneCards[node.nodeId];
      const lines = text.split(/\r?\n/);
      for (const card of cardBundle.characterCards) {
        const names = [card.canonicalName, ...card.aliasTable.map((alias) => alias.text)];
        const isPointOfView = sceneCard?.viewpointCharacterId === card.id;
        const isPresent = sceneCard?.presentCharacterIds.includes(card.id) ?? false;
        const isMentioned = names.some((name) => name.length > 0 && text.includes(name));
        let dialogueLineCount = 0;
        let dialogueCharacterCount = 0;
        for (let index = 0; index < lines.length - 1; index += 1) {
          if (names.includes(lines[index].trim())) {
            dialogueLineCount += 1;
            dialogueCharacterCount += lines[index + 1].trim().length;
          }
        }
        const rows = rowsByCharacter[card.id] ?? [];
        rows.push({
          sceneId: node.nodeId,
          sceneTitle: node.displayTitle,
          narrativeOrder: node.narrativeOrder,
          isPointOfView,
          isPresent,
          isMentioned,
          dialogueLineCount,
          dialogueCharacterCount,
        });
        rowsByCharacter[card.id] = rows;
      }
    }
    return rowsByCharacter;
  }, [cardBundle.characterCards, cardBundle.sceneCards, nodes, sceneTextByNode]);
  const hoverMention = useMemo(() => {
    if (selectedHoverMention === null) return null;
    const lookup = buildMentionLookup(mentionEntries);
    const regex = createMentionRegex(lookup.keys());
    if (regex === null) return null;
    const ranges = findMentionsInRanges(activeSceneText, [{ from: 0, to: activeSceneText.length }], lookup, regex);
    return ranges.find((range) => range.mention.displayName === selectedHoverMention)?.mention ?? null;
  }, [activeSceneText, mentionEntries, selectedHoverMention]);
  const comparisonSourceText = useMemo(() => {
    if (comparisonSourceSceneId !== null) {
      return sceneTextByNode[comparisonSourceSceneId] ?? '';
    }
    const ordered = nodes.filter((node) => node.levelKind === 'scene').sort((left, right) => left.narrativeOrder - right.narrativeOrder);
    const currentIndex = ordered.findIndex((node) => node.nodeId === activeSceneId);
    const previousNode = currentIndex > 0 ? ordered[currentIndex - 1] : undefined;
    return previousNode === undefined ? '' : (sceneTextByNode[previousNode.nodeId] ?? '');
  }, [activeSceneId, comparisonSourceSceneId, nodes, sceneTextByNode]);
  const reviewSummary = useMemo(() => {
    const input: ReviewBundleInput = {
      nodes: nodes.filter((node) => node.levelKind === 'scene').map((node) => ({
        sceneId: node.nodeId,
        narrativeOrder: node.narrativeOrder,
        levelKind: node.levelKind,
        displayTitle: node.displayTitle,
        sceneFileRelativePath: node.sceneFileRelativePath,
      })),
      scenes: nodes
        .filter((node) => node.levelKind === 'scene')
        .map((node) => ({
          sceneId: node.nodeId,
          narrativeOrder: node.narrativeOrder,
          text: sceneTextByNode[node.nodeId] ?? '',
          viewpointCharacterId: cardBundle.sceneCards[node.nodeId]?.viewpointCharacterId ?? null,
        })),
      cards: {
        characters: cardBundle.characterCards.map((card) => ({
          characterId: card.id,
          canonicalName: card.canonicalName,
          aliases: card.aliasTable.map((alias) => alias.text),
        })),
        stateEvents: [...cardBundle.stateEvents] as unknown as ReviewBundleInput['cards']['stateEvents'],
        viewpointMentions: [],
        knowledgeMentions: [],
        possessionEvents: cardBundle.possessionEvents.map((event) => ({
          eventId: event.eventId,
          itemId: event.itemId,
          holderId: event.holderId ?? 'unknown',
          narrativeOrder: event.narrativeOrder,
        })),
        foreshadows: cardBundle.foreshadows.map((entry) => ({
          foreshadowId: entry.foreshadowId,
          description: entry.description,
          plantedAt: { sceneId: entry.plantedAt.nodeId, nodeId: entry.plantedAt.nodeId, narrativeOrder: entry.plantedAt.narrativeOrder, description: entry.description },
          expectedRecoveryAt: entry.expectedRecoveryAt === null ? null : {
            sceneId: entry.expectedRecoveryAt.nodeId,
            nodeId: entry.expectedRecoveryAt.nodeId,
            narrativeOrder: entry.expectedRecoveryAt.narrativeOrder,
            description: '',
          },
          actualRecoveryAt: entry.actualRecoveryAt === null ? null : {
            sceneId: entry.actualRecoveryAt.nodeId,
            nodeId: entry.actualRecoveryAt.nodeId,
            narrativeOrder: entry.actualRecoveryAt.narrativeOrder,
            description: '',
          },
          recoveryDescription: entry.recoveryDescription,
          status: entry.status,
          recoverySubjectIds: [],
          contradictionSubjectIds: [],
        })),
      },
      policy: { enabled: {}, severityOverrides: {}, suppressedKeys: [...cardBundle.suppressedReviewKeys] },
      currentNarrativeOrder: selectedNode?.narrativeOrder ?? null,
      maxUnresolvedNarrativePositions: Math.max(0, ...nodes.map((node) => node.narrativeOrder)),
    };
    return buildReviewIssueSummary(input);
  }, [cardBundle, nodes, sceneTextByNode, selectedNode?.narrativeOrder]);
  const pacingPoints = useMemo(() => diagnosePacing(
    nodes.filter((node) => node.levelKind === 'scene')
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
      .map((node) => ({
        sceneId: node.nodeId,
        chapterLabel: node.displayTitle,
        narrativeOrder: node.narrativeOrder,
        text: sceneTextByNode[node.nodeId] ?? '',
        tension: cardBundle.sceneCards[node.nodeId]?.tension ?? null,
        viewpointCharacterId: cardBundle.sceneCards[node.nodeId]?.viewpointCharacterId ?? null,
      })),
  ).pacingPoints, [cardBundle.sceneCards, nodes, sceneTextByNode]);
  const reviewReport: ReviewReport = useMemo(() => {
    const dimensions = ['motivation', 'logic', 'setting', 'pacing', 'dialogue', 'viewpoint'] as const;
    const issues: AiReviewIssue[] = reviewSummary.issues.map((issue) => ({
      issueId: issue.suppressionKey,
      dimension: issue.ruleId.includes('knowledge') ? 'setting' : issue.ruleId.includes('foreshadow') ? 'logic' : 'viewpoint',
      severity: issue.severity,
      sceneId: issue.sceneId ?? '',
      narrativeAnchor: `${issue.narrativeOrder}`,
      excerpt: issue.message,
      explanation: issue.title,
      suggestedRevision: '',
      suppressionKey: issue.suppressionKey,
    }));
    return ReviewReportSchema.parse({
      reportId: 'workspace-review-report',
      operationId: 'workspace-review',
      projectId: project?.projectId ?? 'local',
      generatedAt: new Date().toISOString(),
      dimensions: [...dimensions],
      issues,
      summary: `共 ${issues.length} 项一致性问题（错误 ${reviewSummary.issuesBySeverity.error.length}、警告 ${reviewSummary.issuesBySeverity.warning.length}）`,
    });
  }, [project?.projectId, reviewSummary]);
  const dialogueContext = useMemo(() => {
    const character = cardBundle.characterCards.find((card) => card.id === selectedCharacterId) ?? cardBundle.characterCards[0];
    if (character === undefined) return null;
    const toSample = (item: typeof character.voiceSampleLibrary.positiveSamples[number], polarity: 'positive' | 'negative'): DialogueSample => ({
      sampleId: item.id,
      characterId: character.id,
      characterName: character.canonicalName,
      polarity,
      utterance: item.text,
      sceneAnchor: null,
      note: null,
    });
    const positiveSamples = character.voiceSampleLibrary.positiveSamples.map((item) => toSample(item, 'positive'));
    const negativeSamples = character.voiceSampleLibrary.negativeSamples.map((item) => toSample(item, 'negative'));
    if (positiveSamples.length === 0) return null;
    const candidateUtterance = positiveSamples[0].utterance;
    const voiceScore = scoreDialogueVoiceConsistency({
      characterId: character.id,
      characterName: character.canonicalName,
      candidateUtterance,
      positiveSamples,
      negativeSamples,
    });
    const task: DialoguePolishTask = {
      operationId: 'workspace-dialogue-polish',
      slotId: 'dialogue-polish',
      characterId: character.id,
      characterName: character.canonicalName,
      sceneText: activeSceneText,
      originalUtterance: candidateUtterance,
      candidateUtterances: [candidateUtterance],
      positiveSamples,
      negativeSamples,
      styleConstraints: [],
    };
    return { task, voiceScore };
  }, [activeSceneText, cardBundle.characterCards, selectedCharacterId]);
  const incrementalFactQueueItems: readonly ReviewQueueItem[] = useMemo(() =>
    reviewSummary.issues
      .filter((issue) => issue.characterId !== null && issue.ruleId.includes('identity'))
      .slice(0, 8)
      .map((issue) => ({
        itemId: issue.suppressionKey,
        riskLevel: 'high' as const,
        incrementalFact: {
          factId: issue.suppressionKey,
          kind: 'identity-addition',
          characterId: issue.characterId as string,
          claim: issue.message,
          narrativeAnchor: { sceneId: issue.sceneId ?? '', narrativeOrder: issue.narrativeOrder },
        },
        reviewNote: '仅身份事实候选，须人工确认后写入卡片',
      })),
    [reviewSummary.issues],
  );

  const persistCardBundle = useCallback(async (bundle: CardBundle, projectId: string) => {
    const entries: Array<{ cardType: string; card: Record<string, unknown> }> = [
      ...bundle.characterCards.map((card) => ({ cardType: 'character', card: card as unknown as Record<string, unknown> })),
      ...Object.values(bundle.sceneCards).map((card) => ({ cardType: 'scene', card: card as unknown as Record<string, unknown> })),
      ...bundle.blueprints.map((card) => ({ cardType: 'act_blueprint', card: card as unknown as Record<string, unknown> })),
      ...bundle.foreshadows.map((card) => ({ cardType: 'foreshadow', card: card as unknown as Record<string, unknown> })),
      ...bundle.itemCards.map((card) => ({ cardType: 'item', card: card as unknown as Record<string, unknown> })),
      ...bundle.locationCards.map((card) => ({ cardType: 'location', card: card as unknown as Record<string, unknown> })),
      ...bundle.factionCards.map((card) => ({ cardType: 'faction', card: card as unknown as Record<string, unknown> })),
      ...bundle.worldRules.map((card) => ({ cardType: 'world_rule', card: card as unknown as Record<string, unknown> })),
      ...bundle.termCards.map((card) => ({ cardType: 'term', card: card as unknown as Record<string, unknown> })),
      ...bundle.plotLines.map((card) => ({ cardType: 'plot_line', card: card as unknown as Record<string, unknown> })),
      ...bundle.annotations.map((card) => ({ cardType: 'annotation', card: card as unknown as Record<string, unknown> })),
      { cardType: 'state_events', card: { events: bundle.stateEvents } as unknown as Record<string, unknown> },
      { cardType: 'possession_events', card: { events: bundle.possessionEvents } as unknown as Record<string, unknown> },
      { cardType: 'review_suppressions', card: { suppressedKeys: bundle.suppressedReviewKeys } as unknown as Record<string, unknown> },
    ];
    for (const entry of entries) {
      await platformClient.saveWorldCard({ projectId, cardType: entry.cardType, cardJson: entry.card });
    }
    setCardsDirty(false);
    setCardsPersisted(true);
    workspaceStore.setSaveStatus('saved');
  }, [workspaceStore]);

  const loadUncleanDrafts = useCallback(() => {
    void platformClient.listUncleanDrafts({ dataDirectory: projectRef.current?.projectDirectory ?? '.' })
      .then((drafts) => {
        if (drafts.length > 0) {
          setUncleanDraftNotice(`检测到 ${drafts.length} 条未正常关闭的场景草稿标记，请核对正文真源`);
        }
      })
      .catch(() => {});
  }, []);

  const handleSavePromptTemplate = useCallback((template: PromptTemplate) => {
    try {
      validatePromptTemplate(template);
      setPromptTemplates((previous) => [
        ...previous.filter((entry) => entry.templateId !== template.templateId),
        template,
      ]);
      setSelectedPromptTemplateId(template.templateId);
      setSlotStatusText(`提示词模板「${template.displayName}」已保存`);
    } catch (error: unknown) {
      setAiErrorText(`提示词模板校验失败：${String(error)}`);
    }
  }, [promptTemplates]);

  const handleSaveAutomationRule = useCallback((rule: AutomationRule) => {
    if (rule.minAutonomyLevel === 'L0') {
      setAiErrorText('自动化规则校验失败：L0 纯手写档位不允许自动化任务');
      return;
    }
    const parsed = AutomationRuleSchema.parse(rule);
    setAutomationRules((previous) => [
      ...previous.filter((entry) => entry.ruleId !== parsed.ruleId),
      parsed,
    ]);
    setSlotStatusText(`自动化规则「${parsed.displayName}」已保存`);
  }, [automationRules]);

  const handleIssueToSuggestion = useCallback((suggestion: SuggestionBlock) => {
    setActiveSuggestion(suggestion);
    setDraftSuggestion(suggestion);
    setSlotStatusText(`综合审稿问题已转为待审阅建议块 ${suggestion.id}，须人工裁决后才写入真源`);
  }, []);

  const handleDialogueSubmitSuggestion = useCallback((suggestion: SuggestionBlock) => {
    setActiveSuggestion(suggestion);
    setDraftSuggestion(suggestion);
    setSlotStatusText(`对白打磨候选已转为待审阅建议块 ${suggestion.id}，须人工裁决后才写入真源`);
  }, []);

  const handleExportWordCountReport = useCallback((report: WordCountReport) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    const targetPath = `${currentProject.projectDirectory}/exports/字数报告.txt`;
    void platformClient.exportManuscriptFile({ targetPath, content: report.reportText })
      .then((writtenPath) => setWordCountStatusText(`字数报告已落盘至 ${writtenPath}`))
      .catch((error: unknown) => setWordCountStatusText(`字数报告落盘失败：${String(error)}`));
  }, []);

  const handleWebNovelExport = useCallback((
    result: ReturnType<typeof splitManuscriptForWebNovel>,
    options: WebNovelExportOptions,
  ) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void Promise.all(result.files.map((chapter) =>
      platformClient.exportManuscriptFile({
        targetPath: `${currentProject.projectDirectory}/exports/web-novel/${options.platformId}/${chapter.fileName}`,
        content: chapter.content,
      }),
    )).then((paths) => {
      setExportStatusText(`网文分段导出完成：${paths.length} 个章节文件（${options.platformId}）`);
    }).catch((error: unknown) => {
      setExportStatusText(`网文分段导出失败：${String(error)}`);
    });
  }, []);

  const checkExternalChanges = useCallback((beforeSave: boolean) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return Promise.resolve([]);
    const expectedHashes: Record<string, string> = {};
    for (const node of nodes) {
      if (node.levelKind !== 'scene' || node.sceneFileRelativePath === null) continue;
      const body = sceneTextByNodeRef.current[node.nodeId];
      if (body !== undefined) {
        expectedHashes[node.sceneFileRelativePath] = sha256HexUtf8(body);
      }
    }
    if (Object.keys(expectedHashes).length === 0) return Promise.resolve([]);
    return platformClient.checkExternalSceneChanges({
      projectDirectory: currentProject.projectDirectory,
      expectedHashes,
    }).then((events) => {
      const conflicts = events.filter((event) => event.status !== 'unchanged');
      if (conflicts.length > 0) {
        setExternalConflictText(
          `检测到 ${conflicts.length} 个场景被外部修改或缺失，${beforeSave ? '已阻断自动保存以避免静默覆写' : '请先核对磁盘文件'}：` +
          conflicts.map((event) => `${event.relativePath}(${event.status})`).join('、'),
        );
      } else {
        setExternalConflictText(null);
      }
      return conflicts;
    }).catch((error: unknown) => {
      setExternalConflictText(`外部变更检测失败：${String(error)}`);
      return [];
    });
  }, [nodes]);

  const openProject = useCallback(async (target: WorkspaceProject) => {
    const [listed, structure, cardRecords] = await Promise.all([
      platformClient.listProjects(),
      platformClient.loadProjectStructure({ projectId: target.projectId }),
      platformClient.loadProjectCards({ projectId: target.projectId }),
    ]);
    setProjects(listed.map((summary) => toWorkspaceProject(summary)));
    setProject(target);
    setSelectedNodeId(null);
    setCardsDirty(false);
    setCardsPersisted(cardRecords.cards.length > 0);
    void platformClient.listProjectSnapshots({ projectId: target.projectId })
      .then((listed) => setSnapshots(listed.map((entry) => ({
        ...entry,
        reason: Object.hasOwn(REASON_LABELS, entry.reason)
          ? (entry.reason as SnapshotReasonLabel)
          : 'manual',
      }))))
      .catch((error: unknown) => setSnapshotStatusText(`快照列表加载失败：${String(error)}`));
    setUndoHistory([]);
    setRedoHistory([]);
    setExportTargetPath(suggestedExportTargetPath(target.projectDirectory, exportFormat));
    const safeTitle = target.title.replace(/[\\/:*?"<>|]/g, '_');
    setBackupTargetPath(`${target.projectDirectory}/exports/${safeTitle}-backup.zip`);

    const restored = restoreCardBundleFromRecords(cardRecords.cards);
    setCardBundle(restored.bundle);
    if (restored.invalidCount > 0) {
      setSaveErrorText(`已跳过 ${restored.invalidCount} 条格式不合法的设定卡 JSON`);
    }

    const restoredNodes = structure
      .flatMap((entry) => {
        const parsed = StructureNodeSchema.safeParse({
          ...entry,
          status: CARD_STATUS_SET.has(entry.status as NodeStatus) ? (entry.status as NodeStatus) : 'draft',
        });
        return parsed.success ? [parsed.data] : [];
      })
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder);
    setNodes(restoredNodes);
    setSceneTextByNode({});

    let activeNodes = restoredNodes;
    if (activeNodes.length === 0) {
      const sceneId = uuidv7();
      const relativePath = `scenes/0001-${sceneId}.md`;
      const initialBody = [
        '内景 · 候船室 · 夜',
        '',
        '雨点敲在铁皮屋顶上。沈砚把一只旧木箱推到长椅下，抬头看向时刻表。',
        '',
        '阿澜',
        '（从门口走进来，收起伞）',
        '这班船今晚不会靠岸。',
        '',
        '沈砚',
        '我知道。我在等的是送信的人。',
      ].join('\n');
      const initialNode = StructureNodeSchema.parse({
        nodeId: sceneId,
        parentNodeId: null,
        levelKind: 'scene',
        displayTitle: '内景 · 候船室 · 夜',
        summary: '沈砚与阿澜第一次交锋，木箱里的信被提起。',
        status: 'draft',
        narrativeOrder: 0,
        sceneFileRelativePath: relativePath,
      });
      await platformClient.saveSceneText({
        projectDirectory: target.projectDirectory,
        projectId: target.projectId,
        sceneId,
        sceneRelativePath: relativePath,
        text: initialBody,
      });
      activeNodes = [initialNode];
      setNodes(activeNodes);
      setSceneTextByNode({ [sceneId]: initialBody });
    } else {
      const sceneNodes = activeNodes.filter((node) => node.levelKind === 'scene' && node.sceneFileRelativePath !== null);
      const loaded = await Promise.all(sceneNodes.map((node) =>
        platformClient.loadSceneText({
          projectDirectory: target.projectDirectory,
          sceneRelativePath: node.sceneFileRelativePath as string,
        }).then((text) => ({ nodeId: node.nodeId, text })),
      ));
      setSceneTextByNode(Object.fromEntries(loaded.map((entry) => [entry.nodeId, entry.text])));
    }

    const firstScene = activeNodes.find((node) => node.levelKind === 'scene') ?? activeNodes[0];
    if (firstScene !== undefined) {
      setSelectedNodeId(firstScene.nodeId);
      workspaceStore.selectScene(firstScene.nodeId);
    }
    workspaceStore.setSaveStatus('saved');
    void platformClient.listTrashEntries({ projectId: target.projectId }).then((entries) => setTrashEntries(entries)).catch(() => {});
    void checkExternalChanges(false);
    void loadUncleanDrafts();
  }, [checkExternalChanges, exportFormat, loadUncleanDrafts, workspaceStore]);

  const saveSceneText = useCallback((sceneId: string, textToSave: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null || sceneId.length === 0) {
      workspaceStore.setSaveStatus('error');
      setSaveErrorText('作品尚未在磁盘创建，保存已推迟；请检查后端连接后重试');
      return;
    }
    const relativePath = activeSceneIdRef.current === sceneId
      ? activeSceneRelativePathRef.current
      : sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    setSaveErrorText(null);
    workspaceStore.setSaveStatus('saving');
    platformClient
      .saveSceneText({
        projectDirectory: currentProject.projectDirectory,
        projectId: currentProject.projectId,
        sceneId,
        sceneRelativePath: relativePath,
        text: textToSave,
      })
      .then(() => {
        workspaceStore.setSaveStatus('saved');
      })
      .catch((error: unknown) => {
        workspaceStore.setSaveStatus('error');
        setSaveErrorText(`场景保存失败（本地正文仍在内存中）：${String(error)}`);
      });
  }, [nodes, workspaceStore]);

  const flushPendingSaveRefCallback = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const sceneId = activeSceneIdRef.current;
      if (sceneId !== null) {
        saveSceneText(sceneId, activeSceneTextRef.current);
      }
    }
  }, [saveSceneText]);
  flushPendingSaveRef.current = flushPendingSaveRefCallback;

  const handleSceneTextChange = useCallback((updatedText: string) => {
    const sceneId = activeSceneIdRef.current;
    if (sceneId === null) return;
    const previousText = activeSceneTextRef.current;
    if (previousText !== updatedText) {
      setUndoHistory((history) => [
        ...history.slice(-(MAX_UNDO_HISTORY - 1)),
        { sceneId, beforeText: previousText, afterText: updatedText },
      ]);
      setRedoHistory([]);
    }
    setSceneTextByNode((previous) => ({ ...previous, [sceneId]: updatedText }));
    setSaveErrorText(null);
    workspaceStore.setSaveStatus('unsaved');
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveSceneText(sceneId, updatedText);
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [saveSceneText, workspaceStore]);

  const handleSaveRequested = useCallback(() => {
    if (externalConflictText !== null) {
      setSaveErrorText(`外部变更冲突未解决，已阻断保存：${externalConflictText}`);
      return;
    }
    void checkExternalChanges(true).then((conflicts) => {
      if (conflicts.length > 0) return;
      flushPendingSaveRefCallback();
    });
  }, [checkExternalChanges, externalConflictText, flushPendingSaveRefCallback]);


  const handleUndo = useCallback(() => {
    const lastEntry = undoHistory[undoHistory.length - 1];
    if (lastEntry === undefined) {
      setSlotStatusText('没有可撤销的正文改动');
      return;
    }
    setUndoHistory((history) => history.slice(0, -1));
    setRedoHistory((history) => [...history, lastEntry]);
    setSceneTextByNode((previous) => ({ ...previous, [lastEntry.sceneId]: lastEntry.beforeText }));
    workspaceStore.setSaveStatus('unsaved');
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    saveSceneText(lastEntry.sceneId, lastEntry.beforeText);
    setSlotStatusText(`已撤销上一步正文改动并写回场景 ${lastEntry.sceneId}`);
  }, [saveSceneText, undoHistory, workspaceStore]);

  const handleRedo = useCallback(() => {
    const lastEntry = redoHistory[redoHistory.length - 1];
    if (lastEntry === undefined) {
      setSlotStatusText('没有可重做的正文改动');
      return;
    }
    setRedoHistory((history) => history.slice(0, -1));
    setUndoHistory((history) => [...history.slice(-(MAX_UNDO_HISTORY - 1)), lastEntry]);
    setSceneTextByNode((previous) => ({ ...previous, [lastEntry.sceneId]: lastEntry.afterText }));
    workspaceStore.setSaveStatus('unsaved');
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    saveSceneText(lastEntry.sceneId, lastEntry.afterText);
    setSlotStatusText(`已重做正文改动并写回场景 ${lastEntry.sceneId}`);
  }, [redoHistory, saveSceneText, workspaceStore]);


  useEffect(() => {
    workspaceStore.loadFromStorage();
    let isMounted = true;
    platformClient
      .listDraftRecoveryCandidates({ dataDirectory: '.' })
      .then((candidates) => {
        if (isMounted && candidates.length > 0) {
          setUncleanDraftNotice(`检测到 ${candidates.length} 条未正常关闭的场景草稿标记`);
        }
      })
      .catch(() => {});
    platformClient
      .checkBackendConnection()
      .then((result) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          statusText: result.connected ? `后端已连接 v${result.backendVersion}` : '后端未连接',
        }));
      })
      .catch((error: unknown) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          statusText: '后端探测失败',
          errorText: `后端探测失败：${String(error)}`,
        }));
      });
    platformClient
      .fetchSqliteCompileOptions()
      .then((compileOptions) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          fts5Text: compileOptions.includes('ENABLE_FTS5') ? 'FTS5 可用' : 'FTS5 未启用',
        }));
      })
      .catch((error: unknown) => {
        if (!isMounted) return;
        setBackendProbe((previous) => ({
          ...previous,
          fts5Text: 'FTS5 检测失败',
          errorText: `FTS5 检测失败：${String(error)}`,
        }));
      });
    platformClient
      .listProjects()
      .then((listed) => {
        if (!isMounted) return;
        const workspaceProjects = listed.map((summary) => toWorkspaceProject(summary));
        setProjects(workspaceProjects);
        const latestProject = workspaceProjects[0] ?? null;
        if (latestProject !== null) {
          void openProject(latestProject).catch((error: unknown) => {
            if (isMounted) setSaveErrorText(`打开已有作品失败：${String(error)}`);
          });
          return;
        }
        return platformClient.createProject({
          title: '雨夜渡口（示例）',
          creationMode: 'screenplay',
          defaultFormatPresetId: FILM_SCREENPLAY_PRESET.presetId,
          parentDirectory: '',
        }).then((created) => {
          if (!isMounted) return;
          const createdProject = toWorkspaceProject(created);
          setProjects((previous) => [createdProject, ...previous]);
          return openProject(createdProject);
        });
      })
      .catch((error: unknown) => {
        if (!isMounted) return;
        setSaveErrorText(`作品目录读取失败：${String(error)}`);
      });
    return () => {
      isMounted = false;
    };
  }, [openProject]);

  useEffect(() => {
    workspaceStore.saveToStorage();
  }, [workspaceStore.themeName, workspaceStore.editorPaper, workspaceStore.dailyGoalWords, workspaceStore.dailyRecords]);

  useEffect(() => {
    const flushBeforeUnload = () => {
      flushPendingSaveRef.current();
    };
    window.addEventListener('beforeunload', flushBeforeUnload);
    window.addEventListener('pagehide', flushBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', flushBeforeUnload);
      window.removeEventListener('pagehide', flushBeforeUnload);
    };
  }, []);

  useEffect(() => () => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }
    void aiHandleRef.current?.cancel();
  }, []);

  const persistStructureNodes = useCallback(async (updatedNodes: readonly StructureNode[], previousNodes: readonly StructureNode[]) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    await platformClient.saveProjectStructure({
      projectId: currentProject.projectId,
      nodes: updatedNodes.map((node) => ({
        nodeId: node.nodeId,
        parentNodeId: node.parentNodeId,
        levelKind: node.levelKind,
        displayTitle: node.displayTitle,
        summary: node.summary,
        status: node.status,
        narrativeOrder: node.narrativeOrder,
        sceneFileRelativePath: node.sceneFileRelativePath,
      })),
    });
    for (const node of updatedNodes) {
      const before = previousNodes.find((candidate) => candidate.nodeId === node.nodeId);
      if (before !== undefined && before.status !== node.status && node.status === 'finalized') {
        const body = sceneTextByNodeRef.current[node.nodeId] ?? '';
        const transition = { nodeId: node.nodeId, previousStatus: before.status, nextStatus: node.status, contentHash: body };
        const plan = planFinalizationSnapshot(transition, snapshots as unknown as readonly ExistingSnapshot[], node.displayTitle);
        if (plan.decision.shouldCreateSnapshot) {
          await platformClient.createSnapshot({
            projectDirectory: currentProject.projectDirectory,
            projectId: currentProject.projectId,
            sceneId: node.nodeId,
            label: plan.label,
            reason: 'manual',
          });
        }
      }
    }
  }, [snapshots]);

  const persistNodes = useCallback((updatedNodes: readonly StructureNode[], previousNodes: readonly StructureNode[]) => {
    setNodes(updatedNodes);
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void persistStructureNodes(updatedNodes, previousNodes).catch((error: unknown) => {
      setSaveErrorText(`结构树保存失败（当前改动仅在内存）：${String(error)}`);
    });
  }, [persistStructureNodes]);

  const structureActions: StructureTreeActions = useMemo(() => ({
    onSelectNode: (nodeId) => {
      const node = nodes.find((candidate) => candidate.nodeId === nodeId) ?? null;
      if (node === null) return;
      flushPendingSaveRef.current();
      setSelectedNodeId(nodeId);
      workspaceStore.selectScene(nodeId);
      if (node.levelKind !== 'scene') return;
      const currentProject = projectRef.current;
      if (currentProject === null) return;
      const cachedText = sceneTextByNodeRef.current[nodeId];
      if (cachedText !== undefined) return;
      void platformClient.loadSceneText({
        projectDirectory: currentProject.projectDirectory,
        sceneRelativePath: sceneRelativePathForNode(node, node.nodeId),
      })
        .then((loadedText) => {
          setSceneTextByNode((previous) => ({ ...previous, [nodeId]: loadedText }));
          workspaceStore.setSaveStatus('saved');
        })
        .catch((error: unknown) => {
          setSaveErrorText(`场景正文加载失败（${node.displayTitle}）：${String(error)}`);
          workspaceStore.setSaveStatus('error');
        });
    },
    onMoveNode: (draggedNodeId, target: ResolvedDropTarget) => {
      const before = nodes;
      const draggedNode = before.find((node) => node.nodeId === draggedNodeId);
      if (draggedNode === undefined) return;
      const anchorNode = target.anchorNodeId === null
        ? undefined
        : before.find((node) => node.nodeId === target.anchorNodeId);
      const updatedOrder = anchorNode === undefined
        ? Math.max(0, ...before.map((node) => node.narrativeOrder)) + 1
        : target.position === 'before'
          ? anchorNode.narrativeOrder
          : anchorNode.narrativeOrder + 1;
      const updatedDraggedNode: StructureNode = {
        ...draggedNode,
        parentNodeId: target.parentNodeId,
        narrativeOrder: updatedOrder,
      };
      const updated = [...before.filter((node) => node.nodeId !== draggedNodeId), updatedDraggedNode]
        .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
        .map((node, index) => ({ ...node, narrativeOrder: index }));
      persistNodes(updated, before);
    },
    onSplitNode: (nodeId) => {
      const before = nodes;
      const sourceNode = before.find((node) => node.nodeId === nodeId);
      if (sourceNode === undefined) return;
      const newNodeId = uuidv7();
      const insertedNode = StructureNodeSchema.parse({
        nodeId: newNodeId,
        parentNodeId: sourceNode.parentNodeId,
        levelKind: sourceNode.levelKind,
        displayTitle: `${sourceNode.displayTitle} · 续`,
        summary: '',
        status: 'concept',
        narrativeOrder: Math.max(0, ...before.map((node) => node.narrativeOrder)) + 1,
        sceneFileRelativePath: null,
      });
      setSelectedNodeId(newNodeId);
      persistNodes([...before, insertedNode], before);
    },
    onMergeWithNext: (nodeId) => {
      const before = nodes;
      const ordered = [...before].sort((left, right) => left.narrativeOrder - right.narrativeOrder);
      const currentIndex = ordered.findIndex((node) => node.nodeId === nodeId);
      const nextNode = ordered[currentIndex + 1];
      if (currentIndex < 0 || nextNode === undefined) return;
      persistNodes(
        before
          .filter((node) => node.nodeId !== nextNode.nodeId)
          .map((node) => (node.nodeId === nodeId ? { ...node, summary: node.summary || nextNode.summary } : node)),
        before,
      );
    },
    onPromoteNode: (nodeId) => {
      const before = nodes;
      persistNodes(before.map((node) => (
        node.nodeId === nodeId && node.levelKind !== 'act'
          ? { ...node, levelKind: node.levelKind === 'scene' ? 'sequence' : 'act' }
          : node
      )), before);
    },
    onDemoteNode: (nodeId) => {
      const before = nodes;
      persistNodes(before.map((node) => (
        node.nodeId === nodeId && node.levelKind !== 'scene'
          ? { ...node, levelKind: node.levelKind === 'act' ? 'sequence' : 'scene' }
          : node
      )), before);
    },
  }), [nodes, persistNodes, workspaceStore]);

  const markCardsChanged = useCallback(() => {
    setCardsDirty(true);
    workspaceStore.setSaveStatus('unsaved');
  }, [workspaceStore]);

  const handleUpdateCard = useCallback((characterId: string, change: CharacterCardChange) => {
    const nextCanonicalName = change.patch.canonicalName;
    const currentCard = cardBundleRef.current.characterCards.find((card) => card.id === characterId);
    if (nextCanonicalName !== undefined && currentCard !== undefined && nextCanonicalName !== currentCard.canonicalName) {
      const currentProject = projectRef.current;
      const inputs: GlobalRenameInputs = {
        characterId,
        oldName: currentCard.canonicalName,
        newName: nextCanonicalName,
        versionBefore: currentCard.version,
        scenes: nodes
          .filter((node) => node.levelKind === 'scene')
          .map((node) => ({ sceneId: node.nodeId, text: sceneTextByNodeRef.current[node.nodeId] ?? '' })),
        outlineCards: Object.values(cardBundleRef.current.sceneCards).map((card) => ({
          cardId: card.cardId,
          text: [card.summary, card.goal, card.conflict, card.turningPoint, card.hook, card.emotionalTone].join('\n'),
        })),
        cards: cardBundleRef.current.characterCards.map((card) => ({
          cardId: card.id,
          canonicalName: card.canonicalName,
          displayName: card.displayName,
          aliasTable: card.aliasTable,
        })),
        relations: cardBundleRef.current.characterCards.flatMap((card) =>
          card.relationLayer.map((relation) => ({
            relationId: relation.id,
            targetCharacterId: relation.targetCharacterId,
            publicAttitude: relation.publicAttitude,
            trueAttitude: relation.trueAttitude,
          })),
        ),
        tags: [],
      };
      const preview = previewGlobalRename(inputs);
      const undoGroupId = uuidv7();
      const plan = buildGlobalRenamePlan(inputs, undoGroupId);
      setCardBundle((previous) => ({
        ...previous,
        characterCards: previous.characterCards.map((card) => {
          if (card.id !== characterId) return card;
          return {
            ...card,
            ...change.patch,
            aliasTable: plan.retiredOldNameToAlias
              ? [...card.aliasTable, { id: undoGroupId, text: currentCard.canonicalName, type: 'nickname' as const, usagePeriod: { startStoryTimeKeyId: null, endStoryTimeKeyId: null, description: '' }, userScope: { characterIds: [], includesNarrator: true, description: '' }, tone: '' }]
              : card.aliasTable,
            version: card.version + 1,
          };
        }),
      }));
      const updatedTexts: Record<string, string> = { ...sceneTextByNodeRef.current };
      for (const item of plan.items) {
        if (item.targetKind !== 'manuscript-scene') continue;
        const beforeText = updatedTexts[item.targetId] ?? '';
        updatedTexts[item.targetId] = findUtf16Occurrences(beforeText, currentCard.canonicalName)
          .reverse()
          .reduce((text, offset) => text.slice(0, offset) + nextCanonicalName + text.slice(offset + currentCard.canonicalName.length), beforeText);
      }
      setSceneTextByNode(updatedTexts);
      for (const [sceneId, textToSave] of Object.entries(updatedTexts)) {
        if (currentProject === null) continue;
        const node = nodes.find((candidate) => candidate.nodeId === sceneId) ?? null;
        void platformClient.saveSceneText({
          projectDirectory: currentProject.projectDirectory,
          projectId: currentProject.projectId,
          sceneId,
          sceneRelativePath: sceneRelativePathForNode(node, sceneId),
          text: textToSave,
        });
      }
      setSlotStatusText(`全局改名 ${preview.oldName} → ${preview.newName}：${preview.totalOccurrences} 处影响，撤销组 ${undoGroupId}`);
      markCardsChanged();
      return;
    }
    setCardBundle((previous) => ({
      ...previous,
      characterCards: previous.characterCards.map((card) => (
        card.id === characterId ? { ...card, ...change.patch, version: card.version + 1 } : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged, nodes]);

  const handleAddStateEvent = useCallback((event: StateEvent) => {
    setCardBundle((previous) => ({ ...previous, stateEvents: [...previous.stateEvents, event] }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleDeleteStateEvent = useCallback((eventId: string) => {
    setCardBundle((previous) => ({
      ...previous,
      stateEvents: previous.stateEvents.filter((event) => event.id !== eventId),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleSceneCardChange = useCallback((updatedCard: SceneCard) => {
    setCardBundle((previous) => ({
      ...previous,
      sceneCards: { ...previous.sceneCards, [updatedCard.nodeId]: updatedCard },
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleUpdateItem = useCallback((itemId: string, patch: Partial<ItemCard>) => {
    setCardBundle((previous) => ({
      ...previous,
      itemCards: previous.itemCards.map((card) => (
        card.id === itemId ? { ...card, ...patch, version: card.version + 1 } : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleCreateItem = useCallback(() => {
    const newItemId = uuidv7();
    const created = ItemCardSchema.parse({
      id: newItemId,
      version: 1,
      name: '新物品',
      importance: 'supporting',
    });
    setCardBundle((previous) => ({ ...previous, itemCards: [...previous.itemCards, created] }));
    setSelectedItemId(newItemId);
    markCardsChanged();
  }, [markCardsChanged]);

  const handleAddPossessionEvent = useCallback((event: PossessionEvent) => {
    setCardBundle((previous) => ({
      ...previous,
      possessionEvents: [...previous.possessionEvents, event],
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleUpdateLocation = useCallback((updatedCard: LocationCard) => {
    setCardBundle((previous) => ({
      ...previous,
      locationCards: previous.locationCards.map((card) => (
        card.locationId === updatedCard.locationId ? updatedCard : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleUpdateFaction = useCallback((updatedCard: FactionCard) => {
    setCardBundle((previous) => ({
      ...previous,
      factionCards: previous.factionCards.map((card) => (
        card.factionId === updatedCard.factionId ? updatedCard : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleAutonomyLevelChange = useCallback((level: AutonomyLevel) => {
    workspaceStore.setAutonomyLevel(level);
  }, [workspaceStore]);

  const handleShutdownAi = useCallback((next: { readonly level: AutonomyLevel; readonly panels: PanelVisibility }) => {
    workspaceStore.setAutonomyLevel(next.level);
    (Object.keys(next.panels) as Array<keyof PanelVisibility>).forEach((panelName) => {
      workspaceStore.setPanelVisible(panelName, next.panels[panelName]);
    });
  }, [workspaceStore]);

  const handleToggleContextSegment = useCallback((segmentId: string, included: boolean) => {
    if (included) return;
    setManualContextSegments((previous) =>
      previous.filter((segment) => segment.segmentId !== segmentId),
    );
    setSlotStatusText(`已从上下文快照排除 ${segmentId}`);
  }, []);

  const handleAddManualContextSegment = useCallback((segment: ContextSegment) => {
    setManualContextSegments((previous) => [...previous, segment]);
  }, []);

  const handleRunSearch = useCallback(() => {
    if (project === null || searchState.query.trim().length === 0) {
      setSearchState((previous) => ({ ...previous, statusText: '请输入检索词后再搜索' }));
      return;
    }
    setSearchState((previous) => ({ ...previous, statusText: '检索中…' }));
    void platformClient.searchManuscript({
      projectId: project.projectId,
      query: searchState.query,
      useRegex: searchState.useRegex,
      matchWholeWord: searchState.matchWholeWord,
      scopes: [...searchScopes],
      limit: MAX_SEARCH_HITS,
      replacementPreview: searchState.replacementText.length > 0 ? searchState.replacementText : undefined,
    }).then((result) => {
      setSearchState((previous) => ({
        ...previous,
        hits: result.hits,
        selectedHitIds: result.hits.map((hit) => hit.hitId),
        totalCount: result.totalCount,
        statusText: `命中 ${result.totalCount} 处（显示前 ${result.hits.length} 处）`,
      }));
      const currentSceneId = activeSceneIdRef.current;
      if (currentSceneId !== null) {
        const visibleRanges = result.hits
          .filter((hit) => hit.sceneId === currentSceneId)
          .map((hit) => ({ from: hit.startUtf16Offset, to: hit.endUtf16Offset }));
        setActiveSearchDecorations(
          createSearchRangeDecorations(visibleRanges, activeSceneTextRef.current, 'xiopus-search-hit'),
        );
      }
    }).catch((error: unknown) => {
      setSearchState((previous) => ({ ...previous, statusText: `检索失败：${String(error)}` }));
    });
  }, [project, searchScopes, searchState]);

  const handleReplaceHits = useCallback(() => {
    if (project === null) {
      setSearchState((previous) => ({ ...previous, statusText: '作品尚未创建，无法替换' }));
      return;
    }
    if (searchState.selectedHitIds.length === 0) {
      setSearchState((previous) => ({ ...previous, statusText: '请先选择要替换的命中项' }));
      return;
    }
    flushPendingSaveRefCallback();
    void platformClient.replaceManuscript({
      projectId: project.projectId,
      hitIds: [...searchState.selectedHitIds],
      replacementText: searchState.replacementText,
    }).then((result) => {
      setUndoHistory([]);
      setRedoHistory([]);
      setActiveSearchDecorations(undefined);
      const affectedSet = new Set(result.affectedSceneIds);
      void Promise.all(result.affectedSceneIds.map((sceneId) => {
        const node = nodes.find((candidate) => candidate.nodeId === sceneId) ?? null;
        return platformClient.loadSceneText({
          projectDirectory: project.projectDirectory,
          sceneRelativePath: sceneRelativePathForNode(node, sceneId),
        }).then((refreshedText) => ({ sceneId, refreshedText }));
      })).then((refreshed) => {
        setSceneTextByNode((previous) => {
          const updated = { ...previous };
          for (const item of refreshed) {
            updated[item.sceneId] = item.refreshedText;
          }
          return updated;
        });
      }).catch((error: unknown) => {
        setSaveErrorText(`替换后重读正文失败：${String(error)}`);
      });
      setSearchState((previous) => ({
        ...previous,
        hits: previous.hits.filter((hit) => !affectedSet.has(hit.sceneId)),
        selectedHitIds: [],
        statusText: `已替换 ${result.replacedCount} 处，撤销快照 ${result.undoSnapshotId}`,
      }));
      setSnapshotStatusText(`批量替换已留撤销快照 ${result.undoSnapshotId}`);
      workspaceStore.setSaveStatus('saved');
    }).catch((error: unknown) => {
      setSearchState((previous) => ({ ...previous, statusText: `替换失败：${String(error)}` }));
    });
  }, [flushPendingSaveRefCallback, nodes, project, searchState, workspaceStore]);

  const handlePreviewImport = useCallback(() => {
    if (project === null || importState.sourcePath.trim().length === 0) {
      setImportState((previous) => ({ ...previous, statusText: '请填写项目目录内的外部正文路径' }));
      return;
    }
    void platformClient.importExternalManuscript({
      projectId: project.projectId,
      sourcePath: importState.sourcePath.trim(),
      format: importState.format,
      encoding: importState.encoding,
      previewOnly: true,
    }).then((result) => {
      setImportState((previous) => ({
        ...previous,
        preview: {
          importPreviewId: result.importPreviewId,
          detectedEncoding: result.detectedEncoding,
          nodes: result.nodes,
        },
        statusText: `预览 ${result.nodes.length} 个结构节点（编码 ${result.detectedEncoding}，尚未写入真源）`,
      }));
    }).catch((error: unknown) => {
      setImportState((previous) => ({ ...previous, preview: null, statusText: `导入预览失败：${String(error)}` }));
    });
  }, [importState, project]);

  const handleApplyImport = useCallback(() => {
    if (project === null || importState.preview === null) {
      setImportState((previous) => ({ ...previous, statusText: '请先执行导入预览' }));
      return;
    }
    flushPendingSaveRefCallback();
    void platformClient.importExternalManuscript({
      projectId: project.projectId,
      sourcePath: importState.sourcePath.trim(),
      format: importState.format,
      encoding: importState.encoding,
      previewOnly: false,
      importPreviewId: importState.preview.importPreviewId,
    }).then((result) => {
      setImportState((previous) => ({
        ...previous,
        preview: null,
        statusText: `已应用导入 ${result.nodes.length} 个场景节点；请从结构树刷新或重新打开作品`,
      }));
      void openProject(project).catch((error: unknown) => {
        setSaveErrorText(`导入后刷新作品失败：${String(error)}`);
      });
    }).catch((error: unknown) => {
      setImportState((previous) => ({ ...previous, statusText: `应用导入失败：${String(error)}` }));
    });
  }, [flushPendingSaveRefCallback, importState, openProject, project]);

  const handleFetchWordCount = useCallback(() => {
    if (project === null) {
      setWordCountStatusText('作品尚未创建，无法统计字数');
      return;
    }
    void platformClient.fetchWordCount({ projectId: project.projectId, granularity: 'book' })
      .then((result) => {
        setWordCountResult(result.buckets);
        setWordCountStatusText(`主进程字数统计：总计 ${result.totalCount} 字`);
      })
      .catch((error: unknown) => {
        setWordCountStatusText(`字数统计失败：${String(error)}`);
      });
  }, [project]);

  const handleExportRequested = useCallback((format: ExportFormatId, options: ExportLayoutOptions) => {
    if (project === null) {
      setExportStatusText('请先打开或创建作品再导出');
      return;
    }
    const targetPath = exportTargetPath.trim() || suggestedExportTargetPath(project.projectDirectory, format);
    setExportTargetPath(targetPath);
    const manuscript = buildExportManuscript(project.title, nodes, sceneTextByNodeRef.current);
    const exportOptions = resolveExportOptions({
      ...exportLayoutOptions,
      format: format === 'txt' ? 'txt' : format === 'markdown' ? 'markdown' : format === 'docx' ? 'docx-html' : format === 'epub' ? 'epub-html' : format === 'pdf' ? 'pdf-html' : 'markdown',
      includeToc: options.includeToc,
      includePageNumbers: options.includePageNumbers,
      includeAppendix: options.includeAppendix,
      title: project.title,
      lineBreakStyle: options.lineBreakStyle,
    }) as ExportOptions;
    if (format === 'docx' || format === 'epub') {
      void (async () => {
        const bytes = format === 'docx'
          ? await exportDocx(manuscript, exportOptions)
          : await exportEpub(manuscript, activeFormatPreset, exportOptions);
        return platformClient.exportManuscriptFileBytes({
          targetPath,
          contentBase64: bytesToBase64(bytes),
        });
      })().then((writtenPath) => {
        setExportStatusText(
          `已生成真 ${format.toUpperCase()} 文件至 ${writtenPath}；真机阅读器兼容性未实测`,
        );
      }).catch((error: unknown) => {
        setExportStatusText(`${format.toUpperCase()} 导出失败：${String(error)}`);
      });
      return;
    }
    if (format === 'pdf') {
      const printable = buildPrintableDocument(manuscript, activeFormatPreset, exportOptions);
      setExportStatusText(
        `PDF 按系统打印另存为 PDF：${printable.callContract.commandName}（${printable.callContract.deliveryMode}，标题 ${printable.documentTitle}）`,
      );
      return;
    }
    const content = renderExportContent(format, manuscript, activeFormatPreset, exportOptions);
    if (content === null) {
      setExportStatusText('暂不可导出：当前格式尚未提供对应渲染器');
      return;
    }
    void platformClient.exportManuscriptFile({ targetPath, content })
      .then((writtenPath) => {
        setExportStatusText(`已${options.chinesePunctuationRules ? '按中文标点规则' : '按原始标点'}导出 ${format} 至 ${writtenPath}`);
      })
      .catch((error: unknown) => {
        setExportStatusText(`导出失败：${String(error)}`);
      });
  }, [activeFormatPreset, exportLayoutOptions, exportTargetPath, nodes, project]);

  const handleProjectArchiveRequested = useCallback(() => {
    if (project === null) {
      setExportStatusText('请先打开或创建作品再备份');
      return;
    }
    const targetPath = backupTargetPath.trim()
      || `${project.projectDirectory}/exports/${project.title.replace(/[\\/:*?"<>|]/g, '_')}-backup.zip`;
    setBackupTargetPath(targetPath);
    void platformClient.archiveProjectBackup({ projectId: project.projectId, targetPath })
      .then((archivedPath) => {
        setExportStatusText(`全项目备份已写入 ${archivedPath}（不含密钥与凭据）`);
      })
      .catch((error: unknown) => {
        setExportStatusText(`备份失败：${String(error)}`);
      });
  }, [backupTargetPath, project]);

  const refreshTrashEntries = useCallback(() => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.listTrashEntries({ projectId: currentProject.projectId })
      .then((entries) => setTrashEntries(entries))
      .catch((error: unknown) => setTrashStatusText(`回收站加载失败：${String(error)}`));
  }, []);

  const handleSoftDeleteScene = useCallback((nodeId: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    const node = nodes.find((candidate) => candidate.nodeId === nodeId) ?? null;
    const relativePath = sceneRelativePathForNode(node, nodeId);
    void platformClient.listTrashEntries({ projectId: currentProject.projectId })
      .then((existing) => {
        const matched = existing.find((entry) => entry.original_relative_path === relativePath);
        const impact = matched?.reference_impact;
        const impactText = impact === undefined
          ? ''
          : `（引用影响：设定卡 ${impact.referencing_card_paths.length}、正文 ${impact.referencing_scene_paths.length}、场景卡 ${impact.referencing_scene_card_paths.length}）`;
        setTrashStatusText(`确认删除场景「${node?.displayTitle ?? relativePath}」到回收站${impactText}`);
        setTrashStatusText(`正在删除场景「${node?.displayTitle ?? relativePath}」到回收站`);
        return platformClient.softDeleteScene({ projectId: currentProject.projectId, originalRelativePath: relativePath });
      })
      .then((entry) => {
        setTrashStatusText(`已移入回收站：${entry.original_relative_path}（引用影响由主进程记录）`);
        setNodes((previous) => previous.filter((candidate) => candidate.nodeId !== nodeId));
        void persistStructureNodes(nodes.filter((candidate) => candidate.nodeId !== nodeId), nodes);
        refreshTrashEntries();
      })
      .catch((error: unknown) => setTrashStatusText(`删除到回收站失败：${String(error)}`));
  }, [nodes, persistStructureNodes, refreshTrashEntries]);

  const handleRestoreFromTrash = useCallback((trashId: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.restoreFromTrash({ projectId: currentProject.projectId, trashId })
      .then((entry) => {
        setTrashStatusText(`已还原到原位置：${entry.original_relative_path}`);
        refreshTrashEntries();
        void openProject(currentProject);
      })
      .catch((error: unknown) => setTrashStatusText(`回收站还原失败：${String(error)}`));
  }, [openProject, refreshTrashEntries]);

  const handlePurgeExpiredTrash = useCallback(() => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.purgeExpiredTrash({ projectId: currentProject.projectId, retentionDays: 30 })
      .then((result) => {
        setTrashStatusText(`已清理过期回收站条目 ${result.removedCount} 条，剩余 ${result.remainingCount} 条`);
        refreshTrashEntries();
      })
      .catch((error: unknown) => setTrashStatusText(`过期回收站清理失败：${String(error)}`));
  }, [refreshTrashEntries]);

  const handleConfirmWizard = useCallback((config: ProjectWizardConfig) => {
    void (async () => {
      try {
        const created = await platformClient.createProject({
          title: config.title,
          creationMode: config.creationMode,
          defaultFormatPresetId: config.defaultFormatPresetId,
          parentDirectory: '',
        });
        const target = toWorkspaceProject(created);
        const generated = generateInitialStructureTree(config.templateId, () => uuidv7(), {
          status: 'draft',
          sceneFileExtension: config.creationMode === 'screenplay' ? '.fountain' : '.md',
        });
        const treeNodes = generated.ok ? generated.tree.nodes : [];
        await platformClient.saveProjectStructure({ projectId: target.projectId, nodes: treeNodes });
        for (const node of treeNodes.filter((candidate) => candidate.levelKind === 'scene' && candidate.sceneFileRelativePath !== null)) {
          await platformClient.saveSceneText({
            projectDirectory: target.projectDirectory,
            projectId: target.projectId,
            sceneId: node.nodeId,
            sceneRelativePath: node.sceneFileRelativePath as string,
            text: '',
          });
        }
        setIsWizardVisible(false);
        await openProject(target);
        setSlotStatusText(`已按模板「${config.templateId}」创建作品「${created.title}」并落盘 ${treeNodes.length} 个结构节点`);
      } catch (error: unknown) {
        setSaveErrorText(`创建作品失败：${String(error)}`);
      }
    })();
  }, [openProject]);

  const handleCreateCharacterCardFromMention = useCallback((displayName: string) => {
    const cardId = uuidv7();
    const created = CharacterCardSchema.parse({
      id: cardId,
      version: 1,
      canonicalName: displayName,
      displayName,
      reading: '',
      aliasTable: [],
      identityLayer: { importance: 'supporting' },
      psychologyLayer: {},
      behaviorLayer: {},
      voiceSampleLibrary: { positiveSamples: [], negativeSamples: [] },
      relationLayer: [],
      freeNotes: {},
      addressDictionary: {},
    });
    setCardBundle((previous) => ({ ...previous, characterCards: [...previous.characterCards, created] }));
    setSelectedCharacterId(cardId);
    setSelectedHoverMention(null);
    markCardsChanged();
    setSlotStatusText(`已按疑似人名「${displayName}」新建角色卡草稿，需人工补全`);
  }, [markCardsChanged]);

  const handleRetryOperation = useCallback((failedEntry: OperationHistoryEntry) => {
    const params = buildRetryOperationParams(failedEntry, uuidv7(), 'user_regenerate');
    void startAiStream({
      operationId: params.operationId,
      projectId: params.projectId,
      providerId: params.providerId,
      taskKind: slotToTaskKind(params.slotId),
      slotId: params.slotId,
      baseUrl: customBaseUrlByProvider[params.providerId],
      prompt: '重试上次失败或取消的 AI 任务；仅输出建议文本，不得直接改写正文。',
      onChunk: (chunk) => setStreamState((previous) => previous === null ? previous : { ...previous, draftText: previous.draftText + chunk.deltaText }),
      onCompletion: (completion) => setSlotStatusText(`重试任务 ${params.operationId}：${completion.reason}`),
    }).catch((error: unknown) => setAiErrorText(`重试失败：${String(error)}`));
  }, [customBaseUrlByProvider]);

  const handleIntegrityCheckRequested = useCallback(() => {
    if (project === null) {
      setIntegrityStatusText('请先打开或创建作品再执行完整性自检');
      return;
    }
    void platformClient.checkIndexIntegrity({ projectId: project.projectId })
      .then((result) => {
        setIntegrityStatusText(result.consistent
          ? '项目目录与索引一致，正文真源无偏差'
          : `索引不一致（${result.discrepancyCount} 处）：${result.detail}`);
      })
      .catch((error: unknown) => {
        setIntegrityStatusText(`完整性自检失败：${String(error)}`);
      });
  }, [project]);

  const refreshProviderSecretStatuses = useCallback(() => {
    void Promise.all(PROVIDER_IDS.map((providerId) =>
      platformClient.getProviderSecretStatus({ providerId })
        .then((result) => ({ providerId, status: result }))
        .catch(() => ({ providerId, status: null })),
    )).then((entries) => {
      const statusMap: Record<string, CredentialProviderStatus> = {};
      for (const entry of entries) {
        if (entry.status !== null) {
          statusMap[entry.providerId] = {
            providerId: entry.status.providerId,
            displayName: entry.status.providerId,
            status: entry.status.status,
            fingerprint: entry.status.fingerprint ?? undefined,
          };
        }
      }
      setCredentialStatusByProvider(statusMap);
    });
  }, []);


  const handleCredentialManageRequested = useCallback((providerId: string) => {
    setSecretInputVisibleByProvider((previous) => ({ ...previous, [providerId]: true }));
    refreshProviderSecretStatuses();
  }, [refreshProviderSecretStatuses]);

  const handleSetProviderSecret = useCallback((providerId: string, secret: string) => {
    const trimmed = secret.trim();
    if (trimmed.length === 0) return;
    // 密钥只经单次 IPC 送入主进程凭据库，不写入 React 持久化状态、日志或项目文件。
    void platformClient.setProviderSecret({ providerId, secret: trimmed })
      .then((result) => {
        setCredentialStatusByProvider((previous) => ({
          ...previous,
          [providerId]: { providerId: result.providerId, displayName: result.providerId, status: result.status },
        }));
        setCredentialDraftByProvider((previous) => {
          const next = { ...previous };
          delete next[providerId];
          return next;
        });
        setSecretInputVisibleByProvider((previous) => ({ ...previous, [providerId]: false }));
        setSlotStatusText(`provider ${providerId} 密钥已存入系统凭据库（仅指纹可见）`);
      })
      .catch((error: unknown) => {
        setSlotStatusText(`provider ${providerId} 密钥保存失败：${String(error)}`);
      });
  }, []);

  const handleDeleteProviderSecret = useCallback((providerId: string) => {
    void platformClient.deleteProviderSecret({ providerId })
      .then((result) => {
        setCredentialStatusByProvider((previous) => ({
          ...previous,
          [providerId]: { providerId: result.providerId, displayName: result.providerId, status: result.status },
        }));
        setSecretInputVisibleByProvider((previous) => ({ ...previous, [providerId]: false }));
        setSlotStatusText(`provider ${providerId} 密钥已从系统凭据库删除`);
      })
      .catch((error: unknown) => {
        setSlotStatusText(`provider ${providerId} 密钥删除失败：${String(error)}`);
      });
  }, []);

  const handleNamedCheckpoint = useCallback((sceneId: string, label: string) => {
    if (project === null) {
      setSnapshotStatusText('作品尚未创建，无法打点');
      return;
    }
    const relativePath = sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    flushPendingSaveRefCallback();
    void platformClient.createSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId,
      label,
      reason: 'manual',
    }).then((result) => {
      setSnapshotStatusText(`已留命名快照 ${result.snapshot_id}（${relativePath}）`);
    }).catch((error: unknown) => {
      setSnapshotStatusText(`打点失败：${String(error)}`);
    });
  }, [flushPendingSaveRefCallback, nodes, project]);

  const handleRestoreSnapshot = useCallback((snapshotId: string) => {
    if (project === null) {
      setSnapshotStatusText('作品尚未创建，无法回退');
      return;
    }
    flushPendingSaveRefCallback();
    void platformClient.createSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId: activeSceneId ?? snapshotId,
      label: '回退前留档',
      reason: 'before_restore',
    }).then((backup) => platformClient.restoreSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      snapshotId,
    }).then((restoredCount) => ({ backupId: backup.snapshot_id, restoredCount })))
      .then((outcome) => {
        const sceneId = activeSceneIdRef.current;
        if (sceneId !== null) {
          void platformClient.loadSceneText({
            projectDirectory: project.projectDirectory,
            sceneRelativePath: activeSceneRelativePathRef.current,
          }).then((restoredText) => {
            setSceneTextByNode((previous) => ({ ...previous, [sceneId]: restoredText }));
          }).catch((error: unknown) => {
            setSaveErrorText(`回退后重读正文失败：${String(error)}`);
          });
        }
        setUndoHistory([]);
        setRedoHistory([]);
        setSnapshotStatusText(`已回退 ${outcome.restoredCount} 个场景，回退前留档 ${outcome.backupId}`);
        workspaceStore.setSaveStatus('saved');
      })
      .catch((error: unknown) => {
        setSnapshotStatusText(`快照回退失败：${String(error)}`);
      });
  }, [flushPendingSaveRefCallback, project, workspaceStore]);

  const createSnapshotBeforeAcceptance = useCallback(async (suggestion: SuggestionBlock) => {
    if (project === null) {
      throw new Error('作品尚未落盘，无法生成采纳前快照');
    }
    const result = await platformClient.createSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId: suggestion.sceneId,
      label: `采纳前快照 · ${suggestion.id}`,
      reason: 'before_ai_acceptance',
    });
    return markSnapshotBeforeAcceptance(suggestion, result.snapshot_id);
  }, [project]);

  const writeAcceptedTextToSource = useCallback(async (sceneId: string, acceptedText: string) => {
    if (project === null) {
      throw new Error('作品尚未落盘，无法写回真源');
    }
    const relativePath = sceneId === activeSceneId
      ? activeSceneRelativePath
      : sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    await platformClient.saveSceneText({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId,
      sceneRelativePath: relativePath,
      text: acceptedText,
    });
  }, [activeSceneId, activeSceneRelativePath, nodes, project]);

  const handleAcceptSuggestion = useCallback((suggestion: SuggestionBlock, acceptedText: string) => {
    void (async () => {
      try {
        const withSnapshot = await createSnapshotBeforeAcceptance(suggestion);
        const beforeText = sceneTextByNodeRef.current[suggestion.sceneId] ?? '';
        await writeAcceptedTextToSource(suggestion.sceneId, acceptedText);
        setLastAcceptedSuggestion({ suggestion, beforeText });
        setUndoHistory([]);
        setRedoHistory([]);
        setSceneTextByNode((previous) => ({ ...previous, [suggestion.sceneId]: acceptedText }));
        setActiveSuggestion(null);
        setDraftSuggestion(null);
        setSlotStatusText(`建议块已留快照 ${withSnapshot.snapshotBeforeAcceptance} 并人工采纳写回真源`);
        workspaceStore.setSaveStatus('saved');
      } catch (error: unknown) {
        setAiErrorText(`建议块采纳失败，正文真源未改动：${String(error)}`);
      }
    })();
  }, [createSnapshotBeforeAcceptance, workspaceStore, writeAcceptedTextToSource]);


  const handleUndoAcceptedSuggestion = useCallback(() => {
    if (lastAcceptedSuggestion === null || project === null) {
      setSlotStatusText('没有可单事务撤销的建议块采纳');
      return;
    }
    const { suggestion, beforeText } = lastAcceptedSuggestion;
    void platformClient.saveSceneText({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId: suggestion.sceneId,
      sceneRelativePath: sceneRelativePathForNode(nodes.find((node) => node.nodeId === suggestion.sceneId) ?? null, suggestion.sceneId),
      text: beforeText,
    }).then(() => {
      setSceneTextByNode((previous) => ({ ...previous, [suggestion.sceneId]: beforeText }));
      setLastAcceptedSuggestion(null);
      setSlotStatusText(`已采纳建议块 ${suggestion.id} 已单事务撤销并写回原正文`);
    }).catch((error: unknown) => {
      setAiErrorText(`建议块撤销失败：${String(error)}`);
    });
  }, [lastAcceptedSuggestion, nodes, project]);

  const handleRejectSuggestion = useCallback((suggestion: SuggestionBlock) => {
    setActiveSuggestion(null);
    setDraftSuggestion(null);
    setSlotStatusText(`建议块 ${suggestion.id} 已拒绝，正文真源未改动`);
  }, []);

  const handlePartialAcceptSuggestion = useCallback((
    suggestion: SuggestionBlock,
    acceptance: PartialAcceptance,
  ) => {
    if (acceptance.status === 'rejected') {
      handleRejectSuggestion(suggestion);
      return;
    }
    void (async () => {
      try {
        const withSnapshot = await createSnapshotBeforeAcceptance(suggestion);
        await writeAcceptedTextToSource(suggestion.sceneId, acceptance.acceptedText);
        setUndoHistory([]);
        setRedoHistory([]);
        setSceneTextByNode((previous) => ({ ...previous, [suggestion.sceneId]: acceptance.acceptedText }));
        setActiveSuggestion(null);
        setSlotStatusText(
          `建议块部分采纳（${acceptance.acceptedSegmentIds.length} 段）并留快照 ${withSnapshot.snapshotBeforeAcceptance}`,
        );
        workspaceStore.setSaveStatus('saved');
      } catch (error: unknown) {
        setAiErrorText(`建议块部分采纳失败，正文真源未改动：${String(error)}`);
      }
    })();
  }, [createSnapshotBeforeAcceptance, handleRejectSuggestion, workspaceStore, writeAcceptedTextToSource]);

  const handleCancelAiOperation = useCallback(() => {
    const handle = aiHandleRef.current;
    if (handle === null) {
      setSlotStatusText('当前没有运行中的 AI 流式任务');
      return;
    }
    void handle.cancel().then((cancelled) => {
      setSlotStatusText(cancelled ? 'AI 流式任务已显式取消' : 'AI 流式任务已结束或无法取消');
    }).catch((error: unknown) => {
      setAiErrorText(`取消 AI 操作失败：${String(error)}`);
    });
  }, []);

  const handleRunSlot = useCallback((slotId: string) => {
    if (project === null) {
      setAiErrorText('作品尚未创建，无法启动 AI 操作');
      return;
    }
    if (aiHandleRef.current !== null) {
      setAiErrorText('已有 AI 流式任务运行中，请先取消或等待完成');
      return;
    }
    // L0/L1 无模型时仍允许通过默认 provider 发起显式人工请求；档位在调用历史与审阅门槛中生效。
    const currentAutonomyLevel = workspaceStore.autonomyLevel;
    const streamedProviderId = modelBySlot[slotId] ?? DEFAULT_AI_PROVIDER_ID;
    // 实际发送内容与七层上下文预览同源，正文只作为变量值经高熵分隔符包裹发送。
    const generationBundle = buildGenerationPrompt({
      mode: generationMode,
      sceneText: activeSceneText,
      characterSheet: contextSnapshot.includedSegments.map((segment) => segment.text).join('\n'),
      targetViewpointName: viewpointCharacter,
      tenseTarget: null,
      emotionTarget: null,
      styleConstraints: [],
    });
    const activeTemplate = promptTemplates.find((template) => template.templateId === selectedPromptTemplateId);
    let systemPrompt = generationBundle.systemPrompt;
    if (activeTemplate !== undefined) {
      validatePromptTemplate(activeTemplate);
      const guarded = wrapManuscriptForPrompt(activeSceneText);
      const rendered = renderPromptTemplate(
        activeTemplate,
        { SceneText: activeSceneText, CharacterSheet: generationBundle.systemPrompt },
        activeTemplate.wrapManuscriptWithDelimiter ? guarded : null,
      );
      systemPrompt = `${rendered.systemPrompt}\n${generationBundle.systemPrompt}`;
    }
    const prompt = [
      ...contextSnapshot.includedSegments.map((segment) => `[${segment.sourceLabel}]\n${segment.text}`),
      systemPrompt,
      generationBundle.wrappedManuscript,
    ].join('\n');
    const operationId = uuidv7();
    void (async () => {
      try {
        const handle = await startAiStream({
          operationId,
          projectId: project.projectId,
          providerId: streamedProviderId,
          taskKind: slotToTaskKind(slotId),
          slotId,
          baseUrl: customBaseUrlByProvider[streamedProviderId],
          prompt,
          onChunk: (chunk) => {
            setStreamState((previous) => previous === null ? previous : {
              ...previous,
              draftText: previous.draftText + chunk.deltaText,
            });
          },
          onCompletion: (completion: AiStreamCompletion) => {
            aiHandleRef.current = null;
            if (completion.reason === 'completed') {
              setSlotStatusText(`任务槽位 ${slotId} 流式完成，建议在审阅区人工裁决`);
            } else if (completion.reason === 'cancelled') {
              setSlotStatusText(`任务槽位 ${slotId} 已取消`);
            } else {
              setAiErrorText(`任务槽位 ${slotId} 失败：${completion.errorMessage ?? '未知错误'}`);
            }
            setStreamState(null);
          },
        });
        aiHandleRef.current = handle;
        setOperationHistory((previous) => appendOperationHistory(previous, {
          entryId: uuidv7(),
          operationId: handle.operationId,
          projectId: project.projectId,
          rootOperationId: handle.operationId,
          attemptNumber: 1,
          slotId: slotId as OperationHistoryEntry['slotId'],
          providerId: streamedProviderId,
          modelId: streamedProviderId,
          snapshotId: '',
          autonomyLevel: currentAutonomyLevel,
          status: 'running',
          startedAt: new Date().toISOString(),
          finishedAt: null,
          usage: null,
          retryReason: null,
          parentOperationId: null,
          errorMessage: null,
          idempotencyKey: handle.operationId,
        }));
        setStreamState({ operationId: handle.operationId, slotId, draftText: '' });
        setSlotStatusText(`任务槽位 ${slotId} 已通过 ${streamedProviderId} 启动真实流式请求`);
      } catch (error: unknown) {
        aiHandleRef.current = null;
        setStreamState(null);
        setAiErrorText(`任务槽位 ${slotId} 启动失败：${String(error)}`);
      }
    })();
  }, [activeSceneText, contextSnapshot.includedSegments, customBaseUrlByProvider, generationMode, modelBySlot, project, promptTemplates, selectedPromptTemplateId, viewpointCharacter, workspaceStore.autonomyLevel]);

  const handleFinalizeStreamDraft = useCallback(() => {
    if (streamState === null || activeSceneId === null) return;
    const draftText = streamState.draftText.trim();
    if (draftText.length === 0) {
      setAiErrorText('流式输出为空，无法生成建议块');
      return;
    }
    setActiveSuggestion(
      SuggestionBlockSchema.parse({
        id: uuidv7(),
        sceneId: activeSceneId,
        originalText: activeSceneText,
        suggestedText: draftText,
        status: 'pending',
        origin: 'ai',
        snapshotBeforeAcceptance: null,
        acceptedText: null,
      }),
    );
    setStreamState(null);
    setDraftSuggestion(activeSuggestion);
    setSlotStatusText('已生成待审阅建议块草稿；请逐条人工裁决，采纳前会先留快照');
  }, [activeSceneId, activeSceneText, streamState]);

  const smartViews: SmartViewDefinition[] = useMemo(() => [
    { viewId: 'drafting', label: '写作中', statuses: ['draft', 'revising', 'needs_patch'], tags: [] },
    { viewId: 'finalized', label: '已定稿', statuses: ['finalized'], tags: [] },
  ], []);

  const sceneTitlesById = useMemo(() => Object.fromEntries(
    nodes.map((node) => [node.nodeId, node.displayTitle]),
  ), [nodes]);

  const worldEntries: readonly WorldEntrySummary[] = useMemo(() => [
    ...cardBundle.locationCards.map((card) => ({
      entryId: card.locationId,
      entryType: 'location' as const,
      title: card.canonicalName,
      summary: card.geography || card.appearance,
    })),
    ...cardBundle.factionCards.map((card) => ({
      entryId: card.factionId,
      entryType: 'faction' as const,
      title: card.shortName,
      summary: card.purpose,
    })),
    ...cardBundle.itemCards.map((card) => ({
      entryId: card.id,
      entryType: 'item' as const,
      title: card.name,
      summary: card.appearance || card.properties.ruleText,
    })),
    ...cardBundle.worldRules.map((rule) => ({
      entryId: rule.ruleId,
      entryType: 'rule' as const,
      title: rule.title,
      summary: rule.ruleText,
    })),
  ], [cardBundle]);

  const wordCounts: WordCountBreakdown = useMemo(() => {
    const bucket = wordCountResult?.find((candidate) => candidate.nodeId === activeSceneId)
      ?? wordCountResult?.[0];
    const total = bucket?.totalCount ?? activeSceneText.replace(/\s/g, '').length;
    return {
      total,
      prose: bucket?.proseCount ?? total,
      dialogue: bucket?.dialogueCount ?? 0,
      narration: bucket?.proseCount ?? total,
      annotation: bucket?.annotationCount ?? 0,
    };
  }, [activeSceneId, activeSceneText, wordCountResult]);

  const dailyRecords: readonly DailyWritingRecord[] = useMemo(() => {
    const date = new Date();
    const isoDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return [{ date: isoDate, words: wordCounts.total, minutes: 0 }];
  }, [wordCounts.total]);

  const statusMessages = [
    backendProbe.statusText,
    backendProbe.fts5Text,
    backendProbe.errorText,
    saveErrorText,
    aiErrorText,
    statusFilterText,
    slotStatusText,
    cardsPersisted ? '设定已从项目目录还原' : '项目目录暂无设定卡',
    `审稿问题 ${reviewIssueCounts(reviewSummary).error} 错误 / ${reviewIssueCounts(reviewSummary).warning} 警告`,
    cardsDirty ? '设定有未保存改动' : null,
    searchState.statusText,
    importState.statusText,
    wordCountStatusText,
    snapshotStatusText,
    exportStatusText,
    integrityStatusText,
    trashStatusText,
    trashEntries.length > 0 ? `回收站条目：${trashEntries.length}` : null,
    selectedTermId !== null ? `已选术语卡：${selectedTermId}` : null,
    externalConflictText,
    uncleanDraftNotice,
    `AI 调用历史：${operationHistory.length} 条`,
    ...queryOperationHistory(operationHistory, { projectId: project?.projectId ?? '', rootOperationId: null, slotId: null, statuses: [], limit: 50 }).map((entry) => `${entry.slotId} ${entry.status}`),
    activeSuggestion !== null ? '待审阅建议块：1（人工裁决后才写入正文）' : null,
    `上下文快照 ${contextSnapshot.includedSegments.length} 段 / ${contextSnapshot.tokenBudget} token`,
    contextPresetNames.length > 0
      ? `上下文配置预设：${contextPresetNames.join('、')}`
      : null,
  ].filter((message): message is string => message !== null);
  const hasStatusError =
    backendProbe.errorText !== null || saveErrorText !== null || aiErrorText !== null;

  const cardImportExportItems: readonly { readonly kind: CardKind; readonly card: AnyCard }[] = useMemo(() => [
    ...cardBundle.characterCards.map((card): { kind: CardKind; card: AnyCard } => ({ kind: 'character', card })),
    ...Object.values(cardBundle.sceneCards).map((card): { kind: CardKind; card: AnyCard } => ({ kind: 'scene', card })),
    ...cardBundle.itemCards.map((card): { kind: CardKind; card: AnyCard } => ({ kind: 'item', card })),
    ...cardBundle.locationCards.map((card): { kind: CardKind; card: AnyCard } => ({ kind: 'location', card })),
    ...cardBundle.factionCards.map((card): { kind: CardKind; card: AnyCard } => ({ kind: 'faction', card })),
    ...cardBundle.worldRules.map((card): { kind: CardKind; card: AnyCard } => ({ kind: 'worldRule', card })),
  ], [cardBundle]);

  const settingNetworkEntities: readonly SettingNetworkEntity[] = useMemo(() => [
    ...cardBundle.characterCards.map((card) => ({ entityId: card.id, displayName: card.canonicalName, kind: 'character' as const })),
    ...cardBundle.locationCards.map((card) => ({ entityId: card.locationId, displayName: card.canonicalName, kind: 'location' as const })),
    ...cardBundle.factionCards.map((card) => ({ entityId: card.factionId, displayName: card.shortName, kind: 'faction' as const })),
    ...cardBundle.itemCards.map((card) => ({ entityId: card.id, displayName: card.name, kind: 'item' as const })),
  ], [cardBundle.characterCards, cardBundle.factionCards, cardBundle.itemCards, cardBundle.locationCards]);

  const settingNetworkReferences: readonly SettingNetworkReference[] = useMemo(() => [
    ...cardBundle.factionCards.flatMap((faction) => faction.coreMemberIds.map((characterId) => ({
      referenceId: `${faction.factionId}-member-${characterId}`,
      sourceEntityId: faction.factionId,
      targetEntityId: characterId,
      relationLabel: '核心成员',
    }))),
    ...cardBundle.factionCards.flatMap((faction) => faction.relations.map((relation) => ({
      referenceId: `${faction.factionId}-rel-${relation.targetFactionId}`,
      sourceEntityId: faction.factionId,
      targetEntityId: relation.targetFactionId,
      relationLabel: relation.stance,
    }))),
    ...cardBundle.itemCards.flatMap((item) => item.references.characterIds.map((characterId) => ({
      referenceId: `${item.id}-ref-${characterId}`,
      sourceEntityId: item.id,
      targetEntityId: characterId,
      relationLabel: '关联角色',
    }))),
  ], [cardBundle.factionCards, cardBundle.itemCards]);

  const handleImportCards = useCallback((incoming: readonly { readonly kind: CardKind; readonly card: AnyCard }[]) => {
    const preview = parseCardImportText(JSON.stringify({ format: 'xiopus-card-bundle', version: 1, cards: incoming }), cardImportExportItems);
    const resolutionByCardId: Record<string, 'skip' | 'overwrite' | 'keepBoth'> = {};
    for (const conflict of preview.conflicts) {
      resolutionByCardId[conflict.cardId] = 'skip';
    }
    const resolved = resolveCardImport(preview, cardImportExportItems, resolutionByCardId);
    if (resolved.accepted.length === 0) {
      setSlotStatusText(`导入预览：${preview.conflicts.length} 条冲突已跳过，无新卡片写入`);
      return;
    }
    setCardBundle((previous) => {
      const next = { ...previous };
      for (const entry of resolved.accepted) {
        switch (entry.kind) {
          case 'character': next.characterCards = [...next.characterCards, entry.card as unknown as CharacterCard]; break;
          case 'scene': next.sceneCards = { ...next.sceneCards, [(entry.card as unknown as SceneCard).nodeId]: entry.card as unknown as SceneCard }; break;
          case 'item': next.itemCards = [...next.itemCards, entry.card as unknown as ItemCard]; break;
          case 'location': next.locationCards = [...next.locationCards, entry.card as unknown as LocationCard]; break;
          case 'faction': next.factionCards = [...next.factionCards, entry.card as unknown as FactionCard]; break;
          case 'worldRule': next.worldRules = [...next.worldRules, entry.card as unknown as WorldRule]; break;
        }
      }
      return next;
    });
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) {
      void persistCardBundle(cardBundleRef.current, currentProject.projectId);
    }
    setSlotStatusText(`已导入 ${resolved.accepted.length} 张卡，跳过 ${preview.conflicts.length} 条冲突并落盘`);
  }, [cardImportExportItems, markCardsChanged, persistCardBundle]);

  const handleExportCards = useCallback((documents: readonly { readonly format: 'json' | 'markdown'; readonly text: string }[]) => {
    const currentProject = projectRef.current;
    if (currentProject === null || documents.length === 0) return;
    void Promise.all(documents.map((document, index) =>
      platformClient.exportManuscriptFile({
        targetPath: `${currentProject.projectDirectory}/exports/cards-${index + 1}.${document.format === 'json' ? 'json' : 'md'}`,
        content: document.text,
      }),
    )).then((paths) => setSlotStatusText(`卡片导出完成：${paths.join('、')}`))
      .catch((error: unknown) => setSlotStatusText(`卡片导出失败：${String(error)}`));
  }, []);

  const handleCreatePlotLine = useCallback((draft: PlotLineCreateDraft) => {
    const parsed = PlotLineSchema.safeParse(draft);
    if (!parsed.success) {
      setSlotStatusText(`情节线校验失败：${parsed.error.issues[0]?.message ?? '未知原因'}`);
      return;
    }
    setCardBundle((previous) => ({ ...previous, plotLines: [...previous.plotLines, parsed.data] }));
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(cardBundleRef.current, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleUpdatePlotLine = useCallback((plotLine: PlotLine) => {
    setCardBundle((previous) => ({
      ...previous,
      plotLines: previous.plotLines.map((entry) => (entry.plotLineId === plotLine.plotLineId ? plotLine : entry)),
    }));
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(cardBundleRef.current, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleRequestStepDraft = useCallback((request: OutlineGenerationRequestPayload) => {
    if (project === null) return;
    void startAiStream({
      operationId: uuidv7(),
      projectId: project.projectId,
      providerId: modelBySlot[request.stepId] ?? DEFAULT_AI_PROVIDER_ID,
      taskKind: 'continue_writing',
      slotId: request.stepId,
      prompt: [request.instruction, request.delimiter, request.wrappedText].join('\n'),
      onChunk: (chunk) => setStreamState((previous) => previous === null ? previous : { ...previous, draftText: previous.draftText + chunk.deltaText }),
      onCompletion: (completion) => setSlotStatusText(`分步大纲草稿 ${request.stepId}：${completion.reason}（须人工确认后才写结构树）`),
    }).catch((error: unknown) => setAiErrorText(`分步大纲草稿失败：${String(error)}`));
  }, [modelBySlot, project]);

  const handleConfirmStepDraft = useCallback((confirmation: OutlineGenerationConfirmation) => {
    if (activeSceneId === null || activeSuggestion !== null) return;
    setActiveSuggestion(SuggestionBlockSchema.parse({
      id: uuidv7(),
      sceneId: activeSceneId,
      originalText: activeSceneText,
      suggestedText: confirmation.acceptedText,
      status: 'pending',
      origin: 'ai',
      snapshotBeforeAcceptance: null,
      acceptedText: null,
    }));
    setSlotStatusText(`分步草稿 ${confirmation.stepId} 已进入建议块审阅，人工采纳后才写真源`);
  }, [activeSceneId, activeSceneText, activeSuggestion]);

  const handleCreateAnnotation = useCallback((annotation: InlineAnnotation) => {
    const normalized = annotation.anchorHash.length === 0
      ? { ...annotation, anchorHash: computeAnchorHash(activeSceneText.slice(annotation.startOffset, annotation.endOffset)) }
      : annotation;
    const parsed = InlineAnnotationSchema.safeParse(normalized);
    if (!parsed.success) return;
    setCardBundle((previous) => ({ ...previous, annotations: [...previous.annotations, parsed.data] }));
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(cardBundleRef.current, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleUpdateAnnotation = useCallback((annotation: InlineAnnotation) => {
    setCardBundle((previous) => ({
      ...previous,
      annotations: previous.annotations.map((entry) => (entry.annotationId === annotation.annotationId ? annotation : entry)),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleDeleteAnnotation = useCallback((annotationId: string) => {
    setCardBundle((previous) => ({
      ...previous,
      annotations: previous.annotations.filter((entry) => entry.annotationId !== annotationId),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleApplyRetentionPolicy = useCallback((_snapshotIds: readonly string[]) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.applySnapshotRetentionPolicy({
      projectId: currentProject.projectId,
      ...DEFAULT_SNAPSHOT_RETENTION_POLICY,
    }).then((result) => {
      const removed = new Set(result.removedSnapshotIds);
      setSnapshots((previous) => previous.filter((entry) => !removed.has(entry.snapshotId)));
      setSnapshotStatusText(`已按保留策略清理 ${result.removedCount} 条快照，剩余 ${result.remainingCount} 条`);
    }).catch((error: unknown) => setSnapshotStatusText(`保留策略执行失败：${String(error)}`));
  }, []);

  const handleToggleSnapshotLock = useCallback((snapshotId: string, locked: boolean) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.setSnapshotLock({
      projectId: currentProject.projectId,
      snapshotId,
      locked,
    }).then((applied) => {
      if (!applied) return;
      setSnapshots((previous) => previous.map((entry) => (
        entry.snapshotId === snapshotId && isSnapshotLockToggleAllowed(entry)
          ? { ...entry, isLocked: locked }
          : entry
      )));
      setSnapshotStatusText(`快照 ${snapshotId} 锁定状态已更新为 ${locked ? '已锁定' : '未锁定'}`);
    }).catch((error: unknown) => setSnapshotStatusText(`快照锁定失败：${String(error)}`));
  }, []);

  const shellProps: AppShellProps = {
    workspaceStore,
    themeMode: workspaceStore.themeName,
    saveStatus: workspaceStore.saveStatus,
    projectTitle: project?.title ?? '未打开作品',
    currentSceneTitle: selectedNode?.displayTitle ?? '未选择场景',
    projects: projects.map((entry) => ({
      projectId: entry.projectId,
      title: entry.title,
      projectPath: formatChineseProjectPath(entry.projectDirectory),
      formatPresetId: entry.formatPresetId,
    })),
    currentProjectId: project?.projectId ?? null,
    onSelectProject: (projectId) => {
      const chosen = projects.find((entry) => entry.projectId === projectId);
      if (chosen === undefined) return;
      flushPendingSaveRefCallback();
      void openProject(chosen).catch((error: unknown) => {
        setSaveErrorText(`切换作品失败：${String(error)}`);
      });
    },
    formatPresets: FORMAT_PRESETS,
    nodes,
    selectedNodeId,
    smartViews,
    structureActions,
    onStatusFilterChange: (statuses: readonly NodeStatus[]) => {
      setStatusFilterText(
        statuses.length > 0
          ? `状态筛选：${statuses.map((status) => NODE_STATUS_LABELS[status]).join('、')}`
          : null,
      );
    },
    sceneText: activeSceneText,
    writingMode: activeWritingMode,
    onSceneTextChange: handleSceneTextChange,
    onWritingModeChange: (mode) => {
      if (activeSceneId === null) return;
      setWritingModeByNode((previous) => ({ ...previous, [activeSceneId]: mode }));
    },
    onFormatPresetChange: (presetId) => {
      if (activeSceneId === null) return;
      setFormatPresetIdByNode((previous) => ({ ...previous, [activeSceneId]: presetId }));
    },
    onFocusModeChange: setIsFocusMode,
    onComparisonToggle: setIsComparisonVisible,
    onSaveRequested: handleSaveRequested,
    globalRenameTexts: nodes
      .filter((node) => node.levelKind === 'scene')
      .map((node) => ({
        label: node.displayTitle,
        text: [
          sceneTextByNode[node.nodeId] ?? '',
          cardBundle.sceneCards[node.nodeId]?.summary ?? '',
          cardBundle.sceneCards[node.nodeId]?.goal ?? '',
          cardBundle.sceneCards[node.nodeId]?.conflict ?? '',
        ].join('\n'),
      })),
    onRequestGlobalRename: (characterId, nextCanonicalName) => {
      handleUpdateCard(characterId, {
        patch: { canonicalName: nextCanonicalName },
        summary: `全局改名：${nextCanonicalName}`,
      });
    },
    onDeleteScene: handleSoftDeleteScene,
    onSaveStructure: (updatedNodes) => persistStructureNodes(updatedNodes, nodes),
    onListSnapshots: () => snapshots,
    onCreateFromTemplate: (templateKind, displayName) => {
      if (project === null) return;
      const nextCard = CharacterCardSchema.parse({
        id: uuidv7(),
        version: 1,
        canonicalName: displayName.trim() || '新角色',
        displayName: displayName.trim() || '新角色',
        aliasTable: [],
        identityLayer: { importance: 'supporting' },
        psychologyLayer: {},
        behaviorLayer: {},
        voiceSampleLibrary: { positiveSamples: [], negativeSamples: [] },
        relationLayer: [],
        freeNotes: { text: templateKind },
        addressDictionary: {},
      });
      const nextBundle = {
        ...cardBundle,
        characterCards: [...cardBundle.characterCards, nextCard],
      };
      setCardBundle(nextBundle);
      setSelectedCharacterId(nextCard.id);
      void persistCardBundle(nextBundle, project.projectId);
    },
    onDeriveCharacter: (sourceCharacterId, displayName) => {
      if (project === null) return;
      const sourceCard = cardBundle.characterCards.find((card) => card.id === sourceCharacterId);
      if (sourceCard === undefined) return;
      const nextCard = CharacterCardSchema.parse({
        ...sourceCard,
        id: uuidv7(),
        version: 1,
        canonicalName: displayName.trim() || `${sourceCard.canonicalName}·衍生`,
        displayName: displayName.trim() || `${sourceCard.displayName}·衍生`,
        relationLayer: [],
      });
      const nextBundle = {
        ...cardBundle,
        characterCards: [...cardBundle.characterCards, nextCard],
      };
      setCardBundle(nextBundle);
      setSelectedCharacterId(nextCard.id);
      void persistCardBundle(nextBundle, project.projectId);
    },
    appearanceRowsByCharacter,
    pomodoroEnabled,
    typewriterScrollEnabled,
    paragraphFadeEnabled,
    comparisonSourceText,
    characterCards: cardBundle.characterCards,
    stateEvents: cardBundle.stateEvents,
    selectedCharacterId,
    onSelectCharacter: setSelectedCharacterId,
    onUpdateCard: handleUpdateCard,
    onAddStateEvent: handleAddStateEvent,
    onDeleteStateEvent: handleDeleteStateEvent,
    onAutonomyLevelChange: handleAutonomyLevelChange,
    onShutdownAi: handleShutdownAi,
    onModelChange: (slotId, modelId) => {
      setModelBySlot((previous) => ({ ...previous, [slotId]: modelId }));
      setSlotStatusText(`任务槽位 ${slotId} 已指定 provider ${modelId}`);
    },
    onRunSlot: handleRunSlot,
    onToggleContextSegment: handleToggleContextSegment,
    onAddManualContextSegment: handleAddManualContextSegment,
    onSaveContextPreset: (presetName) => {
      setContextPresetNames((previous) => [...previous, presetName]);
    },
    contextSnapshot,
    availableModels: [...PROVIDER_IDS],
    activeSuggestion: activeSuggestion ?? undefined,
    onAcceptSuggestion: handleAcceptSuggestion,
    onRejectSuggestion: handleRejectSuggestion,
    onPartialAcceptSuggestion: handlePartialAcceptSuggestion,
    onCancelAiOperation: handleCancelAiOperation,
    initialView: 'writing',
    cardImportExportItems,
    onImportCards: handleImportCards,
    onExportCards: handleExportCards,
    settingNetworkEntities,
    settingNetworkReferences,
    settingNetworkMaxNodes: 60,
    settingNetworkShowMiniMap: true,
    visualization: {
      settingNetworkEntities,
      settingNetworkReferences,
      settingNetworkMaxNodes: 60,
      settingNetworkShowMiniMap: true,
      onSelectSettingEntity: (entityId) => {
        const character = cardBundle.characterCards.find((card) => card.id === entityId);
        if (character !== undefined) setSelectedCharacterId(character.id);
        const location = cardBundle.locationCards.find((card) => card.locationId === entityId);
        if (location !== undefined) setSelectedLocationId(location.locationId);
        const faction = cardBundle.factionCards.find((card) => card.factionId === entityId);
        if (faction !== undefined) setSelectedFactionId(faction.factionId);
        const item = cardBundle.itemCards.find((card) => card.id === entityId);
        if (item !== undefined) setSelectedItemId(item.id);
      },
    },
    onSelectSettingEntity: (entityId) => {
      const character = cardBundle.characterCards.find((card) => card.id === entityId);
      if (character !== undefined) setSelectedCharacterId(character.id);
      const location = cardBundle.locationCards.find((card) => card.locationId === entityId);
      if (location !== undefined) setSelectedLocationId(location.locationId);
      const faction = cardBundle.factionCards.find((card) => card.factionId === entityId);
      if (faction !== undefined) setSelectedFactionId(faction.factionId);
      const item = cardBundle.itemCards.find((card) => card.id === entityId);
      if (item !== undefined) setSelectedItemId(item.id);
    },
    outline: {
      plotLines: cardBundle.plotLines,
      onCreatePlotLine: handleCreatePlotLine,
      onUpdatePlotLine: handleUpdatePlotLine,
      onAttachScene: (plotLineId, nodeId) => {
        setCardBundle((previous) => ({
          ...previous,
          plotLines: previous.plotLines.map((entry) => (
            entry.plotLineId === plotLineId && !entry.sceneNodeIds.includes(nodeId)
              ? { ...entry, sceneNodeIds: [...entry.sceneNodeIds, nodeId] }
              : entry
          )),
        }));
        markCardsChanged();
      },
      onDetachScene: (plotLineId, nodeId) => {
        setCardBundle((previous) => ({
          ...previous,
          plotLines: previous.plotLines.map((entry) => (
            entry.plotLineId === plotLineId
              ? { ...entry, sceneNodeIds: entry.sceneNodeIds.filter((candidate) => candidate !== nodeId) }
              : entry
          )),
        }));
        markCardsChanged();
      },
      onRequestStepDraft: handleRequestStepDraft,
      onConfirmStepDraft: handleConfirmStepDraft,
      onRejectStepDraft: () => setSlotStatusText('已丢弃分步大纲草稿，未写真源'),
      sceneCard: activeSceneCard,
      blueprints: cardBundle.blueprints,
      foreshadows: cardBundle.foreshadows,
      maxNarrativePositions: Math.max(0, ...nodes.map((node) => node.narrativeOrder)),
      onSelectNode: structureActions.onSelectNode,
      onSceneCardChange: handleSceneCardChange,
      onExpandToManuscript: (card: SceneCard) => {
        const currentProject = projectRef.current;
        if (currentProject === null) return;
        const existingNode = nodes.find((node) => node.nodeId === card.nodeId);
        if (existingNode !== undefined && (sceneTextByNodeRef.current[card.nodeId] ?? '').trim().length > 0) {
          structureActions.onSelectNode(card.nodeId);
          return;
        }
        const relativePath = sceneRelativePathForNode(existingNode ?? null, card.nodeId);
        const sceneBody = [
          card.location.length > 0 ? `场景：${card.location}` : '',
          card.storyTime !== null ? `时间：${typeof card.storyTime === 'string' ? card.storyTime : JSON.stringify(card.storyTime)}` : '',
          card.summary.length > 0 ? card.summary : '',
          card.goal.length > 0 ? `目标：${card.goal}` : '',
          card.conflict.length > 0 ? `冲突：${card.conflict}` : '',
          card.turningPoint.length > 0 ? `转折：${card.turningPoint}` : '',
        ].filter((line) => line.length > 0).join('\n');
        void platformClient.saveSceneText({
          projectDirectory: currentProject.projectDirectory,
          projectId: currentProject.projectId,
          sceneId: card.nodeId,
          sceneRelativePath: relativePath,
          text: sceneBody,
        }).then(() => {
          setSceneTextByNode((previous) => ({ ...previous, [card.nodeId]: sceneBody }));
          if (existingNode === undefined) {
            const createdNode = StructureNodeSchema.parse({
              nodeId: card.nodeId,
              parentNodeId: null,
              levelKind: 'scene',
              displayTitle: card.summary.slice(0, 24) || card.location || '未命名场景',
              summary: card.summary,
              status: card.status,
              narrativeOrder: Math.max(0, ...nodes.map((node) => node.narrativeOrder)) + 1,
              sceneFileRelativePath: relativePath,
            });
            persistNodes([...nodes, createdNode], nodes);
          }
          structureActions.onSelectNode(card.nodeId);
          setSlotStatusText('已按场景卡摘要创建正文单元并落盘');
        }).catch((error: unknown) => {
          setSaveErrorText(`场景卡展开正文失败：${String(error)}`);
        });
      },
      onCreateBlueprint: (blueprint) => {
        setCardBundle((previous) => ({ ...previous, blueprints: [...previous.blueprints, blueprint] }));
        markCardsChanged();
      },
      onCreateForeshadow: (entry) => {
        setCardBundle((previous) => ({ ...previous, foreshadows: [...previous.foreshadows, entry] }));
        markCardsChanged();
      },
      onUpdateForeshadow: (entry) => {
        setCardBundle((previous) => ({
          ...previous,
          foreshadows: previous.foreshadows.map((candidate) => (
            candidate.foreshadowId === entry.foreshadowId ? entry : candidate
          )),
        }));
        markCardsChanged();
      },
      onDeleteForeshadow: (foreshadowId) => {
        setCardBundle((previous) => ({
          ...previous,
          foreshadows: previous.foreshadows.filter((candidate) => candidate.foreshadowId !== foreshadowId),
        }));
        markCardsChanged();
      },
      overdueWarnings,
      onChangeViewMode: () => {},
      onReorderNodes: (draggedNodeId, targetNodeId) => {
        const anchor = nodes.find((candidate) => candidate.nodeId === targetNodeId);
        if (anchor === undefined) return;
        structureActions.onMoveNode(draggedNodeId, {
          anchorNodeId: targetNodeId,
          parentNodeId: anchor.parentNodeId,
          position: 'before',
        });
      },
      onChangeNodeStatus: (nodeId, status) => {
        const before = nodes;
        persistNodes(before.map((node) => (node.nodeId === nodeId ? { ...node, status } : node)), before);
      },
      onBlueprintChange: (updatedBlueprint) => {
        setCardBundle((previous) => ({
          ...previous,
          blueprints: [
            ...previous.blueprints.filter((entry) => entry.blueprintId !== updatedBlueprint.blueprintId),
            updatedBlueprint,
          ],
        }));
        markCardsChanged();
      },
    },
    world: {
      entries: worldEntries,
      items: cardBundle.itemCards,
      possessionEvents: cardBundle.possessionEvents,
      locations: cardBundle.locationCards,
      factions: cardBundle.factionCards,
      worldRules: cardBundle.worldRules,
      termCards: cardBundle.termCards,
      selectedItemId,
      selectedLocationId,
      selectedFactionId,
      onQuickCapture: (entryType) => {
        if (entryType === 'item') handleCreateItem();
      },
      onSelectItem: setSelectedItemId,
      onCreateItem: handleCreateItem,
      onUpdateItem: handleUpdateItem,
      onAddPossessionEvent: handleAddPossessionEvent,
      onSelectLocation: setSelectedLocationId,
      onUpdateLocation: handleUpdateLocation,
      onSelectFaction: setSelectedFactionId,
      onUpdateFaction: handleUpdateFaction,
      onCreateFaction: () => {
        const factionId = uuidv7();
        const created = FactionCardSchema.parse({ factionId, version: 1, fullName: '新势力', shortName: '新势力' });
        setCardBundle((previous) => ({ ...previous, factionCards: [...previous.factionCards, created] }));
        setSelectedFactionId(factionId);
        markCardsChanged();
      },
      onCreateScrapbook: (textNote) => {
        const created = ItemCardSchema.parse({ id: uuidv7(), version: 1, name: textNote.trim().slice(0, 24) || '新素材', appearance: textNote });
        setCardBundle((previous) => ({ ...previous, itemCards: [...previous.itemCards, created] }));
        markCardsChanged();
      },
      onCreateRule: (rule) => {
        setCardBundle((previous) => ({ ...previous, worldRules: [...previous.worldRules, rule] }));
        markCardsChanged();
      },
      onUpdateRule: (rule) => {
        setCardBundle((previous) => ({
          ...previous,
          worldRules: previous.worldRules.map((candidate) => (candidate.ruleId === rule.ruleId ? rule : candidate)),
        }));
        markCardsChanged();
      },
      onDeleteRule: (ruleId) => {
        setCardBundle((previous) => ({
          ...previous,
          worldRules: previous.worldRules.filter((candidate) => candidate.ruleId !== ruleId),
        }));
        markCardsChanged();
      },
      onSelectTerm: setSelectedTermId,
      onCreateTerm: (card) => {
        setCardBundle((previous) => ({ ...previous, termCards: [...previous.termCards, card] }));
        setSelectedTermId(card.termId);
        markCardsChanged();
      },
      onUpdateTerm: (card) => {
        setCardBundle((previous) => ({
          ...previous,
          termCards: previous.termCards.map((candidate) => (candidate.termId === card.termId ? card : candidate)),
        }));
        markCardsChanged();
      },
      onDeleteTerm: (termId) => {
        setCardBundle((previous) => ({
          ...previous,
          termCards: previous.termCards.filter((candidate) => candidate.termId !== termId),
        }));
        markCardsChanged();
      },
    },
    review: {
      annotations: cardBundle.annotations,
      onCreateAnnotation: handleCreateAnnotation,
      onUpdateAnnotation: handleUpdateAnnotation,
      onDeleteAnnotation: handleDeleteAnnotation,
      onJumpToAnnotation: () => {
        if (activeSceneId !== null) structureActions.onSelectNode(activeSceneId);
      },
      issues: reviewSummary.issues,
      onIssueToSuggestion: handleIssueToSuggestion,
      onLocateReviewIssue: (issue) => {
        const target = nodes.find((node) => node.nodeId === issue.sceneId);
        if (target !== undefined) structureActions.onSelectNode(target.nodeId);
        setSlotStatusText(`已定位审稿报告问题：${issue.issueId}`);
      },
      onSuppressReviewIssue: (key) => {
        setCardBundle((previous) => ({
          ...previous,
          suppressedReviewKeys: [...new Set([...previous.suppressedReviewKeys, key])],
        }));
        markCardsChanged();
      },
      onDialogueSubmitSuggestion: handleDialogueSubmitSuggestion,
      onDialogueLocalError: (message) => setAiErrorText(message),
      reviewQueueItems: incrementalFactQueueItems,
      onAcceptFact: (fact: IncrementalFact) => {
        const currentProject = projectRef.current;
        if (currentProject === null) return;
        const card = cardBundleRef.current.characterCards.find((candidate) => candidate.id === fact.characterId);
        if (card === undefined) {
          setAiErrorText(`增量事实 ${fact.factId} 对应角色卡不存在，未改动真源`);
          return;
        }
        void platformClient.createSnapshot({
          projectDirectory: currentProject.projectDirectory,
          projectId: currentProject.projectId,
          sceneId: fact.narrativeAnchor?.sceneId ?? activeSceneIdRef.current ?? card.id,
          label: `采纳增量事实前快照 · ${fact.factId}`,
          reason: 'before_ai_acceptance',
        }).then((snapshotResult) => {
          setCardBundle((previous) => ({
            ...previous,
            characterCards: previous.characterCards.map((candidate) => (
              candidate.id === fact.characterId
                ? { ...candidate, version: candidate.version + 1, freeNotes: { ...candidate.freeNotes, text: [candidate.freeNotes.text, fact.claim].filter(Boolean).join('\n') } }
                : candidate
            )),
          }));
          markCardsChanged();
          void persistCardBundle({
            ...cardBundleRef.current,
            characterCards: cardBundleRef.current.characterCards.map((candidate) => (
              candidate.id === fact.characterId
                ? { ...candidate, version: candidate.version + 1, freeNotes: { ...candidate.freeNotes, text: [candidate.freeNotes.text, fact.claim].filter(Boolean).join('\n') } }
                : candidate
            )),
          }, currentProject.projectId).then(() => {
            setSlotStatusText(`增量事实 ${fact.factId} 经人工确认写入卡片，采纳前快照 ${snapshotResult.snapshot_id}`);
          });
        }).catch((error: unknown) => {
          setAiErrorText(`增量事实采纳失败，卡片真源未改动：${String(error)}`);
        });
      },
      onRejectFact: (fact) => setSlotStatusText(`已拒绝待确认增量事实 ${fact.factId}`),
      onBatchApproveLowRisk: (itemIds) => setSlotStatusText(`低风险批量确认 ${itemIds.length} 项需逐条人工裁决，未静默写卡`),
      reviewReport,
      dialoguePolishTask: dialogueContext?.task,
      dialogueVoiceScore: dialogueContext?.voiceScore,
      scenes: reviewSummary.scenes,
      suppressedKeys: reviewSummary.suppressionKeys,
      onLocateOriginal: () => setSlotStatusText('已按问题所在场景定位'),
      onSuppressIssues: (keys) => {
        setCardBundle((previous) => ({
          ...previous,
          suppressedReviewKeys: [...new Set([...previous.suppressedReviewKeys, ...keys])],
        }));
        markCardsChanged();
      },
      onRestoreSuppressedKey: (key) => {
        setCardBundle((previous) => ({
          ...previous,
          suppressedReviewKeys: previous.suppressedReviewKeys.filter((entry) => entry !== key),
        }));
        markCardsChanged();
      },
    },
    onLocateIssue: (location) => {
      const targetNode = nodes.find((node) => node.nodeId === location.sceneId)
        ?? nodes.find((node) => node.narrativeOrder === location.narrativeOrder);
      if (targetNode !== undefined) {
        structureActions.onSelectNode(targetNode.nodeId);
      }
      setSlotStatusText(`已定位审稿问题：${location.issue.title}`);
    },
    mentionEntries,
    searchRangeDecorations: activeSearchDecorations,
    editorAppearance,
    onRestoreSnapshot: handleRestoreSnapshot,
    history: {
      snapshots,
      onNamedCheckpoint: handleNamedCheckpoint,
      onCompareSnapshot: (snapshotId) => setSnapshotStatusText(`已选择对比快照 ${snapshotId}`),
      onBeforeRestoreBackup: (snapshotId) =>
        setSnapshotStatusText(`回退前为快照 ${snapshotId} 留档`),
      onRestoreSnapshot: handleRestoreSnapshot,
    },
    stats: {
      wordCounts,
      dailyGoalWords,
      dailyGoalMinutes,
      dailyRecords,
      wordCountMetrics,
      lengthComparison,
      pacingPoints,
      savedDailyGoal: { words: dailyGoalWords, minutes: dailyGoalMinutes },
      onExportWordCountReport: handleExportWordCountReport,
      onDailyGoalChange: (goal) => {
        setDailyGoalWords(goal.words);
        setDailyGoalMinutes(goal.minutes);
      },
    },
    export: {
      selectedFormat: exportFormat,
      layoutOptions: exportLayoutOptions,
      onFormatChange: (format) => {
        setExportFormat(format);
        if (project !== null) {
          setExportTargetPath(suggestedExportTargetPath(project.projectDirectory, format));
        }
      },
      onLayoutOptionsChange: setExportLayoutOptions,
      onExportRequested: handleExportRequested,
      onProjectArchiveRequested: handleProjectArchiveRequested,
      manuscript: buildExportManuscript(project?.title ?? '未打开作品', nodes, sceneTextByNode),
      webNovelOptions: webNovelExportOptions,
      onWebNovelOptionsChange: setWebNovelExportOptions,
      onWebNovelExport: handleWebNovelExport,
    },
    settings: {
      editorPaper,
      keymapBindings: DEFAULT_KEYMAP_BINDINGS,
      credentialProviders: PROVIDER_IDS.map((providerId) =>
        credentialStatusByProvider[providerId] ?? {
          providerId,
          displayName: providerId,
          status: 'missing',
        },
      ),
      onThemeChange: workspaceStore.setThemeName,
      onEditorPaperChange: (paper) => {
              setEditorPaper(paper);
              setEditorPaperApplied(paper);
            },
      onKeymapBindingChange: () => setSlotStatusText('快捷键绑定已在当前会话更新'),
      onCredentialManageRequested: handleCredentialManageRequested,
      onIntegrityCheckRequested: handleIntegrityCheckRequested,
      onPersistKeymap: (bindings) => {
        keymapRuntimeRef.current = createKeymapRuntime(bindings.map((binding) => ({
          commandId: binding.commandId,
          hotkey: binding.hotkey,
          enabled: binding.enabled,
        })));
        setSlotStatusText(`快捷键运行时已更新：${keymapRuntimeRef.current.bindings.length} 条绑定（中文 IME composition 期间自动跳过）`);
      },
      onPersistEditorPaper: (paper) => {
        setEditorPaper(paper);
        setEditorPaperApplied(paper);
      },
      onTestProviderConnection: (providerId, baseUrl) => {
        if (baseUrl !== undefined && !baseUrl.startsWith('https://')) {
          setSlotStatusText(`provider ${providerId} 的自定义 Base URL 必须为 https`);
          return;
        }
        void platformClient.testProviderConnection({
          providerId,
          customBaseUrl: baseUrl === undefined || baseUrl.length === 0 ? undefined : baseUrl,
        }).then((result) => {
          setSlotStatusText(
            `provider ${result.providerId} ${result.connected ? '已连接' : '未连接'}：${result.statusMessage}` +
            (result.latencyMs === null ? '' : ` · ${result.latencyMs}ms`),
          );
        }).catch((error: unknown) => {
          setSlotStatusText(`provider ${providerId} 连通性测试失败：${String(error)}`);
        });
      },
      onCustomBaseUrlChange: (providerId, baseUrl) => {
        if (baseUrl.length > 0 && !baseUrl.startsWith('https://')) {
          setSlotStatusText(`provider ${providerId} 的自定义 Base URL 必须为 https`);
          return;
        }
        setCustomBaseUrlByProvider((previous) => {
          const next = { ...previous };
          if (baseUrl.length === 0) delete next[providerId];
          else next[providerId] = baseUrl;
          return next;
        });
        setSlotStatusText(`provider ${providerId} 自定义 Base URL 已记录于当前会话`);
      },
      promptTemplates,
      selectedPromptTemplateId,
      onSelectPromptTemplate: setSelectedPromptTemplateId,
      onSavePromptTemplate: handleSavePromptTemplate,
      onRenderPromptPreview: (systemPrompt, delimiter) => {
        setSlotStatusText(`提示词预览已生成（${systemPrompt.length} 字${delimiter === null ? '' : '，含高熵分隔符'}）`);
      },
      automationRules,
      onToggleAutomationRule: (ruleId, enabled) =>
        setAutomationRules((previous) => previous.map((rule) => (rule.ruleId === ruleId ? { ...rule, enabled } : rule))),
      onSaveAutomationRule: handleSaveAutomationRule,
    },
    viewContent: {
      outline: (
        <div className="xiopus-tool-stack">
          <ForeshadowBoard
            entries={cardBundle.foreshadows}
            nodes={nodes}
            currentNarrativeOrder={selectedNode?.narrativeOrder ?? 0}
            maxNarrativePositions={Math.max(0, ...nodes.map((node) => node.narrativeOrder))}
            onSelectAnchorNode={structureActions.onSelectNode}
          />
          <section className="xi-feature-panel" aria-label="全文检索与替换">
            <header className="xi-feature-panel__header">
              <h2 className="xi-feature-panel__title">全文检索与替换</h2>
              <p className="xi-feature-panel__scope">正文真源检索 · UTF-16 偏移由主进程换算</p>
            </header>
            <div className="xi-feature-toolbar">
              <label htmlFor="xiopus-search-query">查找</label>
              <input
                id="xiopus-search-query"
                type="text"
                value={searchState.query}
                onChange={(event) => setSearchState((previous) => ({ ...previous, query: event.target.value }))}
              />
              <label htmlFor="xiopus-search-replacement">替换为</label>
              <input
                id="xiopus-search-replacement"
                type="text"
                value={searchState.replacementText}
                onChange={(event) => setSearchState((previous) => ({ ...previous, replacementText: event.target.value }))}
              />
              <label>
                <input
                  type="checkbox"
                  checked={searchState.useRegex}
                  onChange={(event) => setSearchState((previous) => ({ ...previous, useRegex: event.target.checked }))}
                />
                正则
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={searchState.matchWholeWord}
                  onChange={(event) => setSearchState((previous) => ({ ...previous, matchWholeWord: event.target.checked }))}
                />
                全词
              </label>
              <label htmlFor="xiopus-search-scope">检索范围</label>
              <select
                id="xiopus-search-scope"
                value={searchScopes[0] ?? 'manuscript'}
                onChange={(event) => setSearchScopes([event.target.value as SearchScope])}
              >
                <option value="manuscript">正文</option>
                <option value="character_card">角色卡</option>
                <option value="outline">大纲</option>
                <option value="annotation">批注</option>
                <option value="discarded_draft">废弃草稿</option>
              </select>
              <button className="app-shell__button" type="button" onClick={handleRunSearch}>
                检索真源
              </button>
              <button className="app-shell__button" type="button" onClick={handleReplaceHits}>
                替换选中命中
              </button>
            </div>
            <ul className="history-ui__list">
              {searchState.hits.map((hit) => (
                <li key={hit.hitId} className="history-ui__item">
                  <label>
                    <input
                      type="checkbox"
                      checked={searchState.selectedHitIds.includes(hit.hitId)}
                      onChange={(event) => setSearchState((previous) => ({
                        ...previous,
                        selectedHitIds: event.target.checked
                          ? [...previous.selectedHitIds, hit.hitId]
                          : previous.selectedHitIds.filter((candidate) => candidate !== hit.hitId),
                      }))}
                    />
                    <strong>{hit.matchedText}</strong> · {sceneTitlesById[hit.sceneId] ?? hit.sceneId}
                    {' · '}UTF-16 {hit.startUtf16Offset}-{hit.endUtf16Offset}
                    {' · '}{hit.snippet}
                  </label>
                </li>
              ))}
            </ul>
          </section>
          <section className="xi-feature-panel" aria-label="外部正文导入">
            <header className="xi-feature-panel__header">
              <h2 className="xi-feature-panel__title">外部正文导入</h2>
              <p className="xi-feature-panel__scope">先预览结构再应用；源文件须位于已注册项目目录内</p>
            </header>
            <div className="xi-feature-toolbar">
              <label htmlFor="xiopus-import-path">项目内相对路径</label>
              <input
                id="xiopus-import-path"
                type="text"
                placeholder="例如：scenes/import-source.md"
                value={importState.sourcePath}
                onChange={(event) => setImportState((previous) => ({ ...previous, sourcePath: event.target.value }))}
              />
              <label htmlFor="xiopus-import-format">格式</label>
              <select
                id="xiopus-import-format"
                value={importState.format}
                onChange={(event) => setImportState((previous) => ({
                  ...previous,
                  format: event.target.value as ExternalImportState['format'],
                }))}
              >
                <option value="markdown">Markdown</option>
                <option value="txt">TXT</option>
                <option value="fountain">Fountain</option>
                <option value="fdx">FDX</option>
              </select>
              <label htmlFor="xiopus-import-encoding">编码</label>
              <select
                id="xiopus-import-encoding"
                value={importState.encoding}
                onChange={(event) => setImportState((previous) => ({
                  ...previous,
                  encoding: event.target.value as ExternalImportState['encoding'],
                }))}
              >
                <option value="auto">自动检测</option>
                <option value="utf-8">UTF-8</option>
                <option value="gb18030">GB18030</option>
                <option value="utf-16le">UTF-16LE</option>
                <option value="utf-16be">UTF-16BE</option>
              </select>
              <button className="app-shell__button" type="button" onClick={handlePreviewImport}>
                仅预览
              </button>
              <button className="app-shell__button" type="button" disabled={importState.preview === null} onClick={handleApplyImport}>
                应用导入
              </button>
            </div>
            {importState.preview !== null && (
              <ul className="history-ui__list">
                {importState.preview.nodes.map((node, index) => (
                  <li key={`${importState.preview?.importPreviewId ?? 'preview'}-${index}`} className="history-ui__item">
                    {node.levelKind} · {node.displayTitle} · {node.characterCount} 字
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ),
      history: (
        <div className="xiopus-tool-stack">
          <SnapshotHistoryPanel
            snapshots={snapshots}
            currentSceneId={activeSceneId}
            currentSceneText={activeSceneText}
            onNamedCheckpoint={handleNamedCheckpoint}
            onCompareSnapshot={(snapshotId) => setSnapshotStatusText(`已选择对比快照 ${snapshotId}`)}
            onBeforeRestoreBackup={(snapshotId) => setSnapshotStatusText(`回退前为快照 ${snapshotId} 留档`)}
            onRestoreSnapshot={handleRestoreSnapshot}
            onApplyRetentionPolicy={handleApplyRetentionPolicy}
            onToggleSnapshotLock={handleToggleSnapshotLock}
          />
          <section className="xi-feature-panel" aria-label="回收站">
            <header className="xi-feature-panel__header">
              <h2 className="xi-feature-panel__title">回收站</h2>
              <p className="xi-feature-panel__scope">软删除与原位置还原 · 引用影响由主进程记录</p>
            </header>
            <div className="xi-feature-toolbar">
              <button className="app-shell__button" type="button" onClick={refreshTrashEntries}>
                刷新回收站
              </button>
              <button className="app-shell__button" type="button" onClick={handlePurgeExpiredTrash}>
                清理过期条目
              </button>
            </div>
            <ul className="history-ui__list">
              {trashEntries.map((entry) => (
                <li key={entry.trash_id} className="history-ui__item">
                  <strong>{entry.original_relative_path}</strong>
                  <p className="history-ui__meta">
                    删除于 {entry.deleted_at} · 引用设定卡 {entry.reference_impact.referencing_card_paths.length} / 正文 {entry.reference_impact.referencing_scene_paths.length} / 场景卡 {entry.reference_impact.referencing_scene_card_paths.length}
                  </p>
                  <button className="app-shell__button" type="button" onClick={() => handleRestoreFromTrash(entry.trash_id)}>
                    还原到原位置
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ),
      writing: (
        <div className="xiopus-tool-stack">
          <div className="xi-feature-toolbar" role="group" aria-label="写作辅助开关">
            <button className="app-shell__button" type="button" onClick={() => setIsWizardVisible(true)}>创建作品</button>
          <label>
            <input type="checkbox" checked={pomodoroEnabled} onChange={(event) => setPomodoroEnabled(event.target.checked)} />
            番茄钟
          </label>
          <label>
            <input type="checkbox" checked={typewriterScrollEnabled} onChange={(event) => setTypewriterScrollEnabled(event.target.checked)} />
            打字机滚动
          </label>
          <label>
            <input type="checkbox" checked={paragraphFadeEnabled} onChange={(event) => setParagraphFadeEnabled(event.target.checked)} />
            段落淡化
          </label>
          <label htmlFor="xiopus-comparison-source">前后场景对照</label>
          <select
            id="xiopus-comparison-source"
            value={comparisonSourceSceneId ?? ''}
            onChange={(event) => setComparisonSourceSceneId(event.target.value === '' ? null : event.target.value)}
          >
            <option value="">上一场景</option>
            {nodes.filter((node) => node.levelKind === 'scene').map((node) => (
              <option key={node.nodeId} value={node.nodeId}>{node.displayTitle}</option>
            ))}
          </select>
          <label htmlFor="xiopus-generation-mode">生成模式</label>
          <select
            id="xiopus-generation-mode"
            value={generationMode}
            onChange={(event) => setGenerationMode(event.target.value as GenerationMode)}
          >
            <option value="continue">续写</option>
            <option value="polish">润色</option>
            <option value="rewrite_viewpoint">改视角</option>
            <option value="rewrite_tense">改时态</option>
            <option value="rewrite_emotion">按情绪重写</option>
          </select>
          <label htmlFor="xiopus-hover-mention">正文指称卡片</label>
          <select
            id="xiopus-hover-mention"
            value={selectedHoverMention ?? ''}
            onChange={(event) => setSelectedHoverMention(event.target.value === '' ? null : event.target.value)}
          >
            <option value="">未选择</option>
            {mentionEntries.map((entry) => (
              <option key={entry.displayName} value={entry.displayName}>{entry.displayName}</option>
            ))}
          </select>
          </div>
          {hoverMention !== null && (
            <MentionHoverCard
              mention={hoverMention}
              narrativeOrder={selectedNode?.narrativeOrder ?? 0}
              stateEvents={cardBundle.stateEvents}
              isSuspectedPerson={hoverMention.targetEntityId === undefined}
              onCreateCharacterCard={handleCreateCharacterCardFromMention}
            />
          )}
          {operationHistory.length > 0 && (
            <section className="xi-feature-panel" aria-label="AI 调用历史">
              <h3 className="xi-feature-section__title">AI 调用历史（最近 {Math.min(operationHistory.length, 5)} 条）</h3>
              {operationHistory.slice(-5).reverse().map((entry) => (
                <div className="xi-feature-toolbar" key={entry.entryId}>
                  <span>{entry.slotId} · {entry.providerId} · {entry.status}</span>
                  {(entry.status === 'failed' || entry.status === 'cancelled') && (
                    <button className="app-shell__button" type="button" onClick={() => handleRetryOperation(entry)}>
                      重试
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      ),
      stats: (
        <section className="xi-feature-panel" aria-label="主进程字数统计">
          <div className="xi-feature-toolbar">
            <button className="app-shell__button" type="button" onClick={handleFetchWordCount}>
              从主进程统计字数
            </button>
          </div>
        </section>
      ),
      export: (
        <div className="xiopus-tool-stack">
          <ExportPanel
            projectTitle={project?.title ?? '未打开作品'}
            selectedFormat={exportFormat}
            layoutOptions={exportLayoutOptions}
            onFormatChange={(format) => {
              setExportFormat(format);
              if (project !== null) {
                setExportTargetPath(suggestedExportTargetPath(project.projectDirectory, format));
              }
            }}
            onLayoutOptionsChange={setExportLayoutOptions}
            onExportRequested={handleExportRequested}
            onProjectArchiveRequested={handleProjectArchiveRequested}
          />
          <section className="xi-feature-panel" aria-label="导出与备份落盘路径">
            <div className="xi-feature-toolbar">
              <label htmlFor="xiopus-export-target">导出目标路径</label>
              <input
                id="xiopus-export-target"
                type="text"
                value={exportTargetPath}
                onChange={(event) => setExportTargetPath(event.target.value)}
              />
            </div>
            <div className="xi-feature-toolbar">
              <label htmlFor="xiopus-backup-target">全项目备份路径</label>
              <input
                id="xiopus-backup-target"
                type="text"
                value={backupTargetPath}
                onChange={(event) => setBackupTargetPath(event.target.value)}
              />
              <button className="app-shell__button" type="button" onClick={handleProjectArchiveRequested}>
                立即备份项目目录
              </button>
            </div>
          </section>
        </div>
      ),
      settings: (
        <div className="xiopus-tool-stack">
          {isWizardVisible && (
            <ProjectWizardPanel onConfirmWizard={handleConfirmWizard} onCancel={() => setIsWizardVisible(false)} />
          )}
          <SettingsPanel
            themeName={workspaceStore.themeName}
            editorPaper={editorPaper}
            keymapBindings={DEFAULT_KEYMAP_BINDINGS}
            credentialProviders={PROVIDER_IDS.map((providerId) =>
              credentialStatusByProvider[providerId] ?? {
                providerId,
                displayName: providerId,
                status: 'missing',
              },
            )}
            onThemeChange={workspaceStore.setThemeName}
            onEditorPaperChange={setEditorPaper}
            onKeymapBindingChange={() => setSlotStatusText('快捷键绑定已在当前会话更新')}
            onCredentialManageRequested={handleCredentialManageRequested}
            onIntegrityCheckRequested={handleIntegrityCheckRequested}
          />
          <section className="xi-feature-panel" aria-label="系统凭据库密钥配置">
            <h3 className="xi-feature-section__title">设置或删除 Provider 密钥</h3>
            {PROVIDER_IDS.map((providerId) => (
              <div className="xi-feature-toolbar" key={providerId}>
                <strong>{providerId}</strong>
                {secretInputVisibleByProvider[providerId] === true && (
                  <>
                    <input
                      type="password"
                      aria-label={`${providerId} 密钥`}
                      placeholder="密钥仅在此输入框短暂存在"
                      value={credentialDraftByProvider[providerId] ?? ''}
                      onChange={(event) => setCredentialDraftByProvider((previous) => ({
                        ...previous,
                        [providerId]: event.target.value,
                      }))}
                    />
                    <button
                      className="xi-feature-button"
                      type="button"
                      onClick={() => handleSetProviderSecret(providerId, credentialDraftByProvider[providerId] ?? '')}
                    >
                      保存密钥
                    </button>
                    <button className="xi-feature-button" type="button" onClick={() => handleDeleteProviderSecret(providerId)}>
                      删除密钥
                    </button>
                  </>
                )}
              </div>
            ))}
          </section>
        </div>
      ),
    },
  };

  const editorOverride = (
    <div className="xiopus-editor-with-meta">
      <div className="xiopus-editor-meta" role="status">
        {`格式预设：${activeFormatPreset.displayName}`}
        {viewpointCharacter !== null ? ` · 视点人物：${viewpointCharacter}` : ''}
        {activeSceneCard !== null ? ` · 场景张力：${activeSceneCard.tension}` : ''}
        {project !== null ? ` · 场景文件：${activeSceneRelativePath}` : ' · 等待作品目录'}
      </div>
      <div className="xiopus-editor-meta" role="group" aria-label="正文编辑操作">
        <button className="app-shell__button" type="button" disabled={undoHistory.length === 0} onClick={handleUndo}>
          撤销
        </button>
        <button className="app-shell__button" type="button" disabled={redoHistory.length === 0} onClick={handleRedo}>
          重做
        </button>
        <button className="app-shell__button" type="button" onClick={handleSaveRequested}>
          立即保存
        </button>
        <button className="app-shell__button" type="button" disabled={lastAcceptedSuggestion === null} onClick={handleUndoAcceptedSuggestion}>
          撤销上次采纳
        </button>
      </div>
      {draftSuggestion !== null && (
        <div className="xiopus-editor-meta" role="status">待审阅建议块草稿：{draftSuggestion.id}（人工裁决后才写入正文）</div>
      )}
      {streamState !== null && (
        <div className="xiopus-editor-meta" role="status">
          {`AI 流式草稿（${streamState.draftText.length} 字）：${streamState.draftText.slice(-120)}`}
          <button className="app-shell__button" type="button" onClick={handleFinalizeStreamDraft}>
            生成待审阅建议块
          </button>
        </div>
      )}
      <div className="xiopus-editor-mount" style={{ flex: 1, minHeight: 0 }}>
        <EditorPanel
          sceneId={activeSceneId ?? undefined}
          sceneTitle={shellProps.currentSceneTitle ?? '未选择场景'}
          viewpointCharacter={viewpointCharacter ?? undefined}
          sceneText={activeSceneText}
          writingMode={activeWritingMode}
          formatPreset={activeFormatPreset}
          availablePresets={FORMAT_PRESETS}
          saveStatus={workspaceStore.saveStatus}
          focusMode={isFocusMode}
          mentionEntries={mentionEntries}
          searchRangeDecorations={activeSearchDecorations}
          appearance={editorAppearance}
          comparisonText={isComparisonVisible
            ? contextSnapshot.includedSegments.map((segment) => segment.text).join('\n\n')
            : undefined}
          comparisonLabel="上下文对照文本"
          onWritingModeChange={shellProps.onWritingModeChange ?? (() => {})}
          onFormatPresetChange={shellProps.onFormatPresetChange ?? (() => {})}
          onFocusModeChange={shellProps.onFocusModeChange ?? (() => {})}
          onComparisonToggle={shellProps.onComparisonToggle ?? (() => {})}
          onSceneTextChange={handleSceneTextChange}
          onSaveRequested={handleSaveRequested}
        />
      </div>
    </div>
  );

  return (
    <div
      className="xiopus-app-root"
      data-theme={workspaceStore.themeName}
      style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      <div
        className="xiopus-status-strip"
        role={hasStatusError ? 'alert' : 'status'}
        data-testid="backend-probe"
        style={{
          flexShrink: 0,
          padding: '3px 12px',
          borderBottom: '1px solid var(--xi-border)',
          background: hasStatusError ? 'var(--xi-accent-soft)' : 'var(--xi-surface-muted)',
          color: hasStatusError ? 'var(--xi-danger)' : 'var(--xi-text-muted)',
          fontSize: '12px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {statusMessages.join(' · ')}
        {cardsDirty && project !== null && (
          <button
            type="button"
            style={{ marginLeft: 8, cursor: 'pointer' }}
            onClick={() => { if (project !== null) void persistCardBundle(cardBundleRef.current, project.projectId); }}
          >
            保存设定
          </button>
        )}
      </div>
      <AppShell {...shellProps} editor={editorOverride} />
    </div>
  );
}

export default App;
