import { useMemo, useState } from 'react';
import {
  buildCallSheet,
  buildDialogueStats,
  buildSceneList,
  formatNodeStatusLabel,
} from '../../core/export/production-outputs';
import type { ProductionOptions } from '../../core/export/production-outputs';
import type { ExportManuscript } from '../../core/export/export-options';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import '../editor/feature-ui.css';

export type ProductionOutputTab = 'scene-list' | 'dialogue-stats' | 'call-sheet';

export interface ProductionOutputsPanelProps {
  readonly manuscript?: ExportManuscript;
  readonly preset?: FormatPreset;
  readonly options?: ProductionOptions;
  readonly onExportPlainText?: (fileName: string, content: string) => void;
  readonly onExportPrintableHtml?: (fileName: string, content: string) => void;
}

const OUTPUT_TABS: ReadonlyArray<{ id: ProductionOutputTab; label: string; scope: string }> = [
  { id: 'scene-list', label: '场景清单', scope: 'F6.6' },
  { id: 'dialogue-stats', label: '台词统计', scope: 'F6.6 / F6.7' },
  { id: 'call-sheet', label: '拍摄通告单', scope: 'F6.6' },
];

/** 制片输出均为只读预览；落盘由父层回调执行，绝不直接写正文真源或伪造 PDF。 */
export function ProductionOutputsPanel({
  manuscript,
  preset,
  options,
  onExportPlainText,
  onExportPrintableHtml,
}: ProductionOutputsPanelProps) {
  const [activeTab, setActiveTab] = useState<ProductionOutputTab>('scene-list');
  const [payloadFormat, setPayloadFormat] = useState<'plainText' | 'printableHtml'>('plainText');

  const sceneList = useMemo(
    () => (manuscript !== undefined && preset !== undefined
      ? buildSceneList(manuscript, preset, options)
      : null),
    [manuscript, preset, options],
  );
  const dialogueStats = useMemo(
    () => (manuscript !== undefined && preset !== undefined
      ? buildDialogueStats(manuscript, preset, options)
      : null),
    [manuscript, preset, options],
  );
  const callSheet = useMemo(
    () => (manuscript !== undefined && preset !== undefined
      ? buildCallSheet(manuscript, preset, options)
      : null),
    [manuscript, preset, options],
  );

  const activePayload =
    activeTab === 'call-sheet' && callSheet !== null
      ? callSheet[payloadFormat]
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
    activeTab === 'call-sheet' &&
    payloadFormat === 'printableHtml';

  return (
    <section className="xi-feature-panel" aria-label="制片输出">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">制片输出</h2>
        <p className="xi-feature-panel__scope">F6.6 场景清单 / 台词统计 / 拍摄通告单</p>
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
                    setPayloadFormat(event.target.value as 'plainText' | 'printableHtml')
                  }
                >
                  <option value="plainText">纯文本</option>
                  <option value="printableHtml">可打印 HTML</option>
                </select>
              </div>
              {callSheet.groups.length === 0 ? (
                <p className="xi-feature-section__hint">暂无可排期场景。</p>
              ) : (
                <ul className="xi-feature-list">
                  {callSheet.groups.map((group) => (
                    <li key={group.shootDay}>
                      <strong>{group.shootDay}</strong> · {group.scenes.length} 场 ·{' '}
                      <span className="xi-numeric">
                        {group.estimatedPages.toFixed(2)} 页 / {(group.estimatedSeconds / 60).toFixed(1)} 分钟
                      </span>
                    </li>
                  ))}
                </ul>
              )}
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
                    onExportPlainText?.(`production-${activeTab}.txt`, activePayload);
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
                  if (callSheet !== null) {
                    onExportPrintableHtml?.('production-call-sheet.html', callSheet.printableHtml);
                  }
                }}
              >
                导出可打印 HTML 载荷
              </button>
            )}
          </div>
          <p className="xi-feature-section__hint">
            载荷由 core/production-outputs 生成；可打印 HTML 仅作为系统打印输入，不生成 PDF 文件。
          </p>
        </>
      )}
    </section>
  );
}

