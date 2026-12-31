import { useState } from 'react';
import type { PlotLine, PlotLineKind, PlotLineNode, PlotLineStatus } from '../../core/outline/plot-line';
import type { StructureNode } from '../../core/workspace/project-model';
import {
  PLOT_LINE_KIND_LABELS,
  PLOT_LINE_STATUS_LABELS,
  attachSceneToPlotLineChecked,
  detachSceneFromPlotLineChecked,
  findPlotLinesForScene,
  findSceneIdsForPlotLineKind,
  getScenePathLabel,
  sortPlotLineKeyNodes,
  validatePlotLineDraft,
} from './outline-p1-helpers';
import './outline-ui.css';

export interface PlotLineKeyNodeDraft {
  readonly label: string;
  readonly nodeId: string;
  readonly narrativeOrder: number;
}

export interface PlotLineCreateDraft {
  readonly plotLineId: string;
  readonly kind: PlotLineKind;
  readonly title: string;
  readonly status: PlotLineStatus;
  readonly keyNodes: readonly PlotLineNode[];
  readonly sceneNodeIds: readonly string[];
}

export interface PlotLinePanelProps {
  readonly plotLines: readonly PlotLine[];
  readonly nodes: readonly StructureNode[];
  readonly selectedNodeId?: string | null;
  readonly onCreatePlotLine?: (draft: PlotLineCreateDraft) => void;
  readonly onUpdatePlotLine?: (plotLine: PlotLine) => void;
  readonly onAttachScene?: (plotLineId: string, nodeId: string) => void;
  readonly onDetachScene?: (plotLineId: string, nodeId: string) => void;
  readonly disabled?: boolean;
}

interface KeyNodeFormRow {
  readonly label: string;
  readonly nodeId: string;
  readonly narrativeOrderText: string;
}

function createEmptyKeyNodeRow(nodes: readonly StructureNode[]): KeyNodeFormRow {
  const firstNode = nodes[0];
  return {
    label: '',
    nodeId: firstNode?.nodeId ?? '',
    narrativeOrderText: firstNode === undefined ? '0' : String(firstNode.narrativeOrder),
  };
}

export function PlotLinePanel({
  plotLines,
  nodes,
  selectedNodeId = null,
  onCreatePlotLine,
  onUpdatePlotLine,
  onAttachScene,
  onDetachScene,
  disabled = false,
}: PlotLinePanelProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [kind, setKind] = useState<PlotLineKind>('main');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<PlotLineStatus>('active');
  const [keyNodeRows, setKeyNodeRows] = useState<readonly KeyNodeFormRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedNode = nodes.find((node) => node.nodeId === selectedNodeId) ?? null;
  const attachedPlotLines = findPlotLinesForScene(plotLines, selectedNodeId);
  const mainSceneIds = findSceneIdsForPlotLineKind(plotLines, 'main');
  const subSceneIds = findSceneIdsForPlotLineKind(plotLines, 'sub');

  const resetForm = () => {
    setShowCreateForm(false);
    setKind('main');
    setTitle('');
    setStatus('active');
    setKeyNodeRows([]);
    setFormError(null);
  };

  const submitCreate = () => {
    const parsedKeyNodes: PlotLineNode[] = [];
    for (const row of keyNodeRows) {
      const order = Number(row.narrativeOrderText);
      if (row.label.trim() === '' || row.nodeId === '' || !Number.isInteger(order) || order < 0) {
        setFormError('关键节点需填写名称、锚点场景与非负整数叙事顺序');
        return;
      }
      parsedKeyNodes.push({ label: row.label.trim(), nodeId: row.nodeId, narrativeOrder: order });
    }
    const validated = validatePlotLineDraft({
      plotLineId: '',
      kind,
      title: title.trim(),
      status,
      keyNodes: sortPlotLineKeyNodes(parsedKeyNodes),
      sceneNodeIds: [],
    });
    if (!validated.ok) {
      setFormError(validated.reason);
      return;
    }
    onCreatePlotLine?.({
      plotLineId: validated.plotLine.plotLineId,
      kind: validated.plotLine.kind,
      title: validated.plotLine.title,
      status: validated.plotLine.status,
      keyNodes: validated.plotLine.keyNodes,
      sceneNodeIds: validated.plotLine.sceneNodeIds,
    });
    resetForm();
  };

  const handleAttach = (plotLine: PlotLine, nodeId: string) => {
    if (onAttachScene !== undefined) {
      onAttachScene(plotLine.plotLineId, nodeId);
      setActionError(null);
      return;
    }
    const result = attachSceneToPlotLineChecked(plotLine, nodeId);
    if (!result.ok) {
      setActionError(result.reason);
      return;
    }
    onUpdatePlotLine?.(result.plotLine);
    setActionError(null);
  };

  const handleDetach = (plotLine: PlotLine, nodeId: string) => {
    if (onDetachScene !== undefined) {
      onDetachScene(plotLine.plotLineId, nodeId);
      setActionError(null);
      return;
    }
    const result = detachSceneFromPlotLineChecked(plotLine, nodeId);
    if (!result.ok) {
      setActionError(result.reason);
      return;
    }
    onUpdatePlotLine?.(result.plotLine);
    setActionError(null);
  };

  return (
    <section className="outline-pane" aria-label="情节线管理">
      <header className="outline-pane__header">
        <h3>情节线管理</h3>
        <span className="outline-pane__hint">主线与副线并行，支持场景挂载与反查</span>
      </header>

      <div className="outline-pane__actions">
        <button
          type="button"
          disabled={disabled || onCreatePlotLine === undefined}
          onClick={() => setShowCreateForm((previous) => !previous)}
        >
          {showCreateForm ? '收起新建表单' : '新建情节线'}
        </button>
      </div>

      {(formError !== null || actionError !== null) && (
        <p className="foreshadow-board__warning" role="alert">
          {formError ?? actionError}
        </p>
      )}

      {showCreateForm && (
        <div className="outline-pane__section" aria-label="新建情节线表单">
          <h4>新建情节线</h4>
          <div className="scene-card-editor__fields">
            <div className="scene-card-editor__field">
              <label htmlFor="plot-line-kind">类别</label>
              <select
                id="plot-line-kind"
                value={kind}
                disabled={disabled}
                onChange={(changeEvent) => setKind(changeEvent.target.value as PlotLineKind)}
              >
                <option value="main">主线</option>
                <option value="sub">副线</option>
              </select>
            </div>
            <div className="scene-card-editor__field">
              <label htmlFor="plot-line-status">状态</label>
              <select
                id="plot-line-status"
                value={status}
                disabled={disabled}
                onChange={(changeEvent) => setStatus(changeEvent.target.value as PlotLineStatus)}
              >
                {(Object.keys(PLOT_LINE_STATUS_LABELS) as PlotLineStatus[]).map((statusOption) => (
                  <option key={statusOption} value={statusOption}>
                    {PLOT_LINE_STATUS_LABELS[statusOption]}
                  </option>
                ))}
              </select>
            </div>
            <div className="scene-card-editor__field scene-card-editor__field--wider">
              <label htmlFor="plot-line-title">名称</label>
              <input
                id="plot-line-title"
                type="text"
                value={title}
                disabled={disabled}
                onChange={(changeEvent) => setTitle(changeEvent.target.value)}
              />
            </div>
          </div>

          <div className="outline-pane__section">
            <h4>关键节点</h4>
            {keyNodeRows.map((row, index) => (
              <div className="scene-card-editor__fields" key={`key-node-${index}`}>
                <div className="scene-card-editor__field">
                  <label htmlFor={`plot-line-node-label-${index}`}>节点名称</label>
                  <input
                    id={`plot-line-node-label-${index}`}
                    type="text"
                    value={row.label}
                    disabled={disabled}
                    onChange={(changeEvent) =>
                      setKeyNodeRows((previous) =>
                        previous.map((candidate, rowIndex) =>
                          rowIndex === index ? { ...candidate, label: changeEvent.target.value } : candidate,
                        ),
                      )
                    }
                  />
                </div>
                <div className="scene-card-editor__field">
                  <label htmlFor={`plot-line-node-scene-${index}`}>锚点场景</label>
                  <select
                    id={`plot-line-node-scene-${index}`}
                    value={row.nodeId}
                    disabled={disabled}
                    onChange={(changeEvent) => {
                      const matchedNode = nodes.find((node) => node.nodeId === changeEvent.target.value);
                      setKeyNodeRows((previous) =>
                        previous.map((candidate, rowIndex) =>
                          rowIndex === index
                            ? {
                                ...candidate,
                                nodeId: changeEvent.target.value,
                                narrativeOrderText: matchedNode === undefined
                                  ? candidate.narrativeOrderText
                                  : String(matchedNode.narrativeOrder),
                              }
                            : candidate,
                        ),
                      );
                    }}
                  >
                    {nodes.map((node) => (
                      <option key={node.nodeId} value={node.nodeId}>
                        {node.displayTitle}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="scene-card-editor__field">
                  <label htmlFor={`plot-line-node-order-${index}`} className="xi-numeric">叙事顺序</label>
                  <input
                    id={`plot-line-node-order-${index}`}
                    type="number"
                    min={0}
                    className="xi-numeric"
                    value={row.narrativeOrderText}
                    disabled={disabled}
                    onChange={(changeEvent) =>
                      setKeyNodeRows((previous) =>
                        previous.map((candidate, rowIndex) =>
                          rowIndex === index
                            ? { ...candidate, narrativeOrderText: changeEvent.target.value }
                            : candidate,
                        ),
                      )
                    }
                  />
                </div>
              </div>
            ))}
            <div className="outline-pane__actions">
              <button
                type="button"
                disabled={disabled || nodes.length === 0}
                onClick={() => setKeyNodeRows((previous) => [...previous, createEmptyKeyNodeRow(nodes)])}
              >
                添加关键节点
              </button>
            </div>
          </div>

          <div className="outline-pane__actions">
            <button type="button" disabled={disabled} onClick={submitCreate}>
              保存情节线草稿
            </button>
            <button type="button" disabled={disabled} onClick={resetForm}>
              取消
            </button>
          </div>
        </div>
      )}

      <div className="outline-pane__section" aria-label="场景反查">
        <h4>场景反查</h4>
        <p className="outline-pane__hint">
          {selectedNode === null
            ? '请选中场景以反查所属情节线'
            : `${selectedNode.displayTitle}（${getScenePathLabel(selectedNode)}）：${attachedPlotLines.map((plotLine) => plotLine.title).join('、') || '未挂载'}`}
        </p>
        <p className="outline-pane__hint xi-numeric">
          主线覆盖场景 {mainSceneIds.length} · 副线覆盖场景 {subSceneIds.length}
        </p>
      </div>

      {(['main', 'sub'] as const).map((kindOption) => {
        const groupedPlotLines = plotLines.filter((plotLine) => plotLine.kind === kindOption);
        return (
          <div className="outline-pane__section" key={kindOption}>
            <h4>{PLOT_LINE_KIND_LABELS[kindOption]}（<span className="xi-numeric">{groupedPlotLines.length}</span>）</h4>
            {groupedPlotLines.length === 0 ? (
              <p className="outline-pane__hint">暂无{PLOT_LINE_KIND_LABELS[kindOption]}</p>
            ) : (
              <ul className="foreshadow-board__list">
                {groupedPlotLines.map((plotLine) => (
                  <li className="foreshadow-board__item" key={plotLine.plotLineId}>
                    <p>
                      <strong>{plotLine.title}</strong> · {PLOT_LINE_STATUS_LABELS[plotLine.status]}
                    </p>
                    {plotLine.keyNodes.length > 0 && (
                      <p className="foreshadow-board__meta">
                        关键节点：
                        {sortPlotLineKeyNodes(plotLine.keyNodes).map((keyNode) => (
                          <span className="xi-numeric" key={`${plotLine.plotLineId}-${keyNode.nodeId}-${keyNode.narrativeOrder}`}>
                            {keyNode.label}（{keyNode.narrativeOrder}）
                          </span>
                        ))}
                      </p>
                    )}
                    <p className="foreshadow-board__meta">
                      挂载场景（<span className="xi-numeric">{plotLine.sceneNodeIds.length}</span>）：
                      {plotLine.sceneNodeIds.map((nodeId) => {
                        const matchedNode = nodes.find((node) => node.nodeId === nodeId);
                        return (
                          <span key={`${plotLine.plotLineId}-${nodeId}`}>
                            {matchedNode === undefined ? nodeId : getScenePathLabel(matchedNode)}
                            {!disabled && (onAttachScene !== undefined || onUpdatePlotLine !== undefined) && (
                              <button type="button" onClick={() => handleDetach(plotLine, nodeId)}>
                                卸载
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </p>
                    {!disabled && (onAttachScene !== undefined || onUpdatePlotLine !== undefined) && nodes.length > 0 && (
                      <div className="outline-pane__actions">
                        <select
                          aria-label={`为${plotLine.title}挂载场景`}
                          defaultValue=""
                          onChange={(changeEvent) => {
                            const nodeId = changeEvent.target.value;
                            if (nodeId !== '') {
                              handleAttach(plotLine, nodeId);
                              changeEvent.target.value = '';
                            }
                          }}
                        >
                          <option value="">挂载场景</option>
                          {nodes.map((node) => (
                            <option key={node.nodeId} value={node.nodeId} disabled={plotLine.sceneNodeIds.includes(node.nodeId)}>
                              {node.displayTitle}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {!disabled && onUpdatePlotLine !== undefined && (
                      <div className="outline-pane__actions">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePlotLine({
                              ...plotLine,
                              status: plotLine.status === 'active' ? 'suspended' : 'active',
                            })
                          }
                        >
                          切换状态
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
