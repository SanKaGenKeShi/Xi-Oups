import { useMemo, useState } from 'react';
import {
  buildCallSheet,
  buildCallSheetPrintPreview,
  buildDialogueStats,
  buildSceneList,
  buildStoryboardPrintPreview,
  formatNodeStatusLabel,
} from '../../core/export/production-outputs';
import type {
  ProductionOptions,
  ProductionSceneMeta,
  SceneListRow,
} from '../../core/export/production-outputs';
import type { ExportManuscript } from '../../core/export/export-options';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import '../editor/feature-ui.css';

export type ProductionOutputTab = 'scene-list' | 'dialogue-stats' | 'call-sheet' | 'storyboard';
export type CallSheetPreviewFormat = 'plainText' | 'printableHtml' | 'pdfPrintPreview';
export { PRINT_PREVIEW_HINT };
export const PRINT_PREVIEW_ACTIONS = {
  saveHtml: '保存 HTML 载荷',
  openSystemPrint: '打开系统打印对话框',
  saveHtmlAction: 'save-printable-html',
  printHtmlAction: 'print-printable-html',
} as const;

export interface ProductionOutputsPanelProps {
  readonly manuscript?: ExportManuscript;
  readonly preset?: FormatPreset;
  readonly options?: ProductionOptions;
  readonly onExportPlainText?: (fileName: string, content: string) => void;
  readonly onExportPrintableHtml?: (fileName: string, content: string) => void;
  readonly onCallSheetShootDayChange?: (sceneId: string, shootDay: string) => void;
  readonly onSavePrintableHtml?: (html: string) => void;
  readonly onPrintPrintableHtml?: (html: string) => void;
  readonly initialTab?: ProductionOutputTab;
  readonly initialPayloadFormat?: CallSheetPreviewFormat;
}

const OUTPUT_TABS: ReadonlyArray<{ id: ProductionOutputTab; label: string; scope: string }> = [
  { id: 'scene-list', label: '场景清单', scope: 'F6.6' },
  { id: 'dialogue-stats', label: '台词统计', scope: 'F6.6 / F6.7' },
  { id: 'call-sheet', label: '拍摄通告单', scope: 'F6.5 / F6.6' },
  { id: 'storyboard', label: '分镜表', scope: 'F6.5 / F6.6' },
];

const UNSCHEDULED_SHOOT_DAY = '待排期';
const PRINT_PREVIEW_HINT = '系统打印对话框可手动另存为 PDF，不生成 PDF 二进制；保存 HTML 载荷仅写 HTML，不写真源。';

function sceneKeyFromMeta(
  meta: Readonly<Record<string, ProductionSceneMeta>>,
  sceneId: string,
  title: string,
  relativePath: string | undefined,
  narrativeOrder: number,
): string {
  return [sceneId, `scene:${narrativeOrder}`, String(narrativeOrder), title, relativePath ?? '']
    .find((candidate) => Object.hasOwn(meta, candidate)) ?? sceneId;
}

function withShootDayOverrides(
  options: ProductionOptions | undefined,
  overrides: Readonly<Record<string, string>>,
): ProductionOptions | undefined {
  if (Object.keys(overrides).length === 0) {
    return options;
  }
  const sceneMeta = { ...(options?.sceneMeta ?? {}) };
  for (const [sceneKey, shootDay] of Object.entries(overrides)) {
    sceneMeta[sceneKey] = { ...sceneMeta[sceneKey], shootDay };
  }
  return { ...options, sceneMeta };
}

/** 制片输出均为只读预览；落盘由父层回调执行，绝不直接写正文真源或伪造 PDF。 */
export function ProductionOutputsPanel({
  manuscript,
  preset,
  options,
  onExportPlainText,
  onExportPrintableHtml,
  onCallSheetShootDayChange,
  onSavePrintableHtml,
  onPrintPrintableHtml,
  initialTab = 'scene-list',
  initialPayloadFormat = 'plainText',
}: ProductionOutputsPanelProps) {
  const [activeTab, setActiveTab] = useState<ProductionOutputTab>(initialTab);
  const [payloadFormat, setPayloadFormat] = useState<CallSheetPreviewFormat>(initialPayloadFormat);
  const [shootDayOverrides, setShootDayOverrides] = useState<Readonly<Record<string, string>>>({});

  const effectiveOptions = useMemo(
    () => withShootDayOverrides(options, shootDayOverrides),
    [options, shootDayOverrides],
  );
  const sceneList = useMemo(
    () => (manuscript !== undefined && preset !== undefined
      ? buildSceneList(manuscript, preset, effectiveOptions === undefined ? {} : effectiveOptions)
      : null),
    [manuscript, preset, effectiveOptions],
  );
  const dialogueStats = useMemo(
    () => (manuscript !== undefined && preset !== undefined
      ? buildDialogueStats(manuscript, preset, effectiveOptions === undefined ? {} : effectiveOptions)
      : null),
    [manuscript, preset, effectiveOptions],
  );
  const callSheet = useMemo(
    () => (manuscript !== undefined && preset !== undefined
      ? buildCallSheet(manuscript, preset, effectiveOptions === undefined ? {} : effectiveOptions)
      : null),
    [manuscript, preset, effectiveOptions],
  );
  const pdfPrintPreview = useMemo(
    () => (manuscript !== undefined && preset !== undefined && activeTab === 'call-sheet' && payloadFormat === 'pdfPrintPreview'
      ? buildCallSheetPrintPreview(manuscript, preset, effectiveOptions ?? {})
      : null),
    [manuscript, preset, effectiveOptions, activeTab, payloadFormat],
  );
  const storyboardPreview = useMemo(
    () => (manuscript !== undefined && preset !== undefined && activeTab === 'storyboard'
      ? buildStoryboardPrintPreview(manuscript, preset, effectiveOptions ?? {})
      : null),
    [manuscript, preset, effectiveOptions, activeTab],
  );

  const sceneMeta = options?.sceneMeta ?? {};
  const resolveSceneKey = (row: SceneListRow): string =>
    sceneKeyFromMeta(
      sceneMeta,
      row.sceneId,
      row.sceneTitle,
      sceneMeta[row.sceneId]?.sceneId === row.sceneId ? undefined : row.sceneId,
      row.narrativeOrder,
    );
  const handleShootDayChange = (row: SceneListRow, value: string): void => {
    const sceneKey = resolveSceneKey(row);
    const shootDay = value.trim().length > 0 ? value.trim() : UNSCHEDULED_SHOOT_DAY;
    setShootDayOverrides((previous) => ({ ...previous, [sceneKey]: shootDay }));
    onCallSheetShootDayChange?.(row.sceneId, shootDay);
  };

  const activePayload =
    activeTab === 'call-sheet' && callSheet !== null
      ? payloadFormat === 'pdfPrintPreview'
        ? pdfPrintPreview?.html ?? null
        : callSheet[payloadFormat]
      : activeTab === 'scene-list' && sceneList !== null
        ? [
            `场景清单：${sceneList.rows.length} 场`,
            ...sceneList.rows.map((row) =>
              `${row.narrativeOrder}. ${row.heading}｜视点：${row.viewpoint}｜状态：${formatNodeStatusLabel(row.status)}｜${row.estimatedPages.toFixed(2)} 页 / ${row.estimatedMinutes.toFixed(1)} 分钟`,
            ),
          ].join('\n') + '\n'
        : activeTab === 'dialogue-stats' && dialogueStats !== null
          ? [
              `台词统计：${dialogueStats.totalDialogueLines} 行 / ${dialogueStats.totalDialogueCharacters} 字`,
              ...dialogueStats.rows.map((row) =>
                `${row.characterName}｜${row.dialogueLines} 行｜${row.dialogueCharacters} 字`,
              ),
            ].join('\n') + '\n'
          : null;

  const canExportPlainText = onExportPlainText !== undefined && activePayload !== null;
  const canExportPrintableHtml =
    onExportPrintableHtml !== undefined &&
    activePayload !== null &&
    (activeTab === 'call-sheet' &&
      (payloadFormat === 'printableHtml' || payloadFormat === 'pdfPrintPreview') ||
      activeTab === 'storyboard');

  return (
    <section className="xi-feature-panel" aria-label="制片输出">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">制片输出</h2>
        <p className="xi-feature-panel__scope">F6.6 场景清单 / 台词统计 / 拍摄通告单 / 分镜表</p>
      </header>

      <div className="xi-feature-toolbar" role="tablist" aria-label="制片输出类型">
        {OUTPUT_TABS.map((tab) => (
          <button
            key={tab.id}
            className={`xi-feature-button${activeTab === tab.id ? ' xi-feature-button--active' : ''}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {manuscript === undefined || preset === undefined ? (
        <p className="xi-feature-note">传入书稿与格式预设后生成只读制片预览；不写真源、不伪造 PDF。</p>
      ) : (
        <>
          {activeTab === 'scene-list' && sceneList !== null && (
            <section className="xi-feature-section" aria-label="场景清单预览">
              <div className="xi-feature-toolbar">
                <h3 className="xi-feature-section__title">场景清单</h3>
                <span className="xi-feature-badge xi-numeric">{sceneList.rows.length} 场</span>
                <span className="xi-feature-badge xi-numeric">
                  {sceneList.totalPages.toFixed(2)} 页 / {(sceneList.totalSeconds / 60).toFixed(1)} 分钟
                </span>
              </div>
              {sceneList.rows.length === 0 ? (
                <p className="xi-feature-section__hint">暂无场景数据。</p>
              ) : (
                <table className="xi-feature-table">
                  <thead>
                    <tr>
                      <th>叙事顺序</th>
                      <th>场景标题</th>
                      <th>视点</th>
                      <th>状态</th>
                      <th>页数</th>
                      <th>时长（分钟）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sceneList.rows.map((row) => (
                      <tr key={row.sceneId}>
                        <td className="xi-numeric">{row.narrativeOrder}</td>
                        <td>{row.heading}</td>
                        <td>{row.viewpoint}</td>
                        <td>{formatNodeStatusLabel(row.status)}</td>
                        <td className="xi-numeric">{row.estimatedPages.toFixed(2)}</td>
                        <td className="xi-numeric">{row.estimatedMinutes.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {activeTab === 'dialogue-stats' && dialogueStats !== null && (
            <section className="xi-feature-section" aria-label="台词统计预览">
              <div className="xi-feature-toolbar">
                <h3 className="xi-feature-section__title">台词统计</h3>
                <span className="xi-feature-badge xi-numeric">
                  {dialogueStats.totalDialogueLines} 行
                </span>
                <span className="xi-feature-badge xi-numeric">
                  {dialogueStats.totalDialogueCharacters} 字
                </span>
              </div>
              {dialogueStats.rows.length === 0 ? (
                <p className="xi-feature-section__hint">暂无台词数据。</p>
              ) : (
                <table className="xi-feature-table">
                  <thead>
                    <tr>
                      <th>角色</th>
                      <th>台词行数</th>
                      <th>台词字数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dialogueStats.rows.map((row) => (
                      <tr key={row.characterName}>
                        <td>{row.characterName}</td>
                        <td className="xi-numeric">{row.dialogueLines}</td>
                        <td className="xi-numeric">{row.dialogueCharacters}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {activeTab === 'call-sheet' && callSheet !== null && (
            <section className="xi-feature-section" aria-label="拍摄通告单预览">
              <div className="xi-feature-toolbar">
                <h3 className="xi-feature-section__title">拍摄通告单</h3>
                <span className="xi-feature-badge xi-numeric">{callSheet.groups.length} 个拍摄日</span>
                <label htmlFor="xi-production-payload-format">预览载荷</label>
                <select
                  id="xi-production-payload-format"
                  className="xi-feature-select"
                  value={payloadFormat}
                  onChange={(event) =>
                    setPayloadFormat(event.target.value as CallSheetPreviewFormat)
                  }
                >
                  <option value="plainText">纯文本</option>
                  <option value="printableHtml">可打印 HTML</option>
                  <option value="pdfPrintPreview">标准 PDF 打印预览</option>
                </select>
              </div>
              {callSheet.groups.length === 0 ? (
                <p className="xi-feature-section__hint">暂无可排期场景。</p>
              ) : (
                <div className="xi-feature-grid">
                  {callSheet.groups.map((group) => (
                    <section key={group.shootDay} aria-label={`拍摄日 ${group.shootDay}`}>
                      <h4 className="xi-feature-section__title">
                        {group.shootDay} · {group.scenes.length} 场 ·{' '}
                        <span className="xi-numeric">
                          {group.estimatedPages.toFixed(2)} 页 / {(group.estimatedSeconds / 60).toFixed(1)} 分钟
                        </span>
                      </h4>
                      <table className="xi-feature-table">
                        <thead>
                          <tr>
                            <th>叙事顺序</th>
                            <th>场景标题</th>
                            <th>拍摄日（预览）</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.scenes.map((row) => (
                            <tr key={row.sceneId}>
                              <td className="xi-numeric">{row.narrativeOrder}</td>
                              <td>{row.heading}</td>
                              <td>
                                <input
                                  className="xi-feature-input"
                                  type="text"
                                  aria-label={`${row.heading} 拍摄日`}
                                  value={shootDayOverrides[resolveSceneKey(row)] ?? group.shootDay}
                                  onChange={(event) => handleShootDayChange(row, event.target.value)}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  ))}
                </div>
              )}
              <p className="xi-feature-section__hint">
                拍摄日编辑仅影响当前预览；要写回排期需上层接入 onCallSheetShootDayChange，正文真源不受影响。
              </p>
              {pdfPrintPreview !== null && (
                <div className="xi-feature-actions" aria-label="标准 PDF 打印就绪信息">
                  <span className="xi-feature-badge">
                    {`A4 · ${pdfPrintPreview.callContract.pageSettings.marginMm.top}mm/${pdfPrintPreview.callContract.pageSettings.marginMm.right}mm/${pdfPrintPreview.callContract.pageSettings.marginMm.bottom}mm/${pdfPrintPreview.callContract.pageSettings.marginMm.left}mm`}
                  </span>
                  <span className="xi-feature-badge">
                    {`${pdfPrintPreview.callContract.commandName} · ${pdfPrintPreview.callContract.deliveryMode}`}
                  </span>
                  {onSavePrintableHtml !== undefined && (
                    <button
                      className="xi-feature-button"
                      type="button"
                      data-action={PRINT_PREVIEW_ACTIONS.saveHtmlAction}
                      onClick={() => onSavePrintableHtml(pdfPrintPreview.callContract.htmlDocument)}
                    >
                      {PRINT_PREVIEW_ACTIONS.saveHtml}
                    </button>
                  )}
                  {onPrintPrintableHtml !== undefined && (
                    <button
                      className="xi-feature-button xi-feature-button--active"
                      type="button"
                      data-action={PRINT_PREVIEW_ACTIONS.printHtmlAction}
                      onClick={() => onPrintPrintableHtml(pdfPrintPreview.callContract.htmlDocument)}
                    >
                      {PRINT_PREVIEW_ACTIONS.openSystemPrint}
                    </button>
                  )}
                  <p className="xi-feature-section__hint">{PRINT_PREVIEW_HINT}</p>
                </div>
              )}
              <pre className="xi-feature-note">{activePayload ?? ''}</pre>
            </section>
          )}

          {activeTab === 'storyboard' && storyboardPreview !== null && (
            <section className="xi-feature-section" aria-label="分镜表预览">
              <div className="xi-feature-toolbar">
                <h3 className="xi-feature-section__title">分镜表</h3>
                <span className="xi-feature-badge xi-numeric">
                  {Math.max(0, storyboardPreview.rows.length - 1)} 行
                </span>
              </div>
              {storyboardPreview.rows.length <= 1 ? (
                <p className="xi-feature-section__hint">暂无分镜表数据。</p>
              ) : (
                <table className="xi-feature-table">
                  <thead>
                    <tr>
                      {storyboardPreview.rows[0].map((column, index) => (
                        <th key={`${column}-${index}`}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {storyboardPreview.rows.slice(1).map((row, rowIndex) => (
                      <tr key={`storyboard-row-${rowIndex}`}>
                        {storyboardPreview.rows[0].map((_, columnIndex) => (
                          <td key={`storyboard-cell-${rowIndex}-${columnIndex}`}>
                            {row[columnIndex] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="xi-feature-actions" aria-label="分镜表标准 PDF 打印就绪信息">
                <span className="xi-feature-badge">
                  {`A4 · ${storyboardPreview.callContract.pageSettings.marginMm.top}mm/${storyboardPreview.callContract.pageSettings.marginMm.right}mm/${storyboardPreview.callContract.pageSettings.marginMm.bottom}mm/${storyboardPreview.callContract.pageSettings.marginMm.left}mm`}
                </span>
                <span className="xi-feature-badge">
                  {`${storyboardPreview.callContract.commandName} · ${storyboardPreview.callContract.deliveryMode}`}
                </span>
                {onSavePrintableHtml !== undefined && (
                  <button
                    className="xi-feature-button"
                    type="button"
                    data-action={PRINT_PREVIEW_ACTIONS.saveHtmlAction}
                    onClick={() => onSavePrintableHtml(storyboardPreview.callContract.htmlDocument)}
                  >
                    {PRINT_PREVIEW_ACTIONS.saveHtml}
                  </button>
                )}
                {onPrintPrintableHtml !== undefined && (
                  <button
                    className="xi-feature-button xi-feature-button--active"
                    type="button"
                    data-action={PRINT_PREVIEW_ACTIONS.printHtmlAction}
                    onClick={() => onPrintPrintableHtml(storyboardPreview.callContract.htmlDocument)}
                  >
                    {PRINT_PREVIEW_ACTIONS.openSystemPrint}
                  </button>
                )}
                <p className="xi-feature-section__hint">{PRINT_PREVIEW_HINT}</p>
              </div>
              <pre className="xi-feature-note">{activePayload ?? ''}</pre>
            </section>
          )}

          <div className="xi-feature-actions">
            {canExportPlainText && (
              <button
                className="xi-feature-button"
                type="button"
                onClick={() => {
                  if (activePayload !== null) {
                    const fileName = activeTab === 'storyboard'
                      ? 'production-storyboard.csv'
                      : `production-${activeTab}.txt`;
                    onExportPlainText?.(fileName, activePayload);
                  }
                }}
              >
                导出纯文本载荷
              </button>
            )}
            {canExportPrintableHtml && (
              <button
                className="xi-feature-button"
                type="button"
                onClick={() => {
                  if (activePayload !== null) {
                    onExportPrintableHtml?.(
                      activeTab === 'storyboard'
                        ? 'production-storyboard-print.html'
                        : payloadFormat === 'pdfPrintPreview'
                          ? 'production-call-sheet-print.html'
                          : 'production-call-sheet.html',
                      activePayload,
                    );
                  }
                }}
              >
                导出可打印 HTML 载荷
              </button>
            )}
          </div>
          <p className="xi-feature-section__hint">
            载荷由 core/production-outputs 生成；标准 PDF 打印预览只提供 A4 HTML 与系统打印调用约定，不生成 PDF 文件。
          </p>
        </>
      )}
    </section>
  );
}

