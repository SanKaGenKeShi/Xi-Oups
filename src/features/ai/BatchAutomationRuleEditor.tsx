import { useMemo, useState } from 'react';
import {
  BATCH_EVENT_LABELS,
  BatchAutomationRuleSchema,
  type AutomationSeverity,
  type BatchAutomationRule,
} from '../../core/automation/batch-automation-rules';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import {
  canEnableBatchAutomationRule,
  inspectBatchAutomationRule,
} from './automation-rule-ui';
import {
  AUTOMATION_ACTION_LABELS,
  AUTOMATION_SEVERITY_LABELS,
  createBatchRuleDraft,
  describeBatchRuleEditor,
  updateBatchRuleDraftField,
} from './batch-rule-editor-ui';
import './ai-ui.css';

export interface BatchAutomationRuleEditorProps {
  readonly rules: readonly BatchAutomationRule[];
  readonly currentAutonomyLevel: AutonomyLevel;
  readonly currentProjectId: string | null;
  readonly disabled?: boolean;
  readonly onToggleRule?: (ruleId: string, enabled: boolean) => void;
  readonly onSaveRule?: (rule: BatchAutomationRule) => void;
}

const MIN_AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['L2', 'L3', 'L4'];

export function BatchAutomationRuleEditor({
  rules,
  currentAutonomyLevel,
  currentProjectId,
  disabled = false,
  onToggleRule,
  onSaveRule,
}: BatchAutomationRuleEditorProps) {
  const [draft, setDraft] = useState<BatchAutomationRule | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const activeRule = useMemo(
    () => draft ?? (currentProjectId === null ? null : createBatchRuleDraft(currentProjectId)),
    [draft, currentProjectId],
  );
  const activeDescription = activeRule === null
    ? null
    : describeBatchRuleEditor(activeRule, currentAutonomyLevel);
  const activeValidation = activeRule === null
    ? null
    : inspectBatchAutomationRule(activeRule, currentAutonomyLevel);

  const updateDraft = (patch: Partial<BatchAutomationRule>) => {
    if (activeRule === null) return;
    try {
      setDraft(BatchAutomationRuleSchema.parse({ ...activeRule, ...patch }));
    } catch {
      setDraft({ ...activeRule, ...patch });
    }
  };

  return (
    <section className="ai-ui" aria-label="批量自动化规则编辑器">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>F8.13 批量自动化规则</h3>
          <span className={`ai-ui__badge${activeValidation?.valid ? ' ai-ui__badge--within' : ' ai-ui__badge--over'}`}>
            严重级别 / 触发条件 / 动作 / 启用开关
          </span>
        </div>
        <p className="ai-ui__hint">
          规则只在 L2–L4 生效，触发后仅产出待确认队列条目；写真源动作一律进人工裁决门槛，绝不静默改正文或卡片。
        </p>
        {rules.length === 0 ? (
          <p className="ai-ui__hint">暂无批量自动化规则</p>
        ) : (
          <ul className="ai-ui__list">
            {rules.map((rule) => {
              const validation = inspectBatchAutomationRule(rule, currentAutonomyLevel);
              const armed = canEnableBatchAutomationRule(rule, currentAutonomyLevel);
              return (
                <li className="ai-ui__item" key={rule.ruleId}>
                  <div className="ai-ui__item-header">
                    <strong>{rule.displayName}</strong>
                    <span className={`ai-ui__badge${armed ? ' ai-ui__badge--included' : ' ai-ui__badge--excluded'}`}>
                      {armed ? '已启用' : rule.enabled ? '未满足门槛' : '已停用'}
                    </span>
                  </div>
                  <p className="ai-ui__hint">
                    触发：{BATCH_EVENT_LABELS[rule.triggerEventType]} · 门槛 <span className="xi-numeric">{rule.minAutonomyLevel}</span> · 严重级别 {AUTOMATION_SEVERITY_LABELS[rule.severity]} · 去抖 <span className="xi-numeric">{rule.debounceMs}</span> ms
                  </p>
                  <p className="ai-ui__hint">
                    动作：<span className="xi-numeric">{rule.taskSequence.map((step) => AUTOMATION_ACTION_LABELS[step.kind]).join(' / ')}</span>
                  </p>
                  {!validation.valid && validation.reason !== null && (
                    <p className="ai-ui__badge ai-ui__badge--over">{validation.reason}</p>
                  )}
                  <div className="ai-ui__actions">
                    <button
                      type="button"
                      disabled={disabled || onToggleRule === undefined || currentAutonomyLevel === 'L0' || currentAutonomyLevel === 'L1'}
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
                        setShowEditor(true);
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
          <h4>规则配置</h4>
          <button type="button" disabled={disabled} onClick={() => setShowEditor((previous) => !previous)}>
            {showEditor ? '收起配置' : '展开配置'}
          </button>
        </div>
        {!showEditor ? (
          <p className="ai-ui__hint">展开后配置触发条件、动作序列、启用开关与严重级别。</p>
        ) : activeRule === null || activeDescription === null || activeValidation === null ? (
          <p className="ai-ui__hint">需先打开一个作品才能配置项目级批量自动化规则</p>
        ) : (
          <>
            <label>
              规则名称
              <input
                type="text"
                aria-label="批量自动化规则名称"
                value={activeRule.displayName}
                disabled={disabled}
                onChange={(event) => updateDraftField(activeRule, 'displayName', event.target.value)}
              />
            </label>
            <label>
              启用开关
              <input
                type="checkbox"
                aria-label="启用批量自动化规则"
                checked={activeRule.enabled}
                disabled={disabled}
                onChange={(event) => updateDraftField(activeRule, 'enabled', event.target.checked)}
              />
            </label>
            <label>
              触发条件
              <select
                aria-label="批量触发条件"
                value={activeRule.triggerEventType}
                disabled={disabled}
                onChange={(event) => updateDraft({ triggerEventType: event.target.value as BatchAutomationRule['triggerEventType'] })}
              >
                {activeDescription.availableEvents.map((eventType) => (
                  <option key={eventType} value={eventType}>
                    {BATCH_EVENT_LABELS[eventType]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              严重级别
              <select
                aria-label="批量规则严重级别"
                value={activeRule.severity}
                disabled={disabled}
                onChange={(event) => updateDraftField(activeRule, 'severity', event.target.value as AutomationSeverity)}
              >
                {(Object.keys(AUTOMATION_SEVERITY_LABELS) as AutomationSeverity[]).map((severity) => (
                  <option key={severity} value={severity}>
                    {AUTOMATION_SEVERITY_LABELS[severity]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              最低自主度门槛
              <select
                aria-label="批量规则最低自主度门槛"
                value={activeRule.minAutonomyLevel}
                disabled={disabled}
                onChange={(event) => updateDraftField(activeRule, 'minAutonomyLevel', event.target.value as BatchAutomationRule['minAutonomyLevel'])}
              >
                {MIN_AUTONOMY_LEVELS.map((level) => (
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
                aria-label="批量去抖毫秒数"
                value={activeRule.debounceMs}
                disabled={disabled}
                onChange={(event) => updateDraftField(activeRule, 'debounceMs', Number(event.target.value))}
              />
            </label>
            <label>
              动作类型
              <select
                aria-label="批量规则动作类型"
                value={activeRule.taskSequence[0]?.kind ?? 'consistency_check'}
                disabled={disabled}
                onChange={(event) => {
                  const nextSequence = activeDescription.availableActions.map((kind, index) => ({
                    stepId: `step-${index + 1}`,
                    kind,
                    slotId: activeRule.taskSequence[index]?.slotId ?? 'long-form-review',
                    timeoutMs: activeRule.taskSequence[index]?.timeoutMs ?? 30000,
                    retryLimit: activeRule.taskSequence[index]?.retryLimit ?? 1,
                  }));
                  const selected = event.target.value as BatchAutomationRule['taskSequence'][number]['kind'];
                  updateDraftField(activeRule, 'taskSequence', [
                    { ...nextSequence[0], kind: selected },
                    ...nextSequence.slice(1),
                  ]);
                }}
              >
                {activeDescription.availableActions.map((kind) => (
                  <option key={kind} value={kind}>
                    {AUTOMATION_ACTION_LABELS[kind]}
                  </option>
                ))}
              </select>
            </label>
            <span className={`ai-ui__badge${activeValidation.valid ? ' ai-ui__badge--within' : ' ai-ui__badge--over'}`}>
              {activeValidation.valid ? '校验通过 · 只进待确认队列' : '校验未通过'}
            </span>
            {activeValidation.reason !== null && <p className="ai-ui__hint">{activeValidation.reason}</p>}
            <p className="ai-ui__hint">
              幂等键模板：<span className="xi-numeric">{activeDescription.idempotencyKeyTemplate}</span>
            </p>
            <div className="ai-ui__actions">
              <button
                type="button"
                disabled={disabled || !activeValidation.valid || onSaveRule === undefined}
                onClick={() => onSaveRule?.(activeRule)}
              >
                保存批量自动化规则
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function updateDraftField<Field extends keyof BatchAutomationRule>(
  rule: BatchAutomationRule,
  field: Field,
  value: BatchAutomationRule[Field],
): BatchAutomationRule {
  return updateBatchRuleDraftField(rule, field, value);
}
