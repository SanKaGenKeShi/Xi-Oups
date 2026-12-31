import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import type { TaskSlotConfig } from '../../core/ai/task-slots';
import type { PanelVisibility } from '../app-state/store-types';
import {
  AUTONOMY_LEVEL_DESCRIPTIONS,
  allowedAutonomyLevels,
  isSlotAvailableAtLevel,
  shutdownAiState,
} from './task-slot-ui';
import './ai-ui.css';

export interface TaskSlotPanelProps {
  readonly slots: readonly TaskSlotConfig[];
  readonly availableModels: readonly string[];
  readonly autonomyLevel: AutonomyLevel;
  readonly panels: PanelVisibility;
  readonly onAutonomyLevelChange: (level: AutonomyLevel) => void;
  readonly onShutdownAi: (next: { readonly level: AutonomyLevel; readonly panels: PanelVisibility }) => void;
  readonly onModelChange: (slotId: TaskSlotConfig['slotId'], modelId: string) => void;
  readonly onRunSlot?: (slotId: TaskSlotConfig['slotId']) => void;
}

const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['L0', 'L1', 'L2', 'L3', 'L4'];

export function TaskSlotPanel({
  slots,
  availableModels,
  autonomyLevel,
  panels,
  onAutonomyLevelChange,
  onShutdownAi,
  onModelChange,
  onRunSlot,
}: TaskSlotPanelProps) {
  const selectableLevels = allowedAutonomyLevels(slots, availableModels);
  const isShutDown = autonomyLevel === 'L0' && !panels.aiAssistant;

  return (
    <section className="ai-ui" aria-label="任务槽位与自主度">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>自主度等级</h3>
          <span className="ai-ui__hint">当前：<span className="xi-numeric">{autonomyLevel}</span> · {AUTONOMY_LEVEL_DESCRIPTIONS[autonomyLevel]}</span>
        </div>
        <div className="ai-ui__actions" role="group" aria-label="自主度档位切换">
          {AUTONOMY_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={autonomyLevel === level}
              disabled={!selectableLevels.includes(level)}
              onClick={() => onAutonomyLevelChange(level)}
            >
              <span className="xi-numeric">{level}</span> · {AUTONOMY_LEVEL_DESCRIPTIONS[level].split('：')[0]}
            </button>
          ))}
        </div>
        <div className="ai-ui__actions">
          <button type="button" disabled={isShutDown} onClick={() => onShutdownAi(shutdownAiState(panels))}>
            一键关闭 AI
          </button>
          {isShutDown && <span className="ai-ui__hint">AI 已关闭，仅可在手动点按时执行只读任务</span>}
        </div>
      </div>

      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>任务槽位</h3>
          <span className="ai-ui__hint">每个任务槽位独立选模型；仅传 provider 标识，不接触密钥</span>
        </div>
        {slots.length === 0 ? (
          <p className="ai-ui__hint">暂无可配置的任务槽位</p>
        ) : (
          <ul className="ai-ui__list">
            {slots.map((slot) => {
              const isEnabled = isSlotAvailableAtLevel(slot, autonomyLevel);
              const choices = availableModels.includes(slot.modelId)
                ? availableModels
                : [slot.modelId, ...availableModels];
              return (
                <li className="ai-ui__item" key={slot.slotId}>
                  <div className="ai-ui__item-header">
                    <strong>{slot.displayName}</strong>
                    <span className="ai-ui__badge xi-numeric">上限 {slot.maxAutonomyLevel}</span>
                  </div>
                  <label>
                    模型
                    <select
                      aria-label={`${slot.displayName} 模型`}
                      value={slot.modelId}
                      onChange={(event) => onModelChange(slot.slotId, event.target.value)}
                    >
                      {choices.map((modelId) => (
                        <option key={modelId} value={modelId}>
                          {modelId}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="ai-ui__hint">
                    温度 <span className="xi-numeric">{slot.temperature}</span> · 最大输出 <span className="xi-numeric">{slot.maxOutputTokens}</span> token · 上下文预设 <span className="xi-numeric">{slot.contextPresetId}</span>
                  </span>
                  {onRunSlot !== undefined && (
                    <div className="ai-ui__actions">
                      <button
                        type="button"
                        disabled={!isEnabled}
                        onClick={() => onRunSlot(slot.slotId)}
                      >
                        运行此任务槽位
                      </button>
                      {!isEnabled && <span className="ai-ui__hint">当前自主度档位不允许运行此任务槽位</span>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
