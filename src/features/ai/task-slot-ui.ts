import {
  AUTONOMY_LEVEL_LABELS,
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
} from '../../core/automation/autonomy-policy';
import { isAutonomyAllowedForSlot, type TaskSlotConfig } from '../../core/ai/task-slots';
import { panelsAfterAutonomyShutdown, type PanelVisibility } from '../app-state/store-types';

export const AUTONOMY_LEVEL_DESCRIPTIONS: Readonly<Record<AutonomyLevel, string>> = {
  L0: '纯手写：不主动触发，仅点按时执行，全部由人工裁决。',
  L1: '建议模式：按指令产出建议块，逐条人工采纳。',
  L2: '协同模式：主动轻量体检、主动报卡片增量事实，正文逐条采纳。',
  L3: '自动流水线：写完一章自动串联审稿、摘要、伏笔与卡片反哺，结果进待确认队列。',
  L4: '深度代笔：按大纲生成初稿并连写多章，由人定方向、审改与定稿。',
};

export interface AutonomyShutdownState {
  readonly level: AutonomyLevel;
  readonly panels: PanelVisibility;
}

export function shutdownAiState(panels: PanelVisibility): AutonomyShutdownState {
  return {
    level: 'L0',
    panels: panelsAfterAutonomyShutdown(panels),
  };
}

export function isSidebarVisibleUnderLevel(level: AutonomyLevel, panels: PanelVisibility): boolean {
  return level !== 'L0' && panels.aiAssistant;
}

export function allowedAutonomyLevels(
  slots: readonly TaskSlotConfig[],
  availableModels: readonly string[],
): readonly AutonomyLevel[] {
  if (availableModels.length === 0) {
    return ['L0'];
  }
  const highestAllowed = slots.reduce<AutonomyLevel>(
    (highest, slot) =>
      AUTONOMY_LEVEL_ORDER[slot.maxAutonomyLevel] > AUTONOMY_LEVEL_ORDER[highest]
        ? slot.maxAutonomyLevel
        : highest,
    'L0',
  );
  return (Object.keys(AUTONOMY_LEVEL_LABELS) as AutonomyLevel[]).filter(
    (level) => AUTONOMY_LEVEL_ORDER[level] <= AUTONOMY_LEVEL_ORDER[highestAllowed],
  );
}

export function isSlotAvailableAtLevel(slot: TaskSlotConfig, level: AutonomyLevel): boolean {
  return isAutonomyAllowedForSlot(slot, level);
}
