import { describe, expect, it } from 'vitest';
import { validateSnapshotRetentionPolicy, type SnapshotRetentionPolicy } from './snapshot-retention-editor';

const VALID_POLICY: SnapshotRetentionPolicy = {
  maxCountPerScene: 20,
  retainDays: 90,
  keepLocked: true,
};

describe('快照保留策略参数校验', () => {
  it('接受合法的份数、天数与锁定保护组合', () => {
    expect(validateSnapshotRetentionPolicy(VALID_POLICY)).toEqual({ valid: true, errors: [] });
    expect(validateSnapshotRetentionPolicy({ ...VALID_POLICY, keepLocked: false })).toEqual({ valid: true, errors: [] });
  });

  it('拒绝越界或非整数参数', () => {
    expect(validateSnapshotRetentionPolicy({ ...VALID_POLICY, maxCountPerScene: 0 }).valid).toBe(false);
    expect(validateSnapshotRetentionPolicy({ ...VALID_POLICY, maxCountPerScene: 201 }).valid).toBe(false);
    expect(validateSnapshotRetentionPolicy({ ...VALID_POLICY, retainDays: 1.5 }).valid).toBe(false);
    expect(validateSnapshotRetentionPolicy({ ...VALID_POLICY, retainDays: 3651 }).valid).toBe(false);
  });
});
