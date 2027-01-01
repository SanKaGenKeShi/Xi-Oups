import type {
  ImportStructureRefreshIssue,
  ImportStructureRefreshPlan,
} from '../../core/workspace/import-structure-refresh';
import type { StructureNode } from '../../core/workspace/project-model';

export interface ImportRefreshNodeRow {
  readonly nodeId: string;
  readonly levelKind: StructureNode['levelKind'];
  readonly displayTitle: string;
  readonly sceneFileRelativePath: string | null;
  readonly narrativeOrder: number;
}

export interface ImportRefreshIssueRow extends ImportStructureRefreshIssue {
  readonly issueKey: string;
}

export interface ImportRefreshPreviewView {
  readonly retainedRows: readonly ImportRefreshNodeRow[];
  readonly addedRows: readonly ImportRefreshNodeRow[];
  readonly removedRows: readonly ImportRefreshNodeRow[];
  readonly issueRows: readonly ImportRefreshIssueRow[];
  readonly sceneFileActionCount: number;
  readonly hasBlockingIssues: boolean;
}

const LEVEL_KIND_LABELS: Readonly<Record<StructureNode['levelKind'], string>> = {
  act: '卷',
  sequence: '场',
  scene: '景',
  branch: '分支',
};

export function formatImportRefreshLevelKind(levelKind: StructureNode['levelKind']): string {
  return LEVEL_KIND_LABELS[levelKind] ?? levelKind;
}

/** 将导入刷新计划整理为只读差异视图；不触碰真源，应用与否由人工确认。 */
export function buildImportRefreshPreviewView(
  plan: ImportStructureRefreshPlan,
  currentNodes: readonly StructureNode[],
): ImportRefreshPreviewView {
  const nodeById = new Map<string, StructureNode>([
    ...currentNodes.map((node) => [node.nodeId, node] as const),
    ...plan.nodes.map((node) => [node.nodeId, node] as const),
  ]);
  const toRow = (nodeId: string): ImportRefreshNodeRow => {
    const node = nodeById.get(nodeId);
    return {
      nodeId,
      levelKind: node?.levelKind ?? 'scene',
      displayTitle: node?.displayTitle ?? nodeId,
      sceneFileRelativePath: node?.sceneFileRelativePath ?? null,
      narrativeOrder: node?.narrativeOrder ?? 0,
    };
  };

  const issueRows = plan.issues.map((issue, index) => ({
    ...issue,
    issueKey: `${issue.code}:${issue.previewId}:${index}`,
  }));

  return {
    retainedRows: plan.retainedNodeIds.map(toRow),
    addedRows: plan.addedNodeIds.map(toRow),
    removedRows: plan.removedNodeIds.map(toRow),
    issueRows,
    sceneFileActionCount: plan.sceneFileActions.length,
    hasBlockingIssues: issueRows.length > 0,
  };
}
