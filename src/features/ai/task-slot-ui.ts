import {
  AUTONOMY_LEVEL_LABELS,
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
} from '../../core/automation/autonomy-policy';
import { isAutonomyAllowedForSlot, type TaskSlotConfig } from '../../core/ai/task-slots';
import { panelsAfterAutonomyShutdown, type PanelVisibility } from '../app-state/store-types';

export const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['L0', 'L1', 'L2', 'L3', 'L4'];

export const AUTONOMY_LEVEL_DESCRIPTIONS: Readonly<Record<AutonomyLevel, string>> = {
  L0: '纯手写：不主动触发，仅点按时执行，全部由人工裁决。',
  L1: '建议模式：按指令产出建议块，逐条人工采纳。',
  L2: '协同模式：主动轻量体检、主动报卡片增量事实，正文逐条采纳。',
  L3: '自动流水线：写完一章自动串联审稿、摘要、伏笔与卡片反哺，结果进待确认队列。',
  L4: '深度代笔：按大纲生成初稿并连写多章，由人定方向、审改与定稿。',
};

export const AUTONOMY_LEVEL_HUMAN_DUTIES: Readonly<Record<AutonomyLevel, string>> = {
  L0: '人工负责全部正文与角色卡写入。',
  L1: '人工逐条采纳建议块。',
  L2: '人工逐条采纳正文，批量审阅卡片增量事实。',
  L3: '人工批量审阅待确认队列中的流水线结果。',
  L4: '人工定方向、审改与定稿。',
};

export const NO_MODEL_AUTONOMY_NOTICE =
  '未配置可用模型时只允许 L0 纯手写；配置模型后可按任务槽位上限提升自主度。';

export interface AutonomyShutdownState {
  readonly level: AutonomyLevel;
  readonly panels: PanelVisibility;
}

export interface AutonomyGuidance {
  readonly currentLabel: string;
  readonly currentDescription: string;
  readonly humanDuty: string;
  readonly selectableLevels: readonly AutonomyLevel[];
  readonly downgradeTargets: readonly AutonomyLevel[];
  readonly canShutdown: boolean;
  readonly noModelOnlyL0: boolean;
  readonly notice: string | null;
}

/** 无模型时仅开放 L0；否则档位上限由槽位最大自主度决定，降级始终允许。 */
export function buildAutonomyGuidance(
  slots: readonly TaskSlotConfig[],
  availableModels: readonly string[],
  currentLevel: AutonomyLevel,
  panels: PanelVisibility,
): AutonomyGuidance {
  const noModelOnlyL0 = availableModels.length === 0;
  const highestAllowed = slots.reduce<AutonomyLevel>(
    (highest, slot) =>
      AUTONOMY_LEVEL_ORDER[slot.maxAutonomyLevel] > AUTONOMY_LEVEL_ORDER[highest]
        ? slot.maxAutonomyLevel
        : highest,
    'L0',
  );
  const ceiling = noModelOnlyL0 ? 'L0' : highestAllowed;
  const selectableLevels = AUTONOMY_LEVELS.filter(
    (level) => AUTONOMY_LEVEL_ORDER[level] <= AUTONOMY_LEVEL_ORDER[ceiling],
  );
  const downgradeTargets = AUTONOMY_LEVELS.filter(
    (level) => AUTONOMY_LEVEL_ORDER[level] < AUTONOMY_LEVEL_ORDER[currentLevel],
  );
  const canShutdown = !(currentLevel === 'L0' && !panels.aiAssistant);

  return {
    currentLabel: AUTONOMY_LEVEL_LABELS[currentLevel],
    currentDescription: AUTONOMY_LEVEL_DESCRIPTIONS[currentLevel],
    humanDuty: AUTONOMY_LEVEL_HUMAN_DUTIES[currentLevel],
    selectableLevels,
    downgradeTargets,
    canShutdown,
    noModelOnlyL0,
    notice: noModelOnlyL0 ? NO_MODEL_AUTONOMY_NOTICE : null,
  };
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
  return buildAutonomyGuidance(slots, availableModels, 'L0', {
    structureTree: true,
    characterCard: true,
    contextSnapshot: true,
    aiAssistant: true,
    reviewQueue: true,
  }).selectableLevels;
}

export function isSlotAvailableAtLevel(slot: TaskSlotConfig, level: AutonomyLevel): boolean {
  return isAutonomyAllowedForSlot(slot, level);
}
