import { describe, expect, it } from 'vitest';
import { assembleSevenLayerContext, type LayerTextInput } from '../../core/context/context-assembler';
import type { ContextSegment } from '../../core/context/context-snapshot';
import type { StateEventStream } from '../../core/character/state-event-stream';
import {
  DEFAULT_CONTEXT_PRESET_SETTINGS,
  applyContextPresetToLayerTexts,
  filterManualSegmentsByPreset,
  isSegmentExcludable,
  normalizeContextPresetName,
  resolveEffectiveLayerTexts,
  applyFixedLayersToLayerTexts,
  resolvePresetLayerFilters,
} from './context-preset-ui';
import { sortContextSegmentsForPreview, totalSnapshotTokens } from './context-preview-ui';
import {
  createEmptyContextPresetStore,
  ContextPresetSchema,
} from '../../core/context/context-preset-store';
import {
  findSavedContextPreset,
  loadSavedContextPresetStore,
  persistContextPresetStore,
  removeSavedContextPreset,
  resolveSavedPresetSettings,
  settingsFromSavedPreset,
  upsertSavedContextPreset,
} from './context-preset-ui';

const emptyStateEvents: StateEventStream = [];

const layerTexts: LayerTextInput[] = [
  { layer: 'project-setting', text: '世界观硬规则', fixed: true },
  { layer: 'blueprint', text: '卷幕蓝图', fixed: false },
  { layer: 'surrounding-context', text: '沈砚推门而入', fixed: false },
  { layer: 'task-instruction', text: '续写下一幕', fixed: false },
];

describe('上下文预设与排除段落入装配', () => {
  it('固定段不可排除，弹性段可按 segmentId 排除', () => {
    expect(isSegmentExcludable('project-setting', true)).toBe(false);
    expect(isSegmentExcludable('viewpoint-full-card', true)).toBe(false);
    expect(isSegmentExcludable('relation-state', true)).toBe(false);
    expect(isSegmentExcludable('surrounding-context', false)).toBe(true);
    expect(isSegmentExcludable('task-instruction', false)).toBe(true);
  });

  it('预设排除项过滤对应 layerTexts 并保留不可裁固定段', () => {
    const filtered = applyContextPresetToLayerTexts(layerTexts, {
      ...DEFAULT_CONTEXT_PRESET_SETTINGS,
      excludedSegmentIds: ['layer-project-setting', 'layer-surrounding-context'],
    });
    expect(filtered.layerTexts.map((entry) => entry.layer)).toEqual([
      'project-setting',
      'blueprint',
      'task-instruction',
    ]);
    expect(filtered.appliedExclusions).toEqual(['layer-surrounding-context']);
  });

  it('所选预设替换基础 layerTexts，再叠加排除段', () => {
    const presetTexts: LayerTextInput[] = [
      ...layerTexts,
      { layer: 'scene-card', text: '场景卡：夜雨茶肆', fixed: false },
    ];
    const resolved = resolveEffectiveLayerTexts(layerTexts, presetTexts, {
      selectedPresetName: '精简审稿',
      excludedSegmentIds: ['layer-scene-card'],
      excludedSourceLabels: [],
    });
    expect(resolved.layerTexts.some((entry) => entry.layer === 'scene-card')).toBe(false);
    expect(resolved.layerTexts.some((entry) => entry.layer === 'project-setting')).toBe(true);
  });

  it('预览与生成同源：排除段不进入 includedSegments 且 token 估算同步扣减', () => {
    const settings = {
      selectedPresetName: '精简上下文',
      excludedSegmentIds: ['layer-surrounding-context'],
      excludedSourceLabels: [],
    };
    const effective = applyContextPresetToLayerTexts(layerTexts, settings);
    const snapshot = assembleSevenLayerContext({
      snapshotId: 'snapshot-preset',
      modelId: 'test-model',
      tokenBudget: 4096,
      reservedOutputTokens: 512,
      layerTexts: effective.layerTexts,
      viewpointStateEvents: emptyStateEvents,
      narrativeOrder: 0,
    });
    const preview = sortContextSegmentsForPreview(snapshot, undefined, settings);
    const included = preview.filter((entry) => entry.isIncluded);
    const excluded = preview.filter((entry) => !entry.isIncluded);

    expect(included.some((entry) => entry.segment.segmentId === 'layer-surrounding-context')).toBe(false);
    expect(excluded.some((entry) => entry.segment.segmentId === 'layer-surrounding-context')).toBe(true);
    expect(totalSnapshotTokens(preview)).toBe(
      included.reduce((total, entry) => total + entry.estimatedTokens, 0),
    );
  });

  it('手动补充段按 ID 与来源标签过滤，预设名去空白后生效', () => {
    const manualSegments: ContextSegment[] = [
      { segmentId: 'manual-1', sourceLabel: '本场约定', priority: 90, text: '保持克制', indivisible: true },
      { segmentId: 'manual-2', sourceLabel: '旧约定', priority: 90, text: '不采纳', indivisible: true },
    ];
    expect(normalizeContextPresetName('  精简上下文  ')).toBe('精简上下文');
    expect(normalizeContextPresetName('   ')).toBeNull();
    expect(
      filterManualSegmentsByPreset(manualSegments, {
        selectedPresetName: '精简上下文',
        excludedSegmentIds: ['manual-1'],
        excludedSourceLabels: ['旧约定'],
      }).map((segment) => segment.segmentId),
    ).toEqual([]);
  });

  it('已保存预设经持久化读写后驱动固定段与排除段', () => {
    let persisted: unknown = createEmptyContextPresetStore();
    const persistence = {
      load: () => persisted as ReturnType<typeof createEmptyContextPresetStore>,
      save: (store: ReturnType<typeof createEmptyContextPresetStore>) => {
        persisted = store;
      },
    };
    const preset = ContextPresetSchema.parse({
      presetId: '01900000-0000-7000-8000-000000000201',
      name: '沈砚审阅预设',
      fixedSegmentIds: ['viewpoint-full-card'],
      excludedSegmentIds: ['surrounding-context'],
      tokenBudget: 2048,
    });

    const created = upsertSavedContextPreset(loadSavedContextPresetStore(persistence), preset);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(persistContextPresetStore(persistence, created.store).ok).toBe(true);

    const reloaded = loadSavedContextPresetStore(persistence);
    expect(findSavedContextPreset(reloaded, '沈砚审阅预设')?.fixedSegmentIds).toEqual(['viewpoint-full-card']);
    const settings = resolveSavedPresetSettings(reloaded, '沈砚审阅预设', ['scene-card']);
    expect(settings).toEqual({
      ...settingsFromSavedPreset(preset),
      excludedSegmentIds: ['surrounding-context', 'scene-card'],
    });
    const filteredLayerTexts = applyContextPresetToLayerTexts(layerTexts, {
      selectedPresetName: settings.selectedPresetName,
      excludedSegmentIds: settings.excludedSegmentIds,
      excludedSourceLabels: [],
    });
    expect(filteredLayerTexts.appliedExclusions).toEqual(['layer-surrounding-context']);
    expect(filteredLayerTexts.layerTexts.some((entry) => entry.layer === 'project-setting')).toBe(true);
    expect(removeSavedContextPreset(reloaded, preset.presetId).ok).toBe(true);
  });

  it('resolvePresetLayerFilters 直接产出 App.tsx 可用的 settings 与固定/排除层过滤', () => {
    const preset = ContextPresetSchema.parse({
      presetId: '01900000-0000-7000-8000-000000000202',
      name: '沈砚精简预设',
      fixedSegmentIds: ['viewpoint-full-card', 'scene-card'],
      excludedSegmentIds: ['surrounding-context'],
      tokenBudget: 2048,
      reservedOutputTokens: 200,
    });
    const store = upsertSavedContextPreset(createEmptyContextPresetStore(), preset);
    expect(store.ok).toBe(true);
    if (!store.ok) return;

    const filters = resolvePresetLayerFilters(store.store, '沈砚精简预设', ['project-setting', 'blueprint']);
    expect(filters.settings).toEqual({
      selectedPresetName: '沈砚精简预设',
      excludedSegmentIds: ['layer-surrounding-context', 'layer-blueprint'],
      excludedSourceLabels: [],
    });
    expect(filters.fixedLayerIds).toEqual(['layer-viewpoint-full-card', 'layer-scene-card']);
    expect(filters.tokenBudget).toBe(2048);
    expect(filters.reservedOutputTokens).toBe(200);

    const filtered = applyContextPresetToLayerTexts(
      applyFixedLayersToLayerTexts(layerTexts, filters.fixedLayerIds) as LayerTextInput[],
      filters.settings,
    );
    const snapshot = assembleSevenLayerContext({
      snapshotId: 'snapshot-preset-filters',
      modelId: 'test-model',
      tokenBudget: filters.tokenBudget ?? 4096,
      reservedOutputTokens: filters.reservedOutputTokens ?? undefined,
      layerTexts: filtered.layerTexts,
      viewpointStateEvents: emptyStateEvents,
      narrativeOrder: 0,
    });
    expect(new Set(filtered.appliedExclusions)).toEqual(new Set(['layer-surrounding-context', 'layer-blueprint']));
    expect(snapshot.layeredSegments.some((segment) => segment.segmentId === 'layer-surrounding-context')).toBe(false);
    expect(snapshot.layeredSegments.some((segment) => segment.segmentId === 'layer-blueprint')).toBe(false);
    const sceneCard = snapshot.layeredSegments.find((segment) => segment.segmentId === 'layer-scene-card');
    expect(sceneCard).toBeUndefined();
    const fixedBlueprint = applyFixedLayersToLayerTexts(layerTexts, ['layer-blueprint'])
      .find((entry) => entry.layer === 'blueprint');
    expect(fixedBlueprint?.indivisible).toBe(true);
  });

  it('无预设时返回默认空过滤，且受保护固定层不会被手动排除', () => {
    const filters = resolvePresetLayerFilters(createEmptyContextPresetStore(), null, [
      'layer-viewpoint-full-card',
      'layer-project-setting',
      'surrounding-context',
    ]);
    expect(filters.settings).toEqual({
      ...DEFAULT_CONTEXT_PRESET_SETTINGS,
      excludedSegmentIds: ['layer-surrounding-context'],
    });
    expect(filters.excludedLayerIds).toEqual(['layer-surrounding-context']);
    expect(filters.fixedLayerIds).toEqual([]);
    expect(filters.tokenBudget).toBeNull();
  });

  it('集成测试：固定段即使出现在排除列表也不会被排除段覆盖', () => {
    const preset = ContextPresetSchema.parse({
      presetId: '01900000-0000-7000-8000-000000000203',
      name: '固定段保护预设',
      fixedSegmentIds: ['scene-card'],
      excludedSegmentIds: ['surrounding-context'],
      tokenBudget: 4096,
    });
    const stored = upsertSavedContextPreset(createEmptyContextPresetStore(), preset);
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;

    const filters = resolvePresetLayerFilters(
      stored.store,
      '固定段保护预设',
      ['project-setting', 'relation-state', 'layer-blueprint', 'scene-card'],
    );
    expect(filters.fixedLayerIds).toEqual(['layer-scene-card']);
    expect(filters.excludedLayerIds).not.toContain('layer-scene-card');
    expect(filters.excludedLayerIds).not.toContain('layer-project-setting');
    expect(filters.excludedLayerIds).not.toContain('layer-relation-state');

    const extendedLayerTexts: LayerTextInput[] = [
      ...layerTexts,
      { layer: 'scene-card', text: '场景卡：雨夜叩门，目标是拿到卷宗。', fixed: false },
      { layer: 'viewpoint-full-card', text: '沈砚，长安旧吏，正在追查三年前旧案。', fixed: false },
    ];
    const fixedLayerTexts = applyFixedLayersToLayerTexts(extendedLayerTexts, filters.fixedLayerIds);
    const filtered = applyContextPresetToLayerTexts(fixedLayerTexts, filters.settings);
    const snapshot = assembleSevenLayerContext({
      snapshotId: 'snapshot-fixed-protection',
      modelId: 'test-model',
      tokenBudget: 1024,
      reservedOutputTokens: 100,
      layerTexts: filtered.layerTexts,
      viewpointStateEvents: emptyStateEvents,
      narrativeOrder: 0,
    });

    const includedLayerIds = new Set(snapshot.layeredSegments.map((segment) => segment.layer));
    expect(includedLayerIds.has('project-setting')).toBe(true);
    expect(includedLayerIds.has('viewpoint-full-card')).toBe(true);
    expect(includedLayerIds.has('relation-state')).toBe(true);
    expect(includedLayerIds.has('scene-card')).toBe(true);
    expect(includedLayerIds.has('surrounding-context')).toBe(false);
    expect(includedLayerIds.has('blueprint')).toBe(false);
    const sceneCard = snapshot.layeredSegments.find((segment) => segment.layer === 'scene-card');
    expect(sceneCard?.fixed).toBe(true);
    expect(sceneCard?.indivisible).toBe(true);
    expect(fixedLayerTexts.find((entry) => entry.layer === 'scene-card')?.fixed).toBe(true);
    expect(fixedLayerTexts.find((entry) => entry.layer === 'surrounding-context')?.fixed).toBe(false);
  });
});
