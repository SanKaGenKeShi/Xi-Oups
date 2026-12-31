import { useMemo, useState } from 'react';
import {
  AutomationEventTypeSchema,
  AutomationTaskSequenceKindSchema,
  AutomationTaskStepSchema,
  buildAutomationIdempotencyKey,
  type AutomationEventType,
  type AutomationRule,
  type AutomationTaskSequenceKind,
} from '../../core/ai/automation-rule';
import { AUTONOMY_LEVEL_ORDER, type AutonomyLevel } from '../../core/automation/autonomy-policy';
import {
  canEnableAutomationRule,
  inspectAutomationRule,
} from './automation-rule-ui';
import './ai-ui.css';

export interface AutomationRulePanelProps {
  readonly rules: readonly AutomationRule[];
  readonly currentAutonomyLevel: AutonomyLevel;
  readonly currentProjectId: string | null;
  readonly disabled?: boolean;
  readonly onToggleRule?: (ruleId: string, enabled: boolean) => void;
  readonly onSaveRule?: (rule: AutomationRule) => void;
}

const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['L2', 'L3', 'L4'];

const EVENT_LABELS: Readonly<Record<AutomationEventType, string>> = {
  scene_saved: '场景保存',
  chapter_completed: '章 / 集完稿',
  suggestion_accepted: '建议块采纳',
  card_updated: '角色卡更新',
  consistency_issue_found: '发现一致性问题',
  schedule_tick: '定时到点',
};

const TASK_LABELS: Readonly<Record<AutomationTaskSequenceKind, string>> = {
  consistency_check: '一致性检查',
  chapter_summary: '章节摘要',
  foreshadowing_update: '伏笔更新',
  card_fact_enrichment: '卡片增量事实上报',
  dialogue_voice_scoring: '对白口吻评分',
  suggestion_draft: '建议草稿',
};

function placeholderRule(projectId: string): AutomationRule {
  return {
    ruleId: 'draft-automation-rule',
    projectId,
    displayName: '新自动化规则',
    enabled: false,
    minAutonomyLevel: 'L2',
    triggerEventType: 'scene_saved',
    triggerProjectId: projectId,
    debounceMs: 500,
    taskSequence: [
      {
        stepId: 'step-consistency-check',
        kind: 'consistency_check',
        slotId: 'long-form-review',
        timeoutMs: 30000,
        retryLimit: 1,
      },
    ],
  };
}

export function AutomationRulePanel({
  rules,
  currentAutonomyLevel,
  currentProjectId,
  disabled = false,
  onToggleRule,
  onSaveRule,
}: AutomationRulePanelProps) {
  const [draft, setDraft] = useState<AutomationRule | null>(null);
  const [showRuleEditor, setShowRuleEditor] = useState(false);

  const activeRule = useMemo(
    () => draft ?? (currentProjectId === null ? null : placeholderRule(currentProjectId)),
    [draft, currentProjectId],
  );
  const activeValidation =
    activeRule === null
      ? null
      : inspectAutomationRule(activeRule, currentAutonomyLevel);
  const levelTooLow = AUTONOMY_LEVEL_ORDER[currentAutonomyLevel] < AUTONOMY_LEVEL_ORDER.L2;

  const updateDraft = (patch: Partial<AutomationRule>) => {
    if (activeRule === null) {
      return;
    }
    setDraft({ ...activeRule, ...patch });
  };

  const updateStep = (stepIndex: number, patch: Partial<AutomationRule['taskSequence'][number]>) => {
    if (activeRule === null) {
      return;
    }
    const nextSequence = activeRule.taskSequence.map((step, index) =>
      index === stepIndex ? AutomationTaskStepSchema.parse({ ...step, ...patch }) : step,
    );
    updateDraft({ taskSequence: nextSequence });
  };

  return (
    <section className="ai-ui" aria-label="自动化规则编辑器">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>F8.13 自动化规则</h3>
          <span className={`ai-ui__badge${levelTooLow ? ' ai-ui__badge--over' : ' ai-ui__badge--within'}`}>
            当前档位 <span className="xi-numeric">{currentAutonomyLevel}</span> · {levelTooLow ? '低于 L2 门槛' : '允许配置'}
          </span>
        </div>
        <p className="ai-ui__hint">
          规则经事件触发后只产出建议与待确认队列条目，绝不静默改动正文或角色卡；幂等键由项目、规则与来源事件组成。
        </p>
        {rules.length === 0 ? (
          <p className="ai-ui__hint">暂无自动化规则</p>
        ) : (
          <ul className="ai-ui__list">
            {rules.map((rule) => {
              const validation = inspectAutomationRule(rule, currentAutonomyLevel);
              const armed = canEnableAutomationRule(rule, currentAutonomyLevel);
              return (
                <li className="ai-ui__item" key={rule.ruleId}>
                  <div className="ai-ui__item-header">
                    <strong>{rule.displayName}</strong>
                    <span className={`ai-ui__badge${armed ? ' ai-ui__badge--included' : ' ai-ui__badge--excluded'}`}>
                      {armed ? '已启用' : rule.enabled ? '未满足门槛' : '已停用'}
                    </span>
                  </div>
                  <p className="ai-ui__hint">
                    触发：{EVENT_LABELS[rule.triggerEventType]} · 门槛 <span className="xi-numeric">{rule.minAutonomyLevel}</span> · 去抖 <span className="xi-numeric">{rule.debounceMs}</span> ms · 任务序列 <span className="xi-numeric">{rule.taskSequence.length}</span> 步
                  </p>
                  <p className="ai-ui__hint">
                    幂等键：<span className="xi-numeric">{buildAutomationIdempotencyKey(rule.projectId, rule.ruleId, '{source_event_id}')}</span>
                  </p>
                  {!validation.valid && validation.reason !== null && (
                    <p className="ai-ui__badge ai-ui__badge--over">{validation.reason}</p>
                  )}
                  <div className="ai-ui__actions">
                    <button
                      type="button"
                      disabled={disabled || onToggleRule === undefined || levelTooLow}
                      aria-pressed={rule.enabled}
                      onClick={() => onToggleRule?.(rule.ruleId, !rule.enabled)}
                    >
                      {rule.enabled ? '停用规则' : '启用规则'}
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setDraft(rule);
                        setShowRuleEditor(true);
                      }}
                    >
                      编辑规则
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>规则配置</h3>
          <button type="button" disabled={disabled} onClick={() => setShowRuleEditor((previous) => !previous)}>
            {showRuleEditor ? '收起配置' : '展开配置'}
          </button>
        </div>
        {!showRuleEditor ? (
          <p className="ai-ui__hint">L2–L4 档位下可配置事件触发与任务序列；展开后逐项校验门槛与去抖。</p>
        ) : activeRule === null || activeValidation === null ? (
          <p className="ai-ui__hint">需先打开一个作品才能配置项目级自动化规则</p>
        ) : (
          <>
            <label>
              规则名称
              <input
                type="text"
                aria-label="自动化规则名称"
                value={activeRule.displayName}
                disabled={disabled}
                onChange={(event) => updateDraft({ displayName: event.target.value })}
              />
            </label>
            <label>
              触发事件
              <select
                aria-label="触发事件"
                value={activeRule.triggerEventType}
                disabled={disabled}
                onChange={(event) =>
                  updateDraft({ triggerEventType: event.target.value as AutomationEventType })
                }
              >
                {AutomationEventTypeSchema.options.map((eventType) => (
                  <option key={eventType} value={eventType}>
                    {EVENT_LABELS[eventType]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              最低自主度门槛
              <select
                aria-label="最低自主度门槛"
                value={activeRule.minAutonomyLevel}
                disabled={disabled}
                onChange={(event) => updateDraft({ minAutonomyLevel: event.target.value as AutonomyLevel })}
              >
                {AUTONOMY_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              去抖（<span className="xi-numeric">500–1000</span> ms）
              <input
                type="number"
                className="xi-numeric"
                min={500}
                max={1000}
                step={100}
                aria-label="去抖毫秒数"
                value={activeRule.debounceMs}
                disabled={disabled}
                onChange={(event) => updateDraft({ debounceMs: Number(event.target.value) })}
              />
            </label>
            <div className="ai-ui__section">
              <div className="ai-ui__section-header">
                <h4>任务序列（<span className="xi-numeric">{activeRule.taskSequence.length}</span> / <span className="xi-numeric">8</span>）</h4>
                <button
                  type="button"
                  disabled={disabled || activeRule.taskSequence.length >= 8}
                  onClick={() =>
                    updateDraft({
                      taskSequence: [
                        ...activeRule.taskSequence,
                        AutomationTaskStepSchema.parse({
                          stepId: `step-${activeRule.taskSequence.length + 1}`,
                          kind: 'suggestion_draft',
                          slotId: 'polish-prose',
                          timeoutMs: 30000,
                          retryLimit: 1,
                        }),
                      ],
                    })
                  }
                >
                  添加步骤
                </button>
              </div>
              <ul className="ai-ui__list">
                {activeRule.taskSequence.map((step, stepIndex) => (
                  <li className="ai-ui__item" key={step.stepId}>
                    <div className="ai-ui__item-header">
                      <strong>步骤 <span className="xi-numeric">{stepIndex + 1}</span> · <span className="xi-numeric">{step.stepId}</span></strong>
                      <button
                        type="button"
                        disabled={disabled || activeRule.taskSequence.length <= 1}
                        onClick={() =>
                          updateDraft({
                            taskSequence: activeRule.taskSequence.filter((_, index) => index !== stepIndex),
                          })
                        }
                      >
                        移除
                      </button>
                    </div>
                    <label>
                      任务类型
                      <select
                        aria-label={`步骤 ${stepIndex + 1} 任务类型`}
                        value={step.kind}
                        disabled={disabled}
                        onChange={(event) =>
                          updateStep(stepIndex, { kind: event.target.value as AutomationTaskSequenceKind })
                        }
                      >
                        {AutomationTaskSequenceKindSchema.options.map((kind) => (
                          <option key={kind} value={kind}>
                            {TASK_LABELS[kind]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ai-ui__actions">
                      <span className="ai-ui__hint">
                        超时 <span className="xi-numeric">{step.timeoutMs}</span> ms · 重试上限 <span className="xi-numeric">{step.retryLimit}</span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <span className={`ai-ui__badge${activeValidation.valid ? ' ai-ui__badge--within' : ' ai-ui__badge--over'}`}>
              {activeValidation.valid ? '校验通过 · 不会静默执行' : '校验未通过'}
            </span>
            {activeValidation.reason !== null && (
              <p className="ai-ui__hint">{activeValidation.reason}</p>
            )}
            {activeValidation.schemaErrors.length > 0 && (
              <p className="ai-ui__hint">{activeValidation.schemaErrors.join('；')}</p>
            )}
            <div className="ai-ui__actions">
              <button
                type="button"
                disabled={disabled || !activeValidation.valid || onSaveRule === undefined}
                onClick={() => onSaveRule?.(activeRule)}
              >
                保存自动化规则
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
