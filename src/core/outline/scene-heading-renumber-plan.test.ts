import { describe, expect, it } from 'vitest';
import { assertValidFormatPreset } from '../manuscript';
import filmScreenplayPresetJson from '../../../presets/formats/film-screenplay.json';
import {
  buildSceneHeadingRenumberPlan,
  extractSceneHeadingLocation,
} from './scene-heading-renumber-plan';

const PRESET = assertValidFormatPreset(filmScreenplayPresetJson);
const SCENE_ONE = '01900000-0000-7000-8000-000000000081';
const SCENE_TWO = '01900000-0000-7000-8000-000000000082';
const SCENE_THREE = '01900000-0000-7000-8000-000000000083';

describe('buildSceneHeadingRenumberPlan', () => {
  it('按格式预设重排场次编号并识别中文地点疑似重复', () => {
    const plan = buildSceneHeadingRenumberPlan({
      preset: PRESET,
      scenes: [
        { sceneId: SCENE_ONE, text: '场次 3 内景 · 茶馆 · 日' },
        { sceneId: SCENE_TWO, text: '场次 7 内景 · 茶寮 · 夜' },
        { sceneId: SCENE_THREE, text: '场次 9 外景 · 长街 · 雨夜' },
      ],
    });
    expect(plan.lines).toEqual([
      '1.1 内景 · 茶馆 · 日',
      '1.2 内景 · 茶寮 · 夜',
      '1.3 外景 · 长街 · 雨夜',
    ]);
    expect(plan.changes).toHaveLength(3);
    expect(plan.duplicateNotices.some((notice) => notice.sceneId === SCENE_TWO)).toBe(true);
    expect(plan.needsConfirmation).toBe(true);
  });

  it('按人工确认的地点别名消歧并保留 2 字人名与中文路径', () => {
    const plan = buildSceneHeadingRenumberPlan({
      preset: PRESET,
      scenes: [
        { sceneId: SCENE_ONE, text: '1.1 内景 · 长安/茶馆 · 日' },
        { sceneId: SCENE_TWO, text: '1.2 内景 · 长安/茶馆 · 夜' },
      ],
      locationAliasBySceneId: {
        [SCENE_ONE]: '长安/西市茶馆',
        [SCENE_TWO]: '长安/东市茶馆',
      },
    });
    expect(plan.lines[0]).toContain('长安/西市茶馆');
    expect(plan.lines[1]).toContain('长安/东市茶馆');
    expect(plan.changes.every((change) => change.reason === 'location-disambiguation')).toBe(true);
    expect(extractSceneHeadingLocation(plan.lines[0], PRESET)).toBe('西市茶馆');
  });

  it('无需改动时返回空变更计划', () => {
    const plan = buildSceneHeadingRenumberPlan({
      preset: PRESET,
      scenes: [
        { sceneId: SCENE_ONE, text: '1.1 内景 · 茶馆 · 日' },
        { sceneId: SCENE_TWO, text: '1.2 外景 · 长街 · 夜' },
      ],
    });
    expect(plan.changes).toEqual([]);
    expect(plan.duplicateNotices).toEqual([]);
    expect(plan.needsConfirmation).toBe(false);
    expect(plan.lines).toEqual(['1.1 内景 · 茶馆 · 日', '1.2 外景 · 长街 · 夜']);
  });
});
