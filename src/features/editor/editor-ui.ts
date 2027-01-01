import type { SaveStatus } from '../app-state/store-types';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import type { SceneHeadingIssue } from '../../core/manuscript/screenplay-numbering';
import type { ViewpointViolation } from '../editor-infra/viewpoint-diagnostics';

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

const MISSING_PART_LABELS: Readonly<Record<SceneHeadingIssue['missingParts'][number], string>> = {
  interiorExterior: '内外景',
  location: '地点',
  time: '时间',
};

export function formatHeadingIssueMessages(issues: readonly SceneHeadingIssue[]): readonly string[] {
  return issues.map((issue) => {
    const missingParts = issue.missingParts.map((part) => MISSING_PART_LABELS[part]).join('、');
    return missingParts.length > 0
      ? `场景标题缺少 ${missingParts}：${issue.headingLine}`
      : issue.message;
  });
}

export function formatDurationSummary(pages: number, minutes: number, presetName: string): string {
  return `估算 ${pages.toFixed(2)} 页 / ${minutes.toFixed(2)} 分钟 · ${presetName}`;
}

export function formatViewpointViolationNotice(violation: ViewpointViolation): string {
  return `第 ${violation.lineNumber} 行：${violation.message}`;
}

export function formatScriptDurationSummary(
  sceneMinutes: number,
  scriptMinutes: number,
  presetName: string,
): string {
  return `当前场景 ${sceneMinutes.toFixed(2)} 分钟 / 剧本总时长 ${scriptMinutes.toFixed(2)} 分钟 · ${presetName}`;
}

export interface SearchNarrativeRange {
  readonly fromNarrativeOrder?: number;
  readonly toNarrativeOrder?: number;
}

/** 叙事顺序范围只在上下界为有效非负整数时提交；倒错上下界由后端 refine 校验拦截。 */
export function resolveSearchNarrativeRange(
  fromText: string,
  toText: string,
): SearchNarrativeRange | undefined {
  const fromValue = fromText.trim().length > 0 ? Number(fromText) : undefined;
  const toValue = toText.trim().length > 0 ? Number(toText) : undefined;
  const fromNarrativeOrder =
    fromValue !== undefined && Number.isInteger(fromValue) && fromValue >= 0 ? fromValue : undefined;
  const toNarrativeOrder =
    toValue !== undefined && Number.isInteger(toValue) && toValue >= 0 ? toValue : undefined;
  if (fromNarrativeOrder === undefined && toNarrativeOrder === undefined) {
    return undefined;
  }
  return { fromNarrativeOrder, toNarrativeOrder };
}

export function formatReplaceUndoStatus(snapshotId: string, replacedCount: number): string {
  return `已替换 ${replacedCount} 处，撤销快照 ${snapshotId}`;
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
