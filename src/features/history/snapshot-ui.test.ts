import { describe, expect, it } from 'vitest';
import { recentCardSnapshotHashes, type CardSnapshotArchive } from './snapshot-ui';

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
});
