import { DEFAULT_CONTEXT_LAYERS, type ContextLayer, type LayerTextInput } from '../../core/context/context-assembler';
import type { ContextSegment } from '../../core/context/context-snapshot';
import {
  loadContextPresetStore,
  saveContextPresetStore,
  selectContextPresetByName,
  upsertContextPreset,
  deleteContextPreset,
  type ContextPreset,
  type ContextPresetPersistence,
  type ContextPresetStore,
  type ContextPresetStoreResult,
} from '../../core/context/context-preset-store';

export interface ContextPresetSettings {
  readonly selectedPresetName: string | null;
  readonly excludedSegmentIds: readonly string[];
  readonly excludedSourceLabels: readonly string[];
}

/** 供 App.tsx 直接替换现有 contextPresetSettings 的轻量解析结果，不写真源。 */
export interface PresetLayerFilters {
  readonly settings: ContextPresetSettings;
  readonly fixedLayerIds: readonly string[];
  readonly excludedLayerIds: readonly string[];
  readonly tokenBudget: number | null;
  readonly reservedOutputTokens: number | null;
}

export interface FilteredLayerTexts {
  readonly layerTexts: readonly LayerTextInput[];
  readonly appliedExclusions: readonly string[];
}

/** 固定段（角色卡、知识边界、关系状态）不可排除，防止上下文裁剪删掉硬约束。 */
const PROTECTED_LAYERS: ReadonlySet<ContextLayer> = new Set([
  'project-setting',
  'viewpoint-full-card',
  'relation-state',
]);

export const DEFAULT_CONTEXT_PRESET_SETTINGS: Readonly<ContextPresetSettings> = {
  selectedPresetName: null,
  excludedSegmentIds: [],
  excludedSourceLabels: [],
};

export function isSegmentExcludable(layer: ContextLayer, fixed: boolean): boolean {
  return !fixed && !PROTECTED_LAYERS.has(layer);
}

export function normalizeContextPresetName(presetName: string): string | null {
  const trimmed = presetName.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 把预设排除项折算成 assembleSevenLayerContext 的 layerTexts 过滤结果，供预览与生成 prompt 共用。 */
export function applyContextPresetToLayerTexts(
  layerTexts: readonly LayerTextInput[],
  settings: ContextPresetSettings,
): FilteredLayerTexts {
  const excludedIdSet = new Set(settings.excludedSegmentIds);
  const excludedLabelSet = new Set(settings.excludedSourceLabels);
  const appliedExclusions: string[] = [];
  const filtered: LayerTextInput[] = [];

  for (const entry of layerTexts) {
    const segmentId = `layer-${entry.layer}`;
    // 已保存预设记录的是裸 segmentId（如 surrounding-context），而 layerTexts 使用 layer- 前缀。
    const presetIdMatches = excludedIdSet.has(segmentId) || excludedIdSet.has(entry.layer);
    if (isSegmentExcludable(entry.layer, entry.fixed ?? false) &&
      (presetIdMatches || excludedLabelSet.has(segmentId))) {
      appliedExclusions.push(segmentId);
      continue;
    }
    filtered.push(entry);
  }

  return { layerTexts: filtered, appliedExclusions };
}

export function resolveEffectiveLayerTexts(
  baseLayerTexts: readonly LayerTextInput[],
  presetLayerTexts: readonly LayerTextInput[] | null,
  settings: ContextPresetSettings,
): FilteredLayerTexts {
  const source = settings.selectedPresetName === null ? baseLayerTexts : presetLayerTexts ?? baseLayerTexts;
  return applyContextPresetToLayerTexts(source, settings);
}

/** 手动补充段按 segmentId 过滤；排除段同时记录固定层 ID 与来源标签，供预设复用。 */
export function filterManualSegmentsByPreset(
  manualSegments: readonly ContextSegment[],
  settings: ContextPresetSettings,
): readonly ContextSegment[] {
  const excludedIdSet = new Set(settings.excludedSegmentIds);
  const excludedLabelSet = new Set(settings.excludedSourceLabels);
  return manualSegments.filter(
    (segment) => !excludedIdSet.has(segment.segmentId) && !excludedLabelSet.has(segment.sourceLabel),
  );
}

export interface SavedContextPresetSettings {
  readonly selectedPresetName: string | null;
  readonly fixedSegmentIds: readonly string[];
  readonly excludedSegmentIds: readonly string[];
  readonly tokenBudget: number | null;
}

export function settingsFromSavedPreset(
  preset: ContextPreset,
): SavedContextPresetSettings {
  return {
    selectedPresetName: preset.name,
    fixedSegmentIds: preset.fixedSegmentIds,
    excludedSegmentIds: preset.excludedSegmentIds,
    tokenBudget: preset.tokenBudget,
  };
}

/** 已保存预设的排除项叠加上手动排除项，固定段仍受 PROTECTED_LAYERS 保护。 */
export function resolveSavedPresetSettings(
  store: ContextPresetStore,
  presetName: string | null,
  extraExcludedSegmentIds: readonly string[] = [],
): SavedContextPresetSettings {
  const preset = presetName === null ? undefined : selectContextPresetByName(store, presetName);
  return {
    selectedPresetName: preset?.name ?? null,
    fixedSegmentIds: preset?.fixedSegmentIds ?? [],
    excludedSegmentIds: [...new Set([...(preset?.excludedSegmentIds ?? []), ...extraExcludedSegmentIds])],
    tokenBudget: preset?.tokenBudget ?? null,
  };
}

export function loadSavedContextPresetStore(
  persistence: Pick<ContextPresetPersistence, "load">,
): ContextPresetStore {
  return loadContextPresetStore(persistence);
}

export function persistContextPresetStore(
  persistence: Pick<ContextPresetPersistence, "save">,
  store: ContextPresetStore,
): ContextPresetStoreResult {
  return saveContextPresetStore(persistence, store);
}

export function upsertSavedContextPreset(
  store: ContextPresetStore,
  preset: ContextPreset,
): ContextPresetStoreResult {
  return upsertContextPreset(store, preset);
}

export function removeSavedContextPreset(
  store: ContextPresetStore,
  presetId: string,
): ContextPresetStoreResult {
  return deleteContextPreset(store, presetId);
}

export function findSavedContextPreset(
  store: ContextPresetStore,
  presetName: string,
): ContextPreset | undefined {
  return selectContextPresetByName(store, presetName);
}

/** 把已保存预设的裸层 ID 规范为 layer- 前缀，与 assembleSevenLayerContext 的 segmentId 对齐。 */
function toLayerSegmentId(segmentId: string): string {
  return segmentId.startsWith("layer-") ? segmentId : `layer-${segmentId}`;
}

/**
 * 极低成本纯函数：把已保存预设的 fixedSegmentIds/excludedSegmentIds 折算为
 * App.tsx 现有的 ContextPresetSettings 与 assembleSevenLayerContext 的层过滤输入。
 * 固定层（角色卡、知识边界、关系状态）始终受保护，不会因手动排除而失效。
 */
export function resolvePresetLayerFilters(
  store: ContextPresetStore,
  presetName: string | null,
  extraExcludedSegmentIds: readonly string[] = [],
): PresetLayerFilters {
  const preset = presetName === null ? undefined : selectContextPresetByName(store, presetName);
  const protectedLayerIds = new Set(
    DEFAULT_CONTEXT_LAYERS.filter((config) => config.fixed).map((config) => toLayerSegmentId(config.layer)),
  );
  const candidates = [
    ...(preset?.excludedSegmentIds ?? []),
    ...extraExcludedSegmentIds,
  ].map(toLayerSegmentId);
  const fixedLayerIdSet = new Set((preset?.fixedSegmentIds ?? []).map(toLayerSegmentId));
  const excludedLayerIds = [...new Set(candidates)].filter(
    (id) => !protectedLayerIds.has(id) && !fixedLayerIdSet.has(id),
  );
  const fixedLayerIds = [...new Set(
    (preset?.fixedSegmentIds ?? []).map(toLayerSegmentId),
  )];

  return {
    settings: {
      selectedPresetName: preset?.name ?? null,
      excludedSegmentIds: excludedLayerIds,
      excludedSourceLabels: [],
    },
    fixedLayerIds,
    excludedLayerIds,
    tokenBudget: preset?.tokenBudget ?? null,
    reservedOutputTokens: preset?.reservedOutputTokens ?? null,
  };
}

/** 把固定层标记应用到 layerTexts：预设固定段不可裁，受保护固定层保持不变。 */
export function applyFixedLayersToLayerTexts(
  layerTexts: readonly LayerTextInput[],
  fixedLayerIdsInput: readonly string[],
): readonly LayerTextInput[] {
  const protectedLayers = new Set(
    DEFAULT_CONTEXT_LAYERS.filter((config) => config.fixed).map((config) => config.layer),
  );
  const fixedLayerIds = new Set(fixedLayerIdsInput.map(toLayerSegmentId));
  return layerTexts.map((entry) => ({
    ...entry,
    fixed: protectedLayers.has(entry.layer) || fixedLayerIds.has(toLayerSegmentId(entry.layer)),
    indivisible: entry.indivisible ?? true,
  }));
}
