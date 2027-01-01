import type { LayerTextInput } from '../../core/context/context-assembler';
import type { ContextLayer } from '../../core/context/context-assembler';
import type { ContextSegment } from '../../core/context/context-snapshot';

export interface ContextPresetSettings {
  readonly selectedPresetName: string | null;
  readonly excludedSegmentIds: readonly string[];
  readonly excludedSourceLabels: readonly string[];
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
    if (isSegmentExcludable(entry.layer, entry.fixed ?? false) &&
      (excludedIdSet.has(segmentId) || excludedLabelSet.has(segmentId))) {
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
