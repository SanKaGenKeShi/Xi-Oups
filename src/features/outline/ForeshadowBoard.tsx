import { useState } from 'react';
import {
  ForeshadowEntrySchema,
  type ForeshadowEntry,
  type ForeshadowStatus,
  type ForeshadowType,
  type RecoveryContradiction,
} from '../../core/outline/foreshadow-tracker';
import type { StructureNode } from '../../core/workspace/project-model';
import {
  FORESHADOW_STATUS_LABELS,
  FORESHADOW_TYPE_LABELS,
  buildForeshadowBoardItems,
  findNodeTitleById,
  type ForeshadowBoardItem,
  type ForeshadowSortMode,
} from './outline-helpers';
import './outline-ui.css';

export interface ForeshadowBoardProps {
  readonly entries: readonly ForeshadowEntry[];
  readonly nodes: readonly StructureNode[];
  readonly currentNarrativeOrder: number;
  readonly maxNarrativePositions: number;
  readonly sortMode?: ForeshadowSortMode;
  readonly onSelectAnchorNode?: (nodeId: string) => void;
  readonly onCreateForeshadow?: (entry: ForeshadowEntry) => void;
  readonly onUpdateForeshadow?: (entry: ForeshadowEntry) => void;
  readonly onDeleteForeshadow?: (foreshadowId: string) => void;
  readonly overdueWarnings?: readonly string[];
  readonly contradictionWarnings?: readonly RecoveryContradiction[];
  readonly disabled?: boolean;
}

interface ForeshadowDraft {
  readonly foreshadowId: string;
  readonly type: ForeshadowType;
  readonly description: string;
  readonly plantedNodeId: string;
  readonly plantedNarrativeOrder: number;
  readonly expectedRecoveryNodeId: string;
  readonly expectedRecoveryNarrativeOrder: number | null;
  readonly hasExpectedRecovery: boolean;
  readonly actualRecoveryNodeId: string;
  readonly actualRecoveryNarrativeOrder: number | null;
  readonly hasActualRecovery: boolean;
  readonly recoveryDescription: string;
  readonly status: ForeshadowStatus;
}

function createEmptyDraft(
  foreshadowId: string,
  nodes: readonly StructureNode[],
  defaultOrder: number,
): ForeshadowDraft {
  const firstNodeId = nodes[0]?.nodeId ?? '';
  return {
    foreshadowId,
    type: 'key',
    description: '',
    plantedNodeId: firstNodeId,
    plantedNarrativeOrder: defaultOrder,
    expectedRecoveryNodeId: '',
    expectedRecoveryNarrativeOrder: null,
    hasExpectedRecovery: false,
    actualRecoveryNodeId: '',
    actualRecoveryNarrativeOrder: null,
    hasActualRecovery: false,
    recoveryDescription: '',
    status: 'planted',
  };
}

function createDraftFromEntry(
  entry: ForeshadowEntry,
  nodes: readonly StructureNode[],
): ForeshadowDraft {
  const expectedNode = nodes.find(
    (node) => node.nodeId === entry.expectedRecoveryAt?.nodeId,
  );
  const actualNode = nodes.find(
    (node) => node.nodeId === entry.actualRecoveryAt?.nodeId,
  );
  return {
    foreshadowId: entry.foreshadowId,
    type: entry.type,
    description: entry.description,
    plantedNodeId: entry.plantedAt.nodeId,
    plantedNarrativeOrder: entry.plantedAt.narrativeOrder,
    expectedRecoveryNodeId: expectedNode?.nodeId ?? '',
    expectedRecoveryNarrativeOrder: entry.expectedRecoveryAt?.narrativeOrder ?? null,
    hasExpectedRecovery: entry.expectedRecoveryAt !== null,
    actualRecoveryNodeId: actualNode?.nodeId ?? '',
    actualRecoveryNarrativeOrder: entry.actualRecoveryAt?.narrativeOrder ?? null,
    hasActualRecovery: entry.actualRecoveryAt !== null,
    recoveryDescription: entry.recoveryDescription,
    status: entry.status,
  };
}

function buildEntryFromDraft(
  draft: ForeshadowDraft,
  nodes: readonly StructureNode[],
): ForeshadowEntry | null {
  const plantedNode = nodes.find((node) => node.nodeId === draft.plantedNodeId);
  if (!plantedNode) {
    return null;
  }
  const expectedNode =
    draft.hasExpectedRecovery && draft.expectedRecoveryNodeId !== ''
      ? nodes.find((node) => node.nodeId === draft.expectedRecoveryNodeId)
      : undefined;
  const actualNode =
    draft.hasActualRecovery && draft.actualRecoveryNodeId !== ''
      ? nodes.find((node) => node.nodeId === draft.actualRecoveryNodeId)
      : undefined;
  if (
    (draft.hasExpectedRecovery && expectedNode === undefined) ||
    (draft.hasActualRecovery && actualNode === undefined)
  ) {
    return null;
  }

  const candidate = {
    foreshadowId: draft.foreshadowId,
    type: draft.type,
    description: draft.description,
    plantedAt: {
      nodeId: plantedNode.nodeId,
      narrativeOrder: draft.plantedNarrativeOrder,
    },
    expectedRecoveryAt:
      expectedNode !== undefined
        ? {
            nodeId: expectedNode.nodeId,
            narrativeOrder: draft.expectedRecoveryNarrativeOrder ?? expectedNode.narrativeOrder,
          }
        : null,
    actualRecoveryAt:
      actualNode !== undefined
        ? {
            nodeId: actualNode.nodeId,
            narrativeOrder: draft.actualRecoveryNarrativeOrder ?? actualNode.narrativeOrder,
          }
        : null,
    recoveryDescription: draft.recoveryDescription,
    status: draft.status,
  };
  const parsed = ForeshadowEntrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function ForeshadowBoard({
  entries,
  nodes,
  currentNarrativeOrder,
  maxNarrativePositions,
  sortMode = 'planted',
  onSelectAnchorNode,
  onCreateForeshadow,
  onUpdateForeshadow,
  onDeleteForeshadow,
  overdueWarnings,
  contradictionWarnings,
  disabled = false,
}: ForeshadowBoardProps) {
  const [activeSortMode, setActiveSortMode] = useState<ForeshadowSortMode>(sortMode);
  const [statusFilter, setStatusFilter] = useState<ForeshadowEntry['status'] | 'all'>('all');
  const [draft, setDraft] = useState<ForeshadowDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const items = buildForeshadowBoardItems(
    entries,
    currentNarrativeOrder,
    maxNarrativePositions,
    activeSortMode,
    statusFilter,
  );
  const unresolvedItems = items.filter((item) => item.entry.actualRecoveryAt === null && item.entry.status !== 'abandoned');
  const overdueItems = items.filter((item) => item.isOverdue);
  const detectedContradictions = contradictionWarnings ?? [];
  const contradictionsByForeshadowId = new Map<string, readonly RecoveryContradiction[]>();
  for (const contradiction of detectedContradictions) {
    const existing = contradictionsByForeshadowId.get(contradiction.foreshadowId) ?? [];
    contradictionsByForeshadowId.set(contradiction.foreshadowId, [...existing, contradiction]);
  }

  const renderAnchorButton = (nodeId: string, label: string, narrativeOrder: number) => (
    <button
      type="button"
      className="xi-numeric"
      disabled={disabled || onSelectAnchorNode === undefined}
      onClick={() => onSelectAnchorNode?.(nodeId)}
      title={`叙事顺序 ${narrativeOrder}`}
    >
      {label}（叙事顺序 <span className="xi-numeric">{narrativeOrder}</span>）
    </button>
  );

  const renderContradictions = (foreshadowId: string) =>
    (contradictionsByForeshadowId.get(foreshadowId) ?? []).map((contradiction) => (
      <p
        className="foreshadow-board__warning"
        key={`${foreshadowId}-${contradiction.kind}`}
        role="alert"
      >
        矛盾告警：{contradiction.reason}
      </p>
    ));

  const renderItem = (item: ForeshadowBoardItem, view: 'planted' | 'recovery') => {
    const { entry } = item;
    return (
      <li className="foreshadow-board__item" key={`${view}-${entry.foreshadowId}`}>
        <p>{entry.description}</p>
        <p className="foreshadow-board__meta">
          <span>{FORESHADOW_TYPE_LABELS[entry.type]}</span>
          <span>{FORESHADOW_STATUS_LABELS[entry.status]}</span>
          {item.elapsedNarrativePositions > 0 && (
            <span>
              已悬置 <span className="xi-numeric">{item.elapsedNarrativePositions}</span> 个叙事位置
            </span>
          )}
        </p>
        <p className="foreshadow-board__meta">
          {renderAnchorButton(
            entry.plantedAt.nodeId,
            `埋设点：${findNodeTitleById(nodes, entry.plantedAt.nodeId)}`,
            entry.plantedAt.narrativeOrder,
          )}
          {entry.expectedRecoveryAt !== null &&
            renderAnchorButton(
              entry.expectedRecoveryAt.nodeId,
              `预期回收：${findNodeTitleById(nodes, entry.expectedRecoveryAt.nodeId)}`,
              entry.expectedRecoveryAt.narrativeOrder,
            )}
          {entry.actualRecoveryAt !== null &&
            renderAnchorButton(
              entry.actualRecoveryAt.nodeId,
              `实际回收：${findNodeTitleById(nodes, entry.actualRecoveryAt.nodeId)}`,
              entry.actualRecoveryAt.narrativeOrder,
            )}
        </p>
        {entry.recoveryDescription !== '' && (
          <p className="outline-pane__hint">回收说明：{entry.recoveryDescription}</p>
        )}
        {item.isOverdue && (
          <p className="foreshadow-board__warning" role="alert">
            超期告警：已超出预期回收点或 <span className="xi-numeric">{maxNarrativePositions}</span> 个叙事位置
            {item.overdueByNarrativePositions > 0
              ? `（超出 ${item.overdueByNarrativePositions} 个叙事位置）`
              : ''}
          </p>
        )}
        {renderContradictions(entry.foreshadowId)}
        {(onUpdateForeshadow !== undefined || onDeleteForeshadow !== undefined) && !disabled && (
          <div className="outline-pane__actions">
            {onUpdateForeshadow !== undefined && (
              <button type="button" onClick={() => {
                setDraft(createDraftFromEntry(entry, nodes));
                setDraftError(null);
              }}>
                编辑伏笔
              </button>
            )}
            {onDeleteForeshadow !== undefined && (
              <button type="button" onClick={() => onDeleteForeshadow(entry.foreshadowId)}>
                删除伏笔
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  const renderNodeSelect = (
    label: string,
    selectId: string,
    selectedNodeId: string,
    onSelectNodeId: (nodeId: string) => void,
    includeEmpty = false,
  ) => (
    <div className="scene-card-editor__field">
      <label htmlFor={selectId}>{label}</label>
      <select
        id={selectId}
        value={selectedNodeId}
        disabled={disabled}
        onChange={(changeEvent) => onSelectNodeId(changeEvent.target.value)}
      >
        {includeEmpty && <option value="">未指定</option>}
        {nodes.map((node) => (
          <option key={node.nodeId} value={node.nodeId}>
            {node.displayTitle}
          </option>
        ))}
      </select>
    </div>
  );

  const submitDraft = () => {
    if (draft === null) {
      return;
    }
    const entry = buildEntryFromDraft(draft, nodes);
    if (entry === null) {
      setDraftError('请填写非空描述并选择有效的场景锚点');
      return;
    }
    const exists = entries.some((candidate) => candidate.foreshadowId === entry.foreshadowId);
    if (exists) {
      onUpdateForeshadow?.(entry);
    } else {
      onCreateForeshadow?.(entry);
    }
    setDraft(null);
    setDraftError(null);
  };

  const plantedItems = [...items].sort(
    (left, right) =>
      left.entry.plantedAt.narrativeOrder - right.entry.plantedAt.narrativeOrder ||
      left.entry.foreshadowId.localeCompare(right.entry.foreshadowId),
  );
  const recoveryItems = [...items].sort((left, right) => {
    const leftOrder = left.entry.actualRecoveryAt?.narrativeOrder ?? left.entry.expectedRecoveryAt?.narrativeOrder ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = right.entry.actualRecoveryAt?.narrativeOrder ?? right.entry.expectedRecoveryAt?.narrativeOrder ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.entry.foreshadowId.localeCompare(right.entry.foreshadowId);
  });

  return (
    <section className="outline-pane foreshadow-board" aria-label="伏笔追踪">
      <header className="outline-pane__header">
        <h3>伏笔追踪</h3>
        <span className="outline-pane__hint">埋设点与回收点双向关联</span>
      </header>

      <div className="foreshadow-board__toolbar">
        <label>
          排序
          <select
            value={activeSortMode}
            disabled={disabled}
            onChange={(changeEvent) => setActiveSortMode(changeEvent.target.value as ForeshadowSortMode)}
          >
            <option value="planted">按埋设点</option>
            <option value="recovery">按回收点</option>
          </select>
        </label>
        <label>
          状态
          <select
            value={statusFilter}
            disabled={disabled}
            onChange={(changeEvent) =>
              setStatusFilter(changeEvent.target.value as ForeshadowEntry['status'] | 'all')
            }
          >
            <option value="all">全部</option>
            <option value="planted">已埋设</option>
            <option value="recovered">已回收</option>
            <option value="abandoned">已废弃</option>
          </select>
        </label>
        <span className="outline-pane__hint xi-numeric">
          未回收 {unresolvedItems.length} · 超期 {overdueItems.length}
        </span>
        {onCreateForeshadow !== undefined && !disabled && draft === null && (
          <button
            type="button"
            onClick={() => {
              setDraft(createEmptyDraft('', nodes, currentNarrativeOrder));
              setDraftError(null);
            }}
          >
            新建伏笔
          </button>
        )}
      </div>

      {draft !== null && (
        <div className="outline-pane__section" aria-label="伏笔编辑表单">
          <h4>{entries.some((candidate) => candidate.foreshadowId === draft.foreshadowId) ? '编辑伏笔' : '新建伏笔'}</h4>
          {draftError !== null && <p className="foreshadow-board__warning" role="alert">{draftError}</p>}
          <div className="scene-card-editor__fields">
            <div className="scene-card-editor__field scene-card-editor__field--wider">
              <label htmlFor="foreshadow-draft-description">描述</label>
              <input
                id="foreshadow-draft-description"
                type="text"
                value={draft.description}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setDraft({ ...draft, description: changeEvent.target.value })
                }
              />
            </div>
            <div className="scene-card-editor__field">
              <label htmlFor="foreshadow-draft-type">类型</label>
              <select
                id="foreshadow-draft-type"
                value={draft.type}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setDraft({ ...draft, type: changeEvent.target.value as ForeshadowType })
                }
              >
                {(Object.keys(FORESHADOW_TYPE_LABELS) as ForeshadowType[]).map((type) => (
                  <option key={type} value={type}>
                    {FORESHADOW_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
            <div className="scene-card-editor__field">
              <label htmlFor="foreshadow-draft-status">状态</label>
              <select
                id="foreshadow-draft-status"
                value={draft.status}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setDraft({ ...draft, status: changeEvent.target.value as ForeshadowStatus })
                }
              >
                {(Object.keys(FORESHADOW_STATUS_LABELS) as ForeshadowStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {FORESHADOW_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>
            {renderNodeSelect('埋设点场景', 'foreshadow-draft-planted', draft.plantedNodeId, (nodeId) => {
              const matchedNode = nodes.find((node) => node.nodeId === nodeId);
              setDraft({
                ...draft,
                plantedNodeId: nodeId,
                plantedNarrativeOrder: matchedNode?.narrativeOrder ?? draft.plantedNarrativeOrder,
              });
            })}
            <div className="scene-card-editor__field">
              <label htmlFor="foreshadow-draft-planted-order" className="xi-numeric">埋设点叙事顺序</label>
              <input
                id="foreshadow-draft-planted-order"
                type="number"
                min={0}
                className="xi-numeric"
                value={draft.plantedNarrativeOrder}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setDraft({
                    ...draft,
                    plantedNarrativeOrder: Math.max(0, Number(changeEvent.target.value)),
                  })
                }
              />
            </div>
            <div className="scene-card-editor__field">
              <label>
                <input
                  type="checkbox"
                  checked={draft.hasExpectedRecovery}
                  disabled={disabled}
                  onChange={(changeEvent) =>
                    setDraft({ ...draft, hasExpectedRecovery: changeEvent.target.checked })
                  }
                />
                设置预期回收点
              </label>
            </div>
            {draft.hasExpectedRecovery && (
              <>
                {renderNodeSelect('预期回收场景', 'foreshadow-draft-expected', draft.expectedRecoveryNodeId, (nodeId) => {
                  const matchedNode = nodes.find((node) => node.nodeId === nodeId);
                  setDraft({
                    ...draft,
                    expectedRecoveryNodeId: nodeId,
                    expectedRecoveryNarrativeOrder: matchedNode?.narrativeOrder ?? draft.expectedRecoveryNarrativeOrder,
                  });
                }, true)}
                <div className="scene-card-editor__field">
                  <label htmlFor="foreshadow-draft-expected-order" className="xi-numeric">预期回收叙事顺序</label>
                  <input
                    id="foreshadow-draft-expected-order"
                    type="number"
                    min={0}
                    className="xi-numeric"
                    value={draft.expectedRecoveryNarrativeOrder ?? ''}
                    disabled={disabled}
                    onChange={(changeEvent) =>
                      setDraft({
                        ...draft,
                        expectedRecoveryNarrativeOrder:
                          changeEvent.target.value === ''
                            ? null
                            : Math.max(0, Number(changeEvent.target.value)),
                      })
                    }
                  />
                </div>
              </>
            )}
            <div className="scene-card-editor__field">
              <label>
                <input
                  type="checkbox"
                  checked={draft.hasActualRecovery}
                  disabled={disabled}
                  onChange={(changeEvent) =>
                    setDraft({ ...draft, hasActualRecovery: changeEvent.target.checked })
                  }
                />
                设置实际回收点
              </label>
            </div>
            {draft.hasActualRecovery && (
              <>
                {renderNodeSelect('实际回收场景', 'foreshadow-draft-actual', draft.actualRecoveryNodeId, (nodeId) => {
                  const matchedNode = nodes.find((node) => node.nodeId === nodeId);
                  setDraft({
                    ...draft,
                    actualRecoveryNodeId: nodeId,
                    actualRecoveryNarrativeOrder: matchedNode?.narrativeOrder ?? draft.actualRecoveryNarrativeOrder,
                  });
                }, true)}
                <div className="scene-card-editor__field">
                  <label htmlFor="foreshadow-draft-actual-order" className="xi-numeric">实际回收叙事顺序</label>
                  <input
                    id="foreshadow-draft-actual-order"
                    type="number"
                    min={0}
                    className="xi-numeric"
                    value={draft.actualRecoveryNarrativeOrder ?? ''}
                    disabled={disabled}
                    onChange={(changeEvent) =>
                      setDraft({
                        ...draft,
                        actualRecoveryNarrativeOrder:
                          changeEvent.target.value === ''
                            ? null
                            : Math.max(0, Number(changeEvent.target.value)),
                      })
                    }
                  />
                </div>
              </>
            )}
            <div className="scene-card-editor__field scene-card-editor__field--wider">
              <label htmlFor="foreshadow-draft-recovery-description">回收说明</label>
              <textarea
                id="foreshadow-draft-recovery-description"
                value={draft.recoveryDescription}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setDraft({ ...draft, recoveryDescription: changeEvent.target.value })
                }
              />
            </div>
          </div>
          <div className="outline-pane__actions">
            <button type="button" disabled={disabled} onClick={submitDraft}>
              保存伏笔
            </button>
            <button type="button" disabled={disabled} onClick={() => setDraft(null)}>
              取消
            </button>
          </div>
        </div>
      )}

      {overdueWarnings !== undefined && overdueWarnings.length > 0 && (
        <div className="outline-pane__section" aria-label="超期告警">
          <h4>超期告警（<span className="xi-numeric">{overdueWarnings.length}</span>）</h4>
          <ul className="foreshadow-board__list">
            {overdueWarnings.map((warning) => (
              <li className="foreshadow-board__warning" key={warning}>
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}
      {overdueWarnings === undefined && overdueItems.length > 0 && (
        <div className="outline-pane__section" aria-label="超期告警">
          <h4>超期告警（<span className="xi-numeric">{overdueItems.length}</span>）</h4>
          <ul className="foreshadow-board__list">
            {overdueItems.map((item) => (
              <li className="foreshadow-board__warning" key={`overdue-${item.entry.foreshadowId}`}>
                {item.entry.description}：已超出 <span className="xi-numeric">{item.overdueByNarrativePositions}</span> 个叙事位置
              </li>
            ))}
          </ul>
        </div>
      )}

      {detectedContradictions.length > 0 && (
        <div className="outline-pane__section" aria-label="矛盾告警">
          <h4>矛盾告警（<span className="xi-numeric">{detectedContradictions.length}</span>）</h4>
          <ul className="foreshadow-board__list">
            {detectedContradictions.map((contradiction) => (
              <li className="foreshadow-board__warning" key={`contradiction-${contradiction.foreshadowId}-${contradiction.kind}`}>
                矛盾告警：{contradiction.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="outline-pane__section">
        <h4>未回收清单（<span className="xi-numeric">{unresolvedItems.length}</span>）</h4>
        {unresolvedItems.length === 0 ? (
          <p className="outline-pane__hint">暂无未回收伏笔</p>
        ) : (
          <ul className="foreshadow-board__list">
            {unresolvedItems.map((item) => (
              <li className="foreshadow-board__item" key={`unresolved-${item.entry.foreshadowId}`}>
                <p>{item.entry.description}</p>
                <p className="foreshadow-board__meta">
                  <span>{FORESHADOW_TYPE_LABELS[item.entry.type]}</span>
                  <span>
                    埋设点：{findNodeTitleById(nodes, item.entry.plantedAt.nodeId)}（叙事顺序{' '}
                    <span className="xi-numeric">{item.entry.plantedAt.narrativeOrder}</span>）
                  </span>
                  {item.entry.expectedRecoveryAt !== null && (
                    <span>
                      预期回收：叙事顺序 <span className="xi-numeric">{item.entry.expectedRecoveryAt.narrativeOrder}</span>
                    </span>
                  )}
                  {item.isOverdue && <span className="foreshadow-board__warning">超期</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="foreshadow-board__columns">
        <div className="foreshadow-board__column">
          <h4>埋设点视图（<span className="xi-numeric">{plantedItems.length}</span>）</h4>
          {plantedItems.length === 0 ? (
            <p className="outline-pane__hint">暂无伏笔</p>
          ) : (
            <ul className="foreshadow-board__list">
              {plantedItems.map((item) => renderItem(item, 'planted'))}
            </ul>
          )}
        </div>
        <div className="foreshadow-board__column">
          <h4>回收点视图（<span className="xi-numeric">{recoveryItems.length}</span>）</h4>
          {recoveryItems.length === 0 ? (
            <p className="outline-pane__hint">暂无伏笔</p>
          ) : (
            <ul className="foreshadow-board__list">
              {recoveryItems.map((item) => renderItem(item, 'recovery'))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
