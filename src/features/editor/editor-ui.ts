import type { SaveStatus } from '../app-state/store-types';
import type { FormatPreset } from '../../core/manuscript/format-preset';

export type EditorWritingMode = 'prose' | 'screenplay';

export const SAVE_STATUS_LABELS: Readonly<Record<SaveStatus, string>> = {
  saved: '已保存',
  saving: '保存中',
  unsaved: '未保存',
  error: '保存失败',
};

export const WRITING_MODE_LABELS: Readonly<Record<EditorWritingMode, string>> = {
  prose: '散文模式',
  screenplay: '剧本模式',
};

export function applyFormatPresetToText(sceneText: string, nextPreset: FormatPreset): string {
  if (nextPreset.presetId.length === 0) {
    throw new Error('格式预设缺少 presetId，未切换真源文本');
  }
  return sceneText;
}

export function saveStatusLabel(status: SaveStatus): string {
  return SAVE_STATUS_LABELS[status];
}

export interface KeymapBindingView {
  readonly commandId: string;
  readonly label: string;
  readonly hotkey: string;
  readonly enabled: boolean;
}

export interface KeymapConflictView {
  readonly firstCommandId: string;
  readonly secondCommandId: string;
  readonly firstLabel: string;
  readonly secondLabel: string;
  readonly reason: string;
  readonly kind: 'same-combination' | 'same-command';
}

export function describeKeymapConflicts(
  bindings: readonly KeymapBindingView[],
  conflicts: readonly { first: { commandId: string }; second: { commandId: string }; kind: 'same-combination' | 'same-command' }[],
): readonly KeymapConflictView[] {
  const labelsByCommandId = new Map(bindings.map((binding) => [binding.commandId, binding.label]));
  return conflicts.map((conflict) => {
    const firstLabel = labelsByCommandId.get(conflict.first.commandId) ?? conflict.first.commandId;
    const secondLabel = labelsByCommandId.get(conflict.second.commandId) ?? conflict.second.commandId;
    return {
      firstCommandId: conflict.first.commandId,
      secondCommandId: conflict.second.commandId,
      firstLabel,
      secondLabel,
      reason: conflict.kind === 'same-combination'
        ? `命令「${firstLabel}」与「${secondLabel}」共用快捷键，请调整其中一项`
        : `命令「${firstLabel}」绑定了多个快捷键，请保留其中一项`,
      kind: conflict.kind,
    };
  });
}
