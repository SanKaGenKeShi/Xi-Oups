import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import type { TaskSlotConfig } from '../../core/ai/task-slots';
import type { PanelVisibility } from '../app-state/store-types';
import {
  AUTONOMY_LEVEL_DESCRIPTIONS,
  AUTONOMY_LEVEL_HUMAN_DUTIES,
  AUTONOMY_LEVELS,
  buildAutonomyGuidance,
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
  const guidance = buildAutonomyGuidance(slots, availableModels, autonomyLevel, panels);
  const isShutDown = !guidance.canShutdown;
  const showLevels = guidance.noModelOnlyL0 ? ['L0' as const] : [...AUTONOMY_LEVELS];

  return (
    <section className="ai-ui" aria-label="任务槽位与自主度">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>F8.12 自主度等级说明</h3>
          <span className={`ai-ui__badge${guidance.noModelOnlyL0 ? ' ai-ui__badge--over' : ' ai-ui__badge--within'}`}>
            当前 <span className="xi-numeric">{autonomyLevel}</span> · {guidance.currentLabel}
          </span>
        </div>
        <p className="ai-ui__hint">
          {guidance.currentDescription} 人工职责：{guidance.humanDuty}
        </p>

        {guidance.notice !== null && (
          <p className="ai-ui__badge ai-ui__badge--over" role="status">
            {guidance.notice}
          </p>
        )}

        <ul className="ai-ui__list" aria-label="L0–L4 语义">
          {showLevels.map((level) => {
            const isCurrent = autonomyLevel === level;
            const isSelectable = guidance.selectableLevels.includes(level);
            return (
              <li className="ai-ui__item" key={level}>
                <div className="ai-ui__item-header">
                  <strong>
                    <span className="xi-numeric">{level}</span> · {AUTONOMY_LEVEL_DESCRIPTIONS[level].split('：')[0]}
                  </strong>
                  <span className={`ai-ui__badge${isCurrent ? ' ai-ui__badge--included' : ' ai-ui__badge--excluded'}`}>
                    {isCurrent ? '当前档位' : isSelectable ? '可切换' : '未开放'}
                  </span>
                </div>
                <p className="ai-ui__hint">
                  {AUTONOMY_LEVEL_DESCRIPTIONS[level]} 人工职责：{AUTONOMY_LEVEL_HUMAN_DUTIES[level]}
                </p>
                <div className="ai-ui__actions">
                  <button
                    type="button"
                    aria-pressed={isCurrent}
                    disabled={isCurrent || !isSelectable}
                    onClick={() => onAutonomyLevelChange(level)}
                  >
                    {isCurrent ? '已选用' : `切换到 ${level}`}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="ai-ui__section">
          <h4>降级与关闭</h4>
          <div className="ai-ui__actions">
            {guidance.downgradeTargets.map((level) => (
              <button
                key={level}
                type="button"
                disabled={!guidance.selectableLevels.includes(level)}
                onClick={() => onAutonomyLevelChange(level)}
              >
                降级到 <span className="xi-numeric">{level}</span> · {AUTONOMY_LEVEL_DESCRIPTIONS[level].split('：')[0]}
              </button>
            ))}
            <button type="button" disabled={isShutDown} onClick={() => onShutdownAi(shutdownAiState(panels))}>
              一键关闭 AI（回到 L0 纯手写）
            </button>
          </div>
          {isShutDown && (
            <span className="ai-ui__hint">AI 已关闭，仅可在手动点按时执行只读任务；配置模型后可在上方升档。</span>
          )}
          <p className="ai-ui__hint">正文与角色卡绝不静默改动；所有档位切换与关闭动作仅回调父层执行。</p>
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
              const isEnabled = isSlotAvailableAtLevel(slot, autonomyLevel) && !guidance.noModelOnlyL0;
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
                      {!isEnabled && <span className="ai-ui__hint">当前自主度档位或模型配置不允许运行此任务槽位</span>}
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
