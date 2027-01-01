import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ImportPreviewNodeSchema,
  planImportStructureRefresh,
} from '../../core/workspace/import-structure-refresh';
import type { ImportPreviewNode } from '../../core/workspace/import-structure-refresh';
import { StructureNodeSchema, type StructureNode } from '../../core/workspace/project-model';
import { ImportRefreshPreview } from './ImportRefreshPreview';
import {
  buildImportRefreshPreviewView,
  formatImportRefreshLevelKind,
} from './import-refresh-preview';

const RETAINED_ID = '01900000-0000-7000-8000-000000000d01';
const REMOVED_ID = '01900000-0000-7000-8000-000000000d02';
const ADDED_ID = '01900000-0000-7000-8000-000000000d03';

function makeCurrentNodes(): StructureNode[] {
  return [
    StructureNodeSchema.parse({
      nodeId: RETAINED_ID,
      parentNodeId: null,
      levelKind: 'act',
      displayTitle: '第一幕',
      narrativeOrder: 1,
      status: 'draft',
      sceneFileRelativePath: null,
    }),
    StructureNodeSchema.parse({
      nodeId: REMOVED_ID,
      parentNodeId: RETAINED_ID,
      levelKind: 'scene',
      displayTitle: '待移除旧场景',
      narrativeOrder: 2,
      status: 'draft',
      sceneFileRelativePath: 'scenes/待移除旧场景.md',
    }),
  ];
}

function makePreview(previewId: string, options: Partial<ImportPreviewNode> = {}): ImportPreviewNode {
  return ImportPreviewNodeSchema.parse({
    previewId,
    levelKind: 'scene',
    displayTitle: `预览 ${previewId}`,
    ...options,
  });
}

describe('F11.4 导入后结构刷新差异视图', () => {
  it('按保留/新增/移除分区整理节点并统计场景文件动作', () => {
    const currentNodes = makeCurrentNodes();
    const plan = planImportStructureRefresh({
      currentNodes,
      previewNodes: [
        makePreview('retained', {
          nodeId: RETAINED_ID,
          levelKind: 'act',
          displayTitle: '第一幕',
        }),
        makePreview('added', {
          parentPreviewId: 'retained',
          displayTitle: '沈砚夜谈',
          sceneFileRelativePath: 'scenes/第一卷/沈砚夜谈.md',
          sceneText: '沈砚推门而入。',
        }),
      ],
      provideNewNodeId: () => ADDED_ID,
    });
    const view = buildImportRefreshPreviewView(plan, currentNodes);
    expect(view.retainedRows.map((row) => row.nodeId)).toEqual([RETAINED_ID]);
    expect(view.addedRows.map((row) => row.displayTitle)).toEqual(['沈砚夜谈']);
    expect(view.removedRows.map((row) => row.displayTitle)).toEqual(['待移除旧场景']);
    expect(view.sceneFileActionCount).toBe(1);
    expect(view.hasBlockingIssues).toBe(false);
    expect(formatImportRefreshLevelKind('act')).toBe('卷');
    expect(formatImportRefreshLevelKind('branch')).toBe('分支');
  });

  it('不安全路径与缺失父级进入 issues 并标记待人工确认', () => {
    const currentNodes = makeCurrentNodes();
    const plan = planImportStructureRefresh({
      currentNodes,
      previewNodes: [
        makePreview('unsafe', {
          nodeId: RETAINED_ID,
          sceneFileRelativePath: '../escape.md',
        }),
        makePreview('orphan', {
          parentPreviewId: 'missing-parent',
          displayTitle: '孤立节点',
        }),
      ],
    });
    const view = buildImportRefreshPreviewView(plan, currentNodes);
    expect(view.issueRows.map((issue) => issue.code)).toContain('unsafe_relative_path');
    expect(view.issueRows.map((issue) => issue.code)).toContain('missing_parent');
    expect(view.hasBlockingIssues).toBe(true);
  });
});

describe('F11.4 只读差异预览组件', () => {
  it('展示保留/新增/移除节点与 issues，且不提供任何写入控件', () => {
    const currentNodes = makeCurrentNodes();
    const plan = planImportStructureRefresh({
      currentNodes,
      previewNodes: [
        makePreview('retained', {
          nodeId: RETAINED_ID,
          levelKind: 'act',
          displayTitle: '第一幕',
        }),
        makePreview('added', {
          parentPreviewId: 'retained',
          displayTitle: '沈砚夜谈',
          sceneFileRelativePath: 'scenes/沈砚夜谈.md',
        }),
        makePreview('unsafe', {
          nodeId: RETAINED_ID,
          sceneFileRelativePath: '../escape.md',
        }),
      ],
      provideNewNodeId: () => ADDED_ID,
    });
    const unsafePlan = planImportStructureRefresh({
      currentNodes,
      previewNodes: [
        makePreview('unsafe', {
          nodeId: RETAINED_ID,
          sceneFileRelativePath: '../escape.md',
        }),
      ],
    });
    const combinedPlan = {
      ...plan,
      issues: [...plan.issues, ...unsafePlan.issues],
    };
    const html = renderToStaticMarkup(
      createElement(ImportRefreshPreview, { plan: combinedPlan, currentNodes }),
    );
    expect(html).toContain('导入后结构刷新预览');
    expect(html).toContain('保留节点（1）');
    expect(html).toContain('第一幕');
    expect(html).toContain('新增节点（1）');
    expect(html).toContain('沈砚夜谈');
    expect(html).toContain('移除节点（1）');
    expect(html).toContain('待移除旧场景');
    expect(html).toContain('data-issue-code="unsafe_relative_path"');
    expect(html).toContain('真源未改动');
    expect(html).toContain('data-has-blocking-issues="true"');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<input');
  });
});
