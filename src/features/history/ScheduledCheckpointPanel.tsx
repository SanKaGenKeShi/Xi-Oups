import { memo, useMemo } from 'react';
import {
  evaluateScheduledCheckpointStatus,
  ScheduledCheckpointPolicySchema,
  type ScheduledCheckpointPolicy,
  type ScheduledCheckpointState,
  type ScheduledCheckpointStatus,
} from '../../core/workspace/scheduled-checkpoint';
import '../review/review-ui.css';

export interface ScheduledCheckpointPanelProps {
  readonly policy: ScheduledCheckpointPolicy;
  readonly lastCheckpointAt: string | null;
  readonly now: string;
  readonly sceneDirty: boolean;
  readonly lockedCount: number;
  readonly enabled: boolean;
  readonly onPolicyChange: (policy: ScheduledCheckpointPolicy) => void;
  readonly onEnabledChange: (enabled: boolean) => void;
  readonly disabled?: boolean;
}

export const SCHEDULED_CHECKPOINT_STATE_LABELS: Record<ScheduledCheckpointState, string> = {
  disabled: '定时打点已停用',
  waiting_for_first_checkpoint: '等待首次打点',
  scene_clean: '场景无改动，暂不打点',
  waiting_for_interval: '距下次打点尚有间隔',
  due: '已达打点间隔，等待父层创建快照',
  invalid_state: '打点时间状态异常',
};

function formatRemaining(remainingMs: number | null): string {
  if (remainingMs === null) {
    return '—';
  }
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** 只读状态展示与策略编辑回调；所有持久化由父层执行，组件不写真源或设置库。 */
export const ScheduledCheckpointPanel = memo(function ScheduledCheckpointPanel({
  policy,
  lastCheckpointAt,
  now,
  sceneDirty,
  lockedCount,
  enabled,
  onPolicyChange,
  onEnabledChange,
  disabled = false,
}: ScheduledCheckpointPanelProps) {
  const status: ScheduledCheckpointStatus = useMemo(
    () =>
      evaluateScheduledCheckpointStatus({
        policy,
        lastCheckpointAt,
        now,
        sceneDirty,
        lockedCount,
        enabled,
      }),
    [policy, lastCheckpointAt, now, sceneDirty, lockedCount, enabled],
  );

  const controlsDisabled = disabled;

  return (
    <section className="history-ui" aria-label="定时打点策略">
      <div className="history-ui__section">
        <h3>定时打点策略</h3>
        <p className="history-ui__meta" data-checkpoint-state={status.state}>
          状态：{SCHEDULED_CHECKPOINT_STATE_LABELS[status.state]} · 剩余{' '}
          <span className="xi-numeric">{formatRemaining(status.remainingMs)}</span> · 下次打点{' '}
          <span className="xi-numeric">{status.nextCheckpointAt ?? '—'}</span>
        </p>
        <div className="history-ui__row">
          <label>
            <input
              type="checkbox"
              aria-label="启用定时打点"
              checked={enabled}
              disabled={controlsDisabled}
              onChange={(event) => onEnabledChange(event.target.checked)}
            />
            启用定时打点
          </label>
          <label>
            间隔（分钟）
            <input
              type="number"
              aria-label="定时打点间隔分钟"
              min={1}
              max={1440}
              value={policy.intervalMinutes}
              disabled={controlsDisabled}
              onChange={(event) => {
                const intervalMinutes = Number(event.target.value);
                if (Number.isInteger(intervalMinutes) && intervalMinutes >= 1 && intervalMinutes <= 1440) {
                  const parsed = ScheduledCheckpointPolicySchema.safeParse({
                    ...policy,
                    intervalMinutes,
                  });
                  if (parsed.success) {
                    onPolicyChange(parsed.data);
                  }
                }
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="仅场景脏时打点"
              checked={policy.onlyWhenSceneDirty}
              disabled={controlsDisabled}
              onChange={(event) => {
                const parsed = ScheduledCheckpointPolicySchema.safeParse({
                  ...policy,
                  onlyWhenSceneDirty: event.target.checked,
                });
                if (parsed.success) {
                  onPolicyChange(parsed.data);
                }
              }}
            />
            仅场景有修改时打点
          </label>
        </div>
        <p className="history-ui__meta">
          策略改动经回调交由父层持久化；场景正文与快照不在本组件内写入。锁定快照数量：
          <span className="xi-numeric">{lockedCount}</span>
        </p>
      </div>
    </section>
  );
});
