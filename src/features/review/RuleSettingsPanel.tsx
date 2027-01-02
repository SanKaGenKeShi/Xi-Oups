import type { RuleSetting } from '../../core/consistency/rule-settings';
import { SEVERITY_LABELS, SEVERITY_ORDER } from './consistency-ui';
import './review-ui.css';

export interface RuleSettingsPanelProps {
  readonly settings: readonly RuleSetting[];
  readonly onToggleRule?: (ruleId: string, enabled: boolean) => void;
  readonly onChangeSeverity?: (ruleId: string, severity: RuleSetting['severity']) => void;
  readonly onRestoreSuppressedKey?: (ruleId: string, suppressionKey: string) => void;
  readonly disabled?: boolean;
}

const SEVERITIES: readonly RuleSetting['severity'][] = ['error', 'warning', 'info'];

export function RuleSettingsPanel({
  settings,
  onToggleRule,
  onChangeSeverity,
  onRestoreSuppressedKey,
  disabled = false,
}: RuleSettingsPanelProps) {
  const orderedSettings = [...settings].sort(
    (left, right) =>
      SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity] ||
      (left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0),
  );

  return (
    <section className="review-ui" aria-label="规则配置">
      <p className="review-ui__meta">
        规则开关、严重级别与「有意如此」抑制均只在这里编辑并交由上层落盘；校验只读，不自动修改正文或角色卡。
      </p>
      <ul className="review-ui__list">
        {orderedSettings.map((setting) => (
          <li className="review-ui__item" key={setting.ruleId}>
            <div className="review-ui__item-header">
              <strong>{setting.title}</strong>
              <span className="review-ui__meta xi-numeric">{setting.ruleId}</span>
            </div>
            <div className="review-ui__filters">
              <label>
                启用
                <input
                  type="checkbox"
                  aria-label={`启用规则 ${setting.ruleId}`}
                  checked={setting.enabled}
                  disabled={disabled || onToggleRule === undefined}
                  onChange={(event) => onToggleRule?.(setting.ruleId, event.target.checked)}
                />
              </label>
              <label>
                严重级别
                <select
                  aria-label={`严重级别 ${setting.ruleId}`}
                  value={setting.severity}
                  disabled={disabled || onChangeSeverity === undefined}
                  onChange={(event) =>
                    onChangeSeverity?.(setting.ruleId, event.target.value as RuleSetting['severity'])
                  }
                >
                  {SEVERITIES.map((severity) => (
                    <option key={severity} value={severity}>
                      {SEVERITY_LABELS[severity]}
                    </option>
                  ))}
                </select>
              </label>
              <span className="review-ui__meta">
                已抑制 <span className="xi-numeric">{setting.suppressedKeys.length}</span>
              </span>
            </div>
            {setting.suppressedKeys.length > 0 && onRestoreSuppressedKey !== undefined && (
              <ul className="review-ui__list" aria-label={`${setting.ruleId} 已抑制实例`}>
                {setting.suppressedKeys.map((key) => (
                  <li className="review-ui__item" key={key}>
                    <code>{key}</code>
                    <div className="review-ui__actions">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onRestoreSuppressedKey(setting.ruleId, key)}
                      >
                        恢复此问题
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
