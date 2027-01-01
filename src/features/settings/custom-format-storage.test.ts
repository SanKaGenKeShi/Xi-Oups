import { describe, expect, it } from 'vitest';
import { validateCustomFormat, type CustomFormat } from '../../core/manuscript/custom-format-schema';
import { assertValidFormatPreset } from '../../core/manuscript/format-preset';
import { createMemoryStorageAdapter, type WorkspaceStorageAdapter } from '../app-state/workspace-persistence';
import {
  CUSTOM_FORMAT_STORAGE_KEY,
  loadCustomFormat,
  saveCustomFormat,
} from './custom-format-storage';

function createValidCustomFormat(displayName = '自定义测试格式'): CustomFormat {
  const preset = assertValidFormatPreset({
    presetId: 'custom-format-test',
    displayName,
    mode: 'screenplay',
    lineElements: [
      {
        elementId: 'sceneHeading',
        displayName: '场景标题',
        indentLeft: 0,
        indentRight: 0,
        uppercaseRule: 'none',
        fontStyle: {
          fontFamily: 'Courier New',
          fontSizePt: 12,
          bold: true,
          italic: false,
          underline: false,
          lineSpacing: 1,
          spaceBeforePt: 0,
          spaceAfterPt: 0,
        },
        recognitionRule: {
          regex: '^(?:内景|外景)',
          matchesScenePathHint: true,
          requiresPreviousBlankLine: false,
          requiresFollowingNonBlankLine: false,
          rejectsAllUppercaseLatin: false,
          excludesTrailingColon: false,
          excludesCjkPunctuation: false,
        },
        cssClass: 'xiopuspreset-custom-test-heading',
      },
      {
        elementId: 'action',
        displayName: '动作',
        indentLeft: 0,
        indentRight: 0,
        uppercaseRule: 'none',
        fontStyle: {
          fontFamily: 'Courier New',
          fontSizePt: 12,
          bold: false,
          italic: false,
          underline: false,
          lineSpacing: 1,
          spaceBeforePt: 0,
          spaceAfterPt: 0,
        },
        recognitionRule: {
          matchesScenePathHint: false,
          requiresPreviousBlankLine: false,
          requiresFollowingNonBlankLine: false,
          rejectsAllUppercaseLatin: false,
          excludesTrailingColon: false,
          excludesCjkPunctuation: false,
        },
        cssClass: 'xiopuspreset-custom-test-action',
      },
    ],
    transitions: {
      Enter: [
        { fromElementId: 'sceneHeading', toElementId: 'action' },
        { fromElementId: 'action', toElementId: 'action' },
      ],
      Tab: [
        { fromElementId: 'sceneHeading', toElementId: 'action' },
        { fromElementId: 'action', toElementId: 'action' },
      ],
      'Shift+Enter': [
        { fromElementId: 'sceneHeading', toElementId: 'sceneHeading' },
        { fromElementId: 'action', toElementId: 'action' },
      ],
    },
    numbering: { autoNumber: true, formatTemplate: '第{sequence}场', targetElementId: 'sceneHeading', startAt: 1 },
    duration: {
      sceneHeading: { unit: 'secondsPerLine', seconds: 0 },
      action: { unit: 'secondsPerLine', seconds: 3 },
    },
    levelLabels: { act: '幕', sequence: '场次', scene: '场景' },
    exportMapping: {
      fountainElementName: { sceneHeading: 'Scene Heading', action: 'Action' },
      fdxParagraphType: { sceneHeading: 'Scene Heading', action: 'Action' },
      csvColumns: [{ columnName: '动作', sourceElementId: 'action' }],
      cssClassPrefix: 'xiopuspreset-custom-test-',
    },
  });
  return {
    ...preset,
    basedOnPresetId: 'custom-template',
    version: 1,
    customElementIds: [],
  };
}

describe('F6.8 自定义格式持久化', () => {
  it('保存后按固定键回读，且与原始格式一致', () => {
    const storage: WorkspaceStorageAdapter = createMemoryStorageAdapter();
    const format = createValidCustomFormat('茶馆剧本格式');

    const saved = saveCustomFormat(storage, format);
    expect(saved.format?.displayName).toBe('茶馆剧本格式');
    expect(storage.getItem(CUSTOM_FORMAT_STORAGE_KEY)).not.toBeNull();

    const loaded = loadCustomFormat(storage);
    expect(loaded.issues).toEqual([]);
    expect(loaded.format).toEqual(format);
  });

  it('校验失败时不写入存储，已有有效数据保持不变', () => {
    const storage: WorkspaceStorageAdapter = createMemoryStorageAdapter();
    const original = createValidCustomFormat('原始格式');
    saveCustomFormat(storage, original);
    const before = storage.getItem(CUSTOM_FORMAT_STORAGE_KEY);

    const invalid = { ...original, numbering: { ...original.numbering, formatTemplate: '无占位符' } };
    expect(validateCustomFormat(invalid).success).toBe(false);
    const saved = saveCustomFormat(storage, invalid);
    expect(saved.format).toBeNull();
    expect(saved.issues.length).toBeGreaterThan(0);
    expect(storage.getItem(CUSTOM_FORMAT_STORAGE_KEY)).toBe(before);
    expect(loadCustomFormat(storage).format?.displayName).toBe('原始格式');
  });

  it('损坏或非法的本地数据不影响读取，返回空格式与问题列表', () => {
    const storage: WorkspaceStorageAdapter = createMemoryStorageAdapter();
    expect(loadCustomFormat(storage)).toEqual({ format: null, issues: [] });

    storage.setItem(CUSTOM_FORMAT_STORAGE_KEY, '{bad json');
    expect(loadCustomFormat(storage).format).toBeNull();
    expect(loadCustomFormat(storage).issues[0]).toContain('JSON 语法错误');

    storage.setItem(CUSTOM_FORMAT_STORAGE_KEY, JSON.stringify({ presetId: 'broken' }));
    expect(loadCustomFormat(storage).format).toBeNull();
    expect(loadCustomFormat(storage).issues.length).toBeGreaterThan(0);
  });
});
