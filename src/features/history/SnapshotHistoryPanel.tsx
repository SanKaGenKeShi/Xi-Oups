import { useState } from 'react';
import { computeChineseDiff, type ChineseDiffPart } from '../../core/diff/chinese-diff';
import {
  DEFAULT_SNAPSHOT_RETENTION_POLICY,
  REASON_LABELS,
  describeSnapshot,
  isSnapshotLockToggleAllowed,
  normalizeCardManifestHash,
  recentCardSnapshotHashes,
  renderSnapshotDiff,
  restoreRequiresBackup,
  selectSnapshotsForRetention,
  sortSnapshotsNewestFirst,
  updateRetentionPolicyField,
  type CardSnapshotArchive,
  type SnapshotListItem,
  type SnapshotRetentionPolicy,
} from './snapshot-ui';
import '../review/review-ui.css';

export interface SnapshotHistoryPanelProps {
  readonly snapshots: readonly SnapshotListItem[];
  readonly currentSceneId: string | null;
  readonly currentSceneText?: string;
  readonly onNamedCheckpoint: (sceneId: string, label: string) => void;
  readonly onCompareSnapshot: (snapshotId: string, otherSnapshotId?: string) => void;
  readonly onRestoreSnapshot: (snapshotId: string) => void;
  readonly onBeforeRestoreBackup?: (snapshotId: string) => void;
  readonly retentionPolicy?: SnapshotRetentionPolicy;
  readonly onRetentionPolicyChange?: (policy: SnapshotRetentionPolicy) => void;
  readonly onApplyRetentionPolicy?: (snapshotIds: readonly string[]) => void;
  readonly onArchiveCardSnapshot?: () => void;
  readonly cardSnapshotArchives?: readonly CardSnapshotArchive[];
  readonly onRestoreCardSnapshot?: (manifestHash: string) => void;
  readonly onToggleSnapshotLock?: (snapshotId: string, locked: boolean) => void;
  readonly scheduledCheckpointEnabled?: boolean;
  readonly disabled?: boolean;
}

export function SnapshotHistoryPanel({
  snapshots,
  currentSceneId,
  currentSceneText,
  onNamedCheckpoint,
  onCompareSnapshot,
  onRestoreSnapshot,
  onBeforeRestoreBackup,
  retentionPolicy = DEFAULT_SNAPSHOT_RETENTION_POLICY,
  onRetentionPolicyChange,
  onApplyRetentionPolicy,
  onArchiveCardSnapshot,
  cardSnapshotArchives = [],
  onRestoreCardSnapshot,
  onToggleSnapshotLock,
  scheduledCheckpointEnabled,
  disabled = false,
}: SnapshotHistoryPanelProps) {
  const [newLabel, setNewLabel] = useState('');
  const [cardManifestHash, setCardManifestHash] = useState('');
  const [sceneFilter, setSceneFilter] = useState<string>('all');
  const [baselineId, setBaselineId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [diffViewMode, setDiffViewMode] = useState<'split' | 'inline'>('split');
  const [isRetentionExpanded, setIsRetentionExpanded] = useState(false);

  const sceneOptions = [...new Map(snapshots.map((snapshot) => [snapshot.sceneId, snapshot.sceneTitle]))];
  const visibleSnapshots = sortSnapshotsNewestFirst(snapshots).filter(
    (snapshot) => sceneFilter === 'all' || snapshot.sceneId === sceneFilter,
  );

  const baseline = snapshots.find((snapshot) => snapshot.snapshotId === baselineId);
  const target = snapshots.find((snapshot) => snapshot.snapshotId === targetId);
  const leftBody = baseline?.body ?? '';
  const rightBody = target?.body ?? (target === undefined ? currentSceneText ?? '' : '');
  const hasComparison = baseline !== undefined && (target !== undefined || currentSceneText !== undefined);
  const diffParts: readonly ChineseDiffPart[] = hasComparison
    ? diffViewMode === 'inline'
      ? computeChineseDiff(leftBody, rightBody).parts
      : renderSnapshotDiff(leftBody, rightBody, 'split')
    : [];

  const candidateSnapshots = selectSnapshotsForRetention(snapshots, retentionPolicy, Date.now());
  const lockedCount = snapshots.filter((snapshot) => snapshot.isLocked).length;
  const recentCardArchives = recentCardSnapshotHashes(cardSnapshotArchives);
  const normalizedCardManifestHash = normalizeCardManifestHash(cardManifestHash);

  const handleCheckpoint = () => {
    if (currentSceneId === null || newLabel.trim().length === 0) {
      return;
    }
    onNamedCheckpoint(currentSceneId, newLabel.trim());
    setNewLabel('');
  };

  return (
    <section className="history-ui" aria-label="版本快照与对比">
      <div className="history-ui__section">
        <h3>命名打点</h3>
        <div className="history-ui__row">
          <input
            type="text"
            aria-label="快照名称"
            placeholder="例如：第三章定稿前"
            value={newLabel}
            disabled={disabled || currentSceneId === null}
            onChange={(event) => setNewLabel(event.target.value)}
          />
          <button
            type="button"
            disabled={disabled || currentSceneId === null || newLabel.trim().length === 0}
            onClick={handleCheckpoint}
          >
            为当前场景打点
          </button>
        </div>
        <p className="history-ui__meta">
          人工打点、定时、定稿前与 AI 采纳前均会留版本快照；重要快照可锁定防止清理。
          定时打点：{scheduledCheckpointEnabled === true ? '已启用（由主进程调度）' : '未启用（当前由主进程设置控制，界面仅展示状态）'}
        </p>
      </div>

      <div className="history-ui__section">
        <div className="history-ui__row">
          <h3>保留策略与锁定</h3>
          <button
            type="button"
            aria-expanded={isRetentionExpanded}
            onClick={() => setIsRetentionExpanded(!isRetentionExpanded)}
          >
            {isRetentionExpanded ? '收起保留策略' : '展开保留策略'}
          </button>
        </div>
        <p className="history-ui__meta">
          已锁定 <span className="xi-numeric">{lockedCount}</span> 份 · 待清理候选{' '}
          <span className="xi-numeric">{candidateSnapshots.length}</span> 份（每场景上限{' '}
          <span className="xi-numeric">{retentionPolicy.maxCountPerScene}</span> 份，保留{' '}
          <span className="xi-numeric">{retentionPolicy.retainDays}</span> 天）
        </p>
        {isRetentionExpanded && (
          <div className="history-ui__actions">
            <p className="history-ui__meta">
              清理只给出候选快照 ID，绝不静默删除；须由父层确认后调用落盘命令。锁定快照与回退前留档始终保留。
            </p>
            <div className="history-ui__row">
              <label>
                每场景上限
                <input
                  type="number"
                  aria-label="每场景快照上限"
                  min={1}
                  max={200}
                  value={retentionPolicy.maxCountPerScene}
                  disabled={disabled || onRetentionPolicyChange === undefined}
                  onChange={(event) => {
                    const updated = updateRetentionPolicyField(retentionPolicy, 'maxCountPerScene', event.target.value);
                    if (updated !== null) {
                      onRetentionPolicyChange?.(updated);
                    }
                  }}
                />
              </label>
              <label>
                保留天数
                <input
                  type="number"
                  aria-label="快照保留天数"
                  min={1}
                  max={3650}
                  value={retentionPolicy.retainDays}
                  disabled={disabled || onRetentionPolicyChange === undefined}
                  onChange={(event) => {
                    const updated = updateRetentionPolicyField(retentionPolicy, 'retainDays', event.target.value);
                    if (updated !== null) {
                      onRetentionPolicyChange?.(updated);
                    }
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={retentionPolicy.keepLocked}
                  disabled={disabled || onRetentionPolicyChange === undefined}
                  onChange={(event) => onRetentionPolicyChange?.({ ...retentionPolicy, keepLocked: event.target.checked })}
                />
                保护锁定快照
              </label>
            </div>
            <button
              type="button"
              disabled={disabled || onApplyRetentionPolicy === undefined || candidateSnapshots.length === 0}
              onClick={() =>
                onApplyRetentionPolicy?.(candidateSnapshots.map((snapshot) => snapshot.snapshotId))
              }
            >
              {onApplyRetentionPolicy === undefined
                ? '保留策略清理（需接入确认回调）'
                : `按策略清理 ${candidateSnapshots.length} 份候选`}
            </button>
          </div>
        )}
      </div>

      <div className="history-ui__section">
        <h3>设定与大纲卡片快照</h3>
        <p className="history-ui__meta">
          卡片快照归档 characters / settings / outline / annotations / relation_events 目录；回退前强制留档，须人工确认。
        </p>
        <div className="history-ui__row">
          <button
            type="button"
            disabled={disabled || onArchiveCardSnapshot === undefined}
            onClick={() => onArchiveCardSnapshot?.()}
          >
            归档当前卡片状态（归档后可填入回退框）
          </button>
          <label>
            回退清单哈希
            <input
              type="text"
              aria-label="回退清单哈希"
              value={cardManifestHash}
              onChange={(event) => setCardManifestHash(event.target.value.trim())}
              placeholder="64 位十六进制清单哈希，或从下方最近归档填入"
            />
          </label>
          <button
            type="button"
            disabled={disabled || onRestoreCardSnapshot === undefined || normalizedCardManifestHash === null}
            onClick={() => {
              if (normalizedCardManifestHash !== null) {
                onRestoreCardSnapshot?.(normalizedCardManifestHash);
              }
            }}
          >
            回退卡片快照
          </button>
        </div>
        <p className="history-ui__meta">
          最近归档哈希（点击填入回退框，不会自动回退；回退前强制留档的提示保持不变）：
        </p>
        {recentCardArchives.length === 0 ? (
          <p className="history-ui__meta">暂无卡片归档记录，先归档当前卡片状态。</p>
        ) : (
          <ul className="history-ui__list" aria-label="最近卡片归档哈希">
            {recentCardArchives.map((archive, index) => (
              <li className="history-ui__item" key={archive.manifestHash}>
                <div className="history-ui__row">
                  <strong>
                    {index === 0 ? '最近归档' : `归档 #${recentCardArchives.length - index}`}
                  </strong>
                  {archive.fileCount !== undefined && (
                    <span className="history-ui__meta">
                      文件 <span className="xi-numeric">{archive.fileCount}</span>
                    </span>
                  )}
                  {archive.archivedAt !== undefined && (
                    <span className="history-ui__meta">{archive.archivedAt}</span>
                  )}
                  <button
                    type="button"
                    disabled={disabled || onRestoreCardSnapshot === undefined}
                    onClick={() => setCardManifestHash(archive.manifestHash)}
                  >
                    填入回退框
                  </button>
                </div>
                <p className="history-ui__meta">
                  <span className="xi-numeric">{archive.manifestHash}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="history-ui__section">
        <div className="history-ui__row">
          <h3>版本快照（{visibleSnapshots.length}）</h3>
          <select
            aria-label="按场景筛选快照"
            value={sceneFilter}
            onChange={(event) => setSceneFilter(event.target.value)}
          >
            <option value="all">全部场景</option>
            {sceneOptions.map(([sceneId, sceneTitle]) => (
              <option key={sceneId} value={sceneId}>
                {sceneTitle}
              </option>
            ))}
          </select>
        </div>
        {visibleSnapshots.length === 0 ? (
          <p className="history-ui__meta">暂无版本快照</p>
        ) : (
          <ul className="history-ui__list">
            {visibleSnapshots.map((snapshot) => (
              <li
                className={`history-ui__item${targetId === snapshot.snapshotId ? ' history-ui__item--selected' : ''}`}
                key={snapshot.snapshotId}
              >
                <strong>{describeSnapshot(snapshot)}</strong>
                <p className="history-ui__meta">
                  {REASON_LABELS[snapshot.reason]} · {snapshot.createdAt}
                  {snapshot.isLocked ? ' · 已锁定' : ' · 未锁定'}
                </p>
                <div className="history-ui__actions">
                  <button
                    type="button"
                    disabled={disabled || onToggleSnapshotLock === undefined || !isSnapshotLockToggleAllowed(snapshot)}
                    onClick={() => onToggleSnapshotLock?.(snapshot.snapshotId, !snapshot.isLocked)}
                  >
                    {snapshot.isLocked ? '解锁快照' : '锁定快照'}
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setBaselineId(snapshot.snapshotId);
                      setTargetId(null);
                      onCompareSnapshot(snapshot.snapshotId);
                    }}
                  >
                    设为对比基准并加载正文
                  </button>
                  <button
                    type="button"
                    disabled={disabled || baselineId === null}
                    onClick={() => {
                      setTargetId(snapshot.snapshotId);
                      onCompareSnapshot(baselineId ?? '', snapshot.snapshotId);
                    }}
                  >
                    与基准对比
                  </button>
                  <button
                    type="button"
                    disabled={disabled || !restoreRequiresBackup(snapshot)}
                    onClick={() => {
                      onBeforeRestoreBackup?.(snapshot.snapshotId);
                      onRestoreSnapshot(snapshot.snapshotId);
                    }}
                  >
                    回退到此快照
                  </button>
                </div>
                {restoreRequiresBackup(snapshot) && (
                  <p className="history-ui__meta">回退为可撤销事务，执行前先为当前正文另存一份快照。</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="history-ui__section">
        <h3>按场景对比（中文词级 diff）</h3>
        {!hasComparison ? (
          <p className="history-ui__meta">先选一个快照作为对比基准，再选目标快照或与当前正文对比。</p>
        ) : (
          <div className="history-ui__diff">
            <div className="history-ui__actions" role="group" aria-label="对比视图">
              <button
                type="button"
                aria-pressed={diffViewMode === 'split'}
                onClick={() => setDiffViewMode('split')}
              >
                并排显示差异
              </button>
              <button
                type="button"
                aria-pressed={diffViewMode === 'inline'}
                onClick={() => setDiffViewMode('inline')}
              >
                内联全文
              </button>
            </div>
            {diffViewMode === 'split' ? (
              <div className="history-ui__diff-columns">
                <div className="history-ui__diff-panel">
                  <h4>基准：{baseline?.label ?? describeSnapshot(baseline!)}</h4>
                  <p className="history-ui__diff-text">{leftBody}</p>
                </div>
                <div className="history-ui__diff-panel">
                  <h4>目标：{target === undefined ? '当前正文' : describeSnapshot(target)}</h4>
                  <p className="history-ui__diff-text">
                    {diffParts.map((part, index) => (
                      <span
                        key={`${part.kind}-${index}`}
                        className={
                          part.kind === 'added'
                            ? 'history-ui__diff-part--added'
                            : part.kind === 'removed'
                              ? 'history-ui__diff-part--removed'
                              : undefined
                        }
                      >
                        {part.text}
                      </span>
                    ))}
                  </p>
                </div>
              </div>
            ) : (
              <p className="history-ui__diff-text">
                {diffParts.map((part, index) => (
                  <span
                    key={`${part.kind}-${index}`}
                    className={
                      part.kind === 'added'
                        ? 'history-ui__diff-part--added'
                        : part.kind === 'removed'
                          ? 'history-ui__diff-part--removed'
                          : undefined
                    }
                  >
                    {part.text}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
        <p className="history-ui__notice">回退前留档提示：回退之前先保存一份当前正文快照，避免覆盖未打点改动。</p>
      </div>
    </section>
  );
}
