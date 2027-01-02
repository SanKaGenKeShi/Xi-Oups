import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SNAPSHOT_RETENTION_POLICY,
  normalizeCardManifestHash,
  recentCardSnapshotHashes,
  selectSnapshotsForRetention,
  updateRetentionPolicyField,
  type CardSnapshotArchive,
} from './snapshot-ui';

const OLDEST_HASH = 'a'.repeat(64);
const MIDDLE_HASH = 'b'.repeat(64);
const NEWEST_HASH = 'C'.repeat(64);
const INVALID_HASH = 'z'.repeat(64);

describe('F9.2 卡片快照归档列表', () => {
  it('过滤非法哈希、归一化大小写并按归档时间从新到旧去重排列', () => {
    const archives: readonly CardSnapshotArchive[] = [
      { manifestHash: OLDEST_HASH, archivedAt: '2027-01-01T08:00:00Z', fileCount: 3 },
      { manifestHash: NEWEST_HASH, archivedAt: '2027-01-01T10:00:00Z', fileCount: 5 },
      { manifestHash: MIDDLE_HASH, archivedAt: '2027-01-01T09:00:00Z', fileCount: 4 },
      { manifestHash: `  ${NEWEST_HASH.toLowerCase()}  `, archivedAt: '2027-01-01T10:30:00Z', fileCount: 6 },
      { manifestHash: INVALID_HASH, archivedAt: '2027-01-01T11:00:00Z', fileCount: 1 },
    ];
    const recent = recentCardSnapshotHashes(archives, 3);
    expect(recent).toEqual([
      { manifestHash: NEWEST_HASH.toLowerCase(), archivedAt: '2027-01-01T10:30:00Z', fileCount: 6 },
      { manifestHash: MIDDLE_HASH, archivedAt: '2027-01-01T09:00:00Z', fileCount: 4 },
      { manifestHash: OLDEST_HASH, archivedAt: '2027-01-01T08:00:00Z', fileCount: 3 },
    ]);
  });

  it('按上限截断且不改变调用方数组', () => {
    const archives: readonly CardSnapshotArchive[] = [
      { manifestHash: OLDEST_HASH, archivedAt: '2027-01-01T08:00:00Z' },
      { manifestHash: MIDDLE_HASH, archivedAt: '2027-01-01T09:00:00Z' },
      { manifestHash: NEWEST_HASH, archivedAt: '2027-01-01T10:00:00Z' },
    ];
    expect(recentCardSnapshotHashes(archives, 2).map((archive) => archive.manifestHash)).toEqual([
      NEWEST_HASH.toLowerCase(),
      MIDDLE_HASH,
    ]);
    expect(archives).toHaveLength(3);
  });

  it('归一化卡片回退清单哈希并拒绝非法值', () => {
    expect(normalizeCardManifestHash(`  ${NEWEST_HASH}  `)).toBe(NEWEST_HASH.toLowerCase());
    expect(normalizeCardManifestHash(INVALID_HASH)).toBeNull();
    expect(normalizeCardManifestHash('abc')).toBeNull();
  });

  it('保留策略参数编辑限定边界并反映在待清理候选上', () => {
    expect(updateRetentionPolicyField(DEFAULT_SNAPSHOT_RETENTION_POLICY, 'maxCountPerScene', '12')).toEqual({
      ...DEFAULT_SNAPSHOT_RETENTION_POLICY,
      maxCountPerScene: 12,
    });
    expect(updateRetentionPolicyField(DEFAULT_SNAPSHOT_RETENTION_POLICY, 'retainDays', '3650')).toEqual({
      ...DEFAULT_SNAPSHOT_RETENTION_POLICY,
      retainDays: 3650,
    });
    expect(updateRetentionPolicyField(DEFAULT_SNAPSHOT_RETENTION_POLICY, 'maxCountPerScene', '0')).toBeNull();
    expect(updateRetentionPolicyField(DEFAULT_SNAPSHOT_RETENTION_POLICY, 'retainDays', '3651')).toBeNull();
    expect(updateRetentionPolicyField(DEFAULT_SNAPSHOT_RETENTION_POLICY, 'retainDays', '1.5')).toBeNull();

    const snapshots = Array.from({ length: 4 }, (_, index) => ({
      snapshotId: `snap-${index}`,
      sceneId: 'scene-沈砚',
      sceneTitle: '第一场',
      label: null,
      reason: 'manual' as const,
      isLocked: false,
      createdAt: `2027-01-0${index + 1}T10:00:00Z`,
      version: index + 1,
    }));
    const strictPolicy = { ...DEFAULT_SNAPSHOT_RETENTION_POLICY, maxCountPerScene: 1 };
    expect(selectSnapshotsForRetention(snapshots, strictPolicy, Date.parse('2027-01-10T10:00:00Z')))
      .toHaveLength(3);
    expect(selectSnapshotsForRetention(snapshots, DEFAULT_SNAPSHOT_RETENTION_POLICY, Date.parse('2027-01-10T10:00:00Z')))
      .toHaveLength(0);
  });
});
