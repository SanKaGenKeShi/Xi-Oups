import { computeChineseDiff, type ChineseDiffPart } from '../../core/diff/chinese-diff';

export type SnapshotReasonLabel = 'manual' | 'before_autosave' | 'before_ai_acceptance' | 'before_restore';

export const REASON_LABELS: Readonly<Record<SnapshotReasonLabel, string>> = {
  manual: '手动打点',
  before_autosave: '自动保存前',
  before_ai_acceptance: 'AI 采纳前',
  before_restore: '回退前留档',
};

export interface SnapshotListItem {
  readonly snapshotId: string;
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly label: string | null;
  readonly reason: SnapshotReasonLabel;
  readonly isLocked: boolean;
  readonly createdAt: string;
  readonly version: number;
  readonly body?: string;
}

export function describeSnapshot(snapshot: SnapshotListItem): string {
  const name = snapshot.label ?? REASON_LABELS[snapshot.reason];
  return `${snapshot.sceneTitle} · v${snapshot.version} · ${name}`;
}

export function sortSnapshotsNewestFirst(
  snapshots: readonly SnapshotListItem[],
): readonly SnapshotListItem[] {
  return [...snapshots].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) ||
      right.version - left.version ||
      (left.snapshotId < right.snapshotId ? -1 : left.snapshotId > right.snapshotId ? 1 : 0),
  );
}

export function restoreRequiresBackup(snapshot: SnapshotListItem): boolean {
  return !snapshot.isLocked || snapshot.reason !== 'before_restore';
}

export interface SnapshotRetentionPolicy {
  readonly maxCountPerScene: number;
  readonly retainDays: number;
  readonly keepLocked: boolean;
}

export const DEFAULT_SNAPSHOT_RETENTION_POLICY: SnapshotRetentionPolicy = {
  maxCountPerScene: 20,
  retainDays: 90,
  keepLocked: true,
};

/** 锁定快照与回退前留档不进入待清理集合；清理必须由用户显式确认后触发。 */
export function selectSnapshotsForRetention(
  snapshots: readonly SnapshotListItem[],
  policy: SnapshotRetentionPolicy,
  nowTimestamp: number,
): readonly SnapshotListItem[] {
  const sorted = sortSnapshotsNewestFirst(snapshots);
  const byScene = new Map<string, SnapshotListItem[]>();
  for (const snapshot of sorted) {
    const group = byScene.get(snapshot.sceneId) ?? [];
    group.push(snapshot);
    byScene.set(snapshot.sceneId, group);
  }
  const candidates: SnapshotListItem[] = [];
  for (const group of byScene.values()) {
    const ageLimit = nowTimestamp - policy.retainDays * 24 * 60 * 60 * 1000;
    const candidateIds = new Set<string>();
    group.forEach((snapshot, index) => {
      if (policy.keepLocked && snapshot.isLocked) {
        return;
      }
      if (snapshot.reason === 'before_restore') {
        return;
      }
      const createdAtTimestamp = Date.parse(snapshot.createdAt);
      const isExpired = Number.isFinite(createdAtTimestamp) && createdAtTimestamp < ageLimit;
      if (index >= policy.maxCountPerScene || isExpired) {
        candidateIds.add(snapshot.snapshotId);
      }
    });
    for (const snapshot of group) {
      if (candidateIds.has(snapshot.snapshotId)) {
        candidates.push(snapshot);
      }
    }
  }
  return candidates;
}

export function isSnapshotLockToggleAllowed(snapshot: SnapshotListItem): boolean {
  return snapshot.reason !== 'before_restore';
}

export interface CardSnapshotArchive {
  readonly manifestHash: string;
  readonly fileCount?: number;
  readonly archivedAt?: string;
}

const MANIFEST_HASH_PATTERN = /^[0-9a-fA-F]{64}$/;

export function normalizeCardManifestHash(input: string): string | null {
  const normalized = input.trim().toLowerCase();
  return MANIFEST_HASH_PATTERN.test(normalized) ? normalized : null;
}

export function updateRetentionPolicyField(
  policy: SnapshotRetentionPolicy,
  field: 'maxCountPerScene' | 'retainDays',
  rawValue: string,
): SnapshotRetentionPolicy | null {
  const numericValue = Number(rawValue);
  const bounds = field === 'maxCountPerScene' ? { min: 1, max: 200 } : { min: 1, max: 3650 };
  if (!Number.isInteger(numericValue) || numericValue < bounds.min || numericValue > bounds.max) {
    return null;
  }
  return { ...policy, [field]: numericValue };
}

/** 归档哈希是回退定位凭据；只保留合法哈希并按最近归档顺序向前排列，绝不自动触发回退。 */
export function recentCardSnapshotHashes(
  archives: readonly CardSnapshotArchive[],
  limit = 10,
): readonly CardSnapshotArchive[] {
  const deduplicated = new Map<string, CardSnapshotArchive>();
  for (const archive of archives) {
    const normalizedHash = archive.manifestHash.trim().toLowerCase();
    if (!MANIFEST_HASH_PATTERN.test(normalizedHash)) {
      continue;
    }
    const existing = deduplicated.get(normalizedHash);
    if (existing !== undefined) {
      deduplicated.set(normalizedHash, {
        ...existing,
        ...archive,
        manifestHash: normalizedHash,
        archivedAt: archive.archivedAt ?? existing.archivedAt,
        fileCount: archive.fileCount ?? existing.fileCount,
      });
    } else {
      deduplicated.set(normalizedHash, {
        ...archive,
        manifestHash: normalizedHash,
      });
    }
  }
  const sorted = [...deduplicated.values()].sort((left, right) =>
    (right.archivedAt ?? '').localeCompare(left.archivedAt ?? ''),
  );
  return sorted.slice(0, Math.max(0, limit));
}

export function renderSnapshotDiff(
  leftBody: string,
  rightBody: string,
  viewMode: 'split' | 'inline',
): readonly ChineseDiffPart[] {
  return computeChineseDiff(leftBody, rightBody).parts.filter((part) =>
    viewMode === 'inline' ? true : part.kind !== 'unchanged',
  );
}
