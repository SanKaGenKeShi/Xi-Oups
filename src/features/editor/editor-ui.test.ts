import { describe, expect, it } from 'vitest';
import { assertValidFormatPreset, type FormatPreset } from '../../core/manuscript/format-preset';
import { detectHotkeyConflicts, type HotkeyConflict } from '../interaction';
import {
  SAVE_STATUS_LABELS,
  applyFormatPresetToText,
  describeKeymapConflicts,
  formatDurationSummary,
  formatHeadingIssueMessages,
  formatScriptDurationSummary,
  formatViewpointViolationNotice,
  formatReplaceUndoStatus,
  resolveSearchNarrativeRange,
  saveStatusLabel,
  type KeymapBindingView,
} from './editor-ui';

const filmPreset = assertValidFormatPreset({
  presetId: 'screenplay-film',
  displayName: '电影长片',
  mode: 'screenplay',
  lineElements: [
    {
      elementId: 'scene-heading',
      displayName: '场景标题',
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: 'always',
      fontStyle: {
        fontFamily: 'Courier New',
        fontSizePt: 12,
        bold: true,
        italic: false,
        underline: false,
        lineSpacing: 1,
        spaceBeforePt: 12,
        spaceAfterPt: 6,
      },
      recognitionRule: {
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingBlankLine: false,
        requiresFollowingElementIds: [],
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: 'xi-scene-heading',
    },
  ],
  transitions: { Enter: [], Tab: [], 'Shift+Enter': [] },
  numbering: { autoNumber: true, formatTemplate: '{n}', targetElementId: 'scene-heading', startAt: 1 },
  duration: { 'scene-heading': { unit: 'secondsPerLine', seconds: 2 } },
  levelLabels: { act: '幕', sequence: '场次', scene: '场景' },
  exportMapping: { fountainElementName: {}, fdxParagraphType: {}, csvColumns: [], cssClassPrefix: 'xi-' },
}) as FormatPreset;

const stagePreset: FormatPreset = { ...filmPreset, presetId: 'stage-play', displayName: '舞台剧' };

describe('格式预设切换与真源文本', () => {
  it('切换格式预设不改变真源文本，包括中文与标点', () => {
    const sourceText = '第一场 雨夜\n林晚抬起头：「你终于来了。」\n';
    expect(applyFormatPresetToText(sourceText, stagePreset)).toBe(sourceText);
    expect(applyFormatPresetToText(sourceText, filmPreset)).toBe(sourceText);
  });

  it('空 presetId 不予切换并抛出明确错误', () => {
    expect(() => applyFormatPresetToText('正文', { ...filmPreset, presetId: '' })).toThrow('presetId');
  });
});

describe('保存状态文案映射', () => {
  it('四种保存状态均有明确中文文案', () => {
    expect(SAVE_STATUS_LABELS).toEqual({
      saved: '已保存',
      saving: '保存中',
      unsaved: '未保存',
      error: '保存失败',
    });
    expect(saveStatusLabel('unsaved')).toBe('未保存');
    expect(saveStatusLabel('error')).toBe('保存失败');
  });
});

describe('场景标题提醒与时长摘要展示', () => {
  it('把缺失要素翻译为中文提示且保留场景标题', () => {
    const messages = formatHeadingIssueMessages([
      {
        sceneId: 'scene-1',
        headingLine: '茶馆',
        missingParts: ['interiorExterior', 'time'],
        message: '场景标题缺少 interiorExterior、time：茶馆',
      },
    ]);
    expect(messages).toEqual(['场景标题缺少 内外景、时间：茶馆']);
  });

  it('时长摘要包含页数、分钟数与预设依据', () => {
    expect(formatDurationSummary(1.25, 1.25, '电影长片')).toBe('估算 1.25 页 / 1.25 分钟 · 电影长片');
  });

  it('剧本总时长摘要并列展示当前场景与全剧本分钟数', () => {
    expect(formatScriptDurationSummary(1.5, 12.25, '电影长片')).toBe(
      '当前场景 1.50 分钟 / 剧本总时长 12.25 分钟 · 电影长片',
    );
  });

  it('视角越界提示带行号与诊断文案', () => {
    expect(formatViewpointViolationNotice({
      code: 'forbidden_knowledge',
      severity: 'warning',
      message: '视点人物不可能知情或持有错误认知：「密库」',
      lineNumber: 3,
      from: 4,
      to: 6,
      matchedText: '密库',
    })).toBe('第 3 行：视点人物不可能知情或持有错误认知：「密库」');
  });
});

describe('快捷键冲突展示', () => {
  const bindings: readonly KeymapBindingView[] = [
    { commandId: 'save-scene', label: '保存场景', hotkey: 'Mod-s', enabled: true },
    { commandId: 'snapshot', label: '打点快照', hotkey: 'Mod-s', enabled: true },
    { commandId: 'focus-mode', label: '专注模式', hotkey: 'Mod+F', enabled: true },
  ];

  it('将 interaction 检测出的冲突转换为可读命令名', () => {
    const conflicts: readonly HotkeyConflict[] = detectHotkeyConflicts(
      bindings.map((binding) => ({ commandId: binding.commandId, hotkey: binding.hotkey })),
    );
    const conflictViews = describeKeymapConflicts(bindings, conflicts);
    expect(conflictViews).toHaveLength(1);
    expect(conflictViews[0]).toMatchObject({
      firstCommandId: 'save-scene',
      secondCommandId: 'snapshot',
      firstLabel: '保存场景',
      secondLabel: '打点快照',
      kind: 'same-combination',
    });
    expect(conflictViews[0].reason).toContain('保存场景');
  });

  it('无冲突时返回空列表', () => {
    const singleBinding: readonly KeymapBindingView[] = [bindings[2]];
    const conflicts = detectHotkeyConflicts(
      singleBinding.map((binding) => ({ commandId: binding.commandId, hotkey: binding.hotkey })),
    );
    expect(describeKeymapConflicts(singleBinding, conflicts)).toEqual([]);
  });
});

describe('检索叙事顺序范围与替换撤销文案', () => {
  it('仅解析有效非负整数上下界，空范围返回 undefined', () => {
    expect(resolveSearchNarrativeRange('', '')).toBeUndefined();
    expect(resolveSearchNarrativeRange('3', '12')).toEqual({
      fromNarrativeOrder: 3,
      toNarrativeOrder: 12,
    });
    expect(resolveSearchNarrativeRange('3', '')).toEqual({ fromNarrativeOrder: 3 });
    expect(resolveSearchNarrativeRange('abc', '-1')).toBeUndefined();
  });

  it('替换撤销文案包含快照 ID 与替换数量', () => {
    expect(formatReplaceUndoStatus('snap-1', 4)).toBe('已替换 4 处，撤销快照 snap-1');
  });
});
