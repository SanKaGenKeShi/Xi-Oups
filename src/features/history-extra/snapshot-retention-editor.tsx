import { memo, useMemo } from 'react';
import '../review/review-ui.css';

export interface SnapshotRetentionPolicy {
  readonly maxCountPerScene: number;
  readonly retainDays: number;
  readonly keepLocked: boolean;
}

export interface SnapshotRetentionEditorProps {
  readonly policy: SnapshotRetentionPolicy;
  readonly onPolicyChange: (policy: SnapshotRetentionPolicy) => void;
  readonly lockedCount?: number;
  readonly disabled?: boolean;
}

export interface SnapshotRetentionValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

const MAX_COUNT_LIMIT = 200;
const RETAIN_DAYS_LIMIT = 3650;

export function validateSnapshotRetentionPolicy(
  policy: SnapshotRetentionPolicy,
): SnapshotRetentionValidation {
  const errors: string[] = [];
  if (!Number.isInteger(policy.maxCountPerScene) || policy.maxCountPerScene < 1 || policy.maxCountPerScene > MAX_COUNT_LIMIT) {
    errors.push(`每场景保留份数须为 1–${MAX_COUNT_LIMIT} 的整数`);
  }
  if (!Number.isInteger(policy.retainDays) || policy.retainDays < 1 || policy.retainDays > RETAIN_DAYS_LIMIT) {
    errors.push(`保留天数须为 1–${RETAIN_DAYS_LIMIT} 的整数`);
  }
  return { valid: errors.length === 0, errors };
}

/** 策略参数编辑纯 UI；保存与清理由父层执行，锁定保护始终是显式策略项。 */
export const SnapshotRetentionEditor = memo(function SnapshotRetentionEditor({
  policy,
  onPolicyChange,
  lockedCount = 0,
  disabled = false,
}: SnapshotRetentionEditorProps) {
  const validation = useMemo(() => validateSnapshotRetentionPolicy(policy), [policy]);

  return (
    <section className="xi-feature-panel" aria-label="快照保留策略">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">快照保留策略</h2>
        <p className="xi-feature-panel__scope">仅编辑策略参数；清理须人工确认后由主进程执行</p>
      </header>
      <div className="xi-feature-toolbar">
        <label htmlFor="xiopus-retention-max-count">每场景保留份数</label>
        <input
          id="xiopus-retention-max-count"
          type="number"
          min={1}
          max={MAX_COUNT_LIMIT}
          disabled={disabled}
          value={policy.maxCountPerScene}
          onChange={(event) => onPolicyChange({
            ...policy,
            maxCountPerScene: event.target.value === '' ? 0 : Number(event.target.value),
          })}
        />
        <label htmlFor="xiopus-retention-days">保留天数</label>
        <input
          id="xiopus-retention-days"
          type="number"
          min={1}
          max={RETAIN_DAYS_LIMIT}
          disabled={disabled}
          value={policy.retainDays}
          onChange={(event) => onPolicyChange({
            ...policy,
            retainDays: event.target.value === '' ? 0 : Number(event.target.value),
          })}
        />
        <label>
          <input
            type="checkbox"
            disabled={disabled}
            checked={policy.keepLocked}
            onChange={(event) => onPolicyChange({ ...policy, keepLocked: event.target.checked })}
          />
          锁定保护（当前锁定 {lockedCount} 份）
        </label>
      </div>
      {!validation.valid && (
        <p className="xi-feature-panel__scope" role="alert">
          {validation.errors.join('；')}
        </p>
      )}
    </section>
  );
});
