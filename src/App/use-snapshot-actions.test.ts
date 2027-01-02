import { describe, expect, it } from 'vitest';
import {
  describeRetentionPolicyChange,
  prepareCardSnapshotRestoreCall,
} from './use-snapshot-actions';
import { DEFAULT_SNAPSHOT_RETENTION_POLICY } from '../features/history/snapshot-ui';

const VALID_HASH = 'A'.repeat(64);

describe('F9.1/F9.2 快照策略与卡片回退主链路', () => {
  it('策略编辑结果携带可读状态且不改动原策略对象', () => {
    const policy = { ...DEFAULT_SNAPSHOT_RETENTION_POLICY, maxCountPerScene: 12, retainDays: 30 };
    const outcome = describeRetentionPolicyChange(policy);
    expect(outcome.policy).toBe(policy);
    expect(outcome.statusText).toContain('每场景 12 份');
    expect(outcome.statusText).toContain('保留 30 天');
    expect(outcome.statusText).toContain('保护锁定快照');
    expect(DEFAULT_SNAPSHOT_RETENTION_POLICY.maxCountPerScene).toBe(20);
  });

  it('卡片回退清单哈希归一化后才会交给主进程命令', () => {
    expect(prepareCardSnapshotRestoreCall(`  ${VALID_HASH}  `)).toEqual({
      manifestHash: VALID_HASH.toLowerCase(),
    });
    expect(prepareCardSnapshotRestoreCall('z'.repeat(64))).toBeNull();
    expect(prepareCardSnapshotRestoreCall('')).toBeNull();
  });
});
