import { useMemo, type ReactNode } from 'react';
import type { ImportStructureRefreshPlan } from '../../core/workspace/import-structure-refresh';
import type { StructureNode } from '../../core/workspace/project-model';
import {
  buildImportRefreshPreviewView,
  formatImportRefreshLevelKind,
  type ImportRefreshNodeRow,
  type ImportRefreshPreviewView,
} from './import-refresh-preview';
import './outline-ui.css';

export interface ImportRefreshPreviewProps {
  readonly plan: ImportStructureRefreshPlan;
  readonly currentNodes: readonly StructureNode[];
  readonly title?: string;
}

function renderNodeList(
  rows: readonly ImportRefreshNodeRow[],
  emptyText: string,
  testId: string,
): ReactNode {
  if (rows.length === 0) {
    return <p className="outline-pane__hint">{emptyText}</p>;
  }
  return (
    <ul className="import-refresh-preview__list" data-testid={testId}>
      {rows.map((row) => (
        <li key={row.nodeId} className="import-refresh-preview__item" data-node-id={row.nodeId}>
          <span className="import-refresh-preview__tag">
            {formatImportRefreshLevelKind(row.levelKind)}
          </span>
          <span className="import-refresh-preview__title">{row.displayTitle}</span>
          {row.sceneFileRelativePath !== null && (
            <span className="outline-pane__hint">{row.sceneFileRelativePath}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 导入应用前的只读差异预览：保留/新增/移除节点与校验问题，绝不自动写真源。 */
export function ImportRefreshPreview({
  plan,
  currentNodes,
  title = '导入后结构刷新预览',
}: ImportRefreshPreviewProps) {
  const view: ImportRefreshPreviewView = useMemo(
    () => buildImportRefreshPreviewView(plan, currentNodes),
    [plan, currentNodes],
  );

  return (
    <section
      className="outline-pane import-refresh-preview"
      aria-label={title}
      data-has-blocking-issues={view.hasBlockingIssues ? 'true' : 'false'}
      data-scene-file-action-count={view.sceneFileActionCount}
    >
      <header className="outline-pane__header">
        <h3 className="outline-pane__title">{title}</h3>
        <span className="outline-pane__hint">
          仅预览差异，正文与结构真源未改动；待人工确认后才应用
        </span>
      </header>

      <div className="import-refresh-preview__summary">
        <span>保留 {view.retainedRows.length} 项</span>
        <span>新增 {view.addedRows.length} 项</span>
        <span>移除 {view.removedRows.length} 项</span>
        <span>场景文件动作 {view.sceneFileActionCount} 项</span>
        <span>校验问题 {view.issueRows.length} 项</span>
      </div>

      <div className="import-refresh-preview__columns">
        <section className="outline-pane__section" aria-label="保留节点">
          <h4>保留节点（{view.retainedRows.length}）</h4>
          {renderNodeList(view.retainedRows, '无保留节点', 'import-refresh-retained')}
        </section>
        <section className="outline-pane__section" aria-label="新增节点">
          <h4>新增节点（{view.addedRows.length}）</h4>
          {renderNodeList(view.addedRows, '无新增节点', 'import-refresh-added')}
        </section>
        <section className="outline-pane__section" aria-label="移除节点">
          <h4>移除节点（{view.removedRows.length}）</h4>
          {renderNodeList(view.removedRows, '无移除节点', 'import-refresh-removed')}
        </section>
      </div>

      <section className="outline-pane__section" aria-label="校验问题">
        <h4>校验问题（{view.issueRows.length}）</h4>
        {view.issueRows.length === 0 ? (
          <p className="outline-pane__hint">无校验问题</p>
        ) : (
          <ul className="import-refresh-preview__list" data-testid="import-refresh-issues">
            {view.issueRows.map((issue) => (
              <li
                key={issue.issueKey}
                className="import-refresh-preview__issue"
                data-issue-code={issue.code}
                data-preview-id={issue.previewId}
              >
                <span className="import-refresh-preview__tag">{issue.code}</span>
                <span>{issue.message}</span>
                <span className="outline-pane__hint">{issue.previewId}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
