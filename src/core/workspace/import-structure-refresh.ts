import { z } from "zod";
import { StructureNodeSchema } from "./project-model";
import type { StructureNode } from "./project-model";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const ImportPreviewNodeSchema = z.object({
  previewId: NonEmptyTextSchema,
  nodeId: StableIdSchema.optional(),
  parentPreviewId: NonEmptyTextSchema.nullable().prefault(null),
  levelKind: StructureNodeSchema.shape.levelKind,
  displayTitle: NonEmptyTextSchema,
  summary: z.string().prefault(""),
  status: StructureNodeSchema.shape.status.prefault("concept"),
  storyTimeKey: StructureNodeSchema.shape.storyTimeKey,
  tags: StructureNodeSchema.shape.tags,
  sceneFileRelativePath: z.string().nullable().prefault(null),
  sceneText: z.string().optional(),
});
export type ImportPreviewNode = z.infer<typeof ImportPreviewNodeSchema>;

export type ImportStructureRefreshIssueCode =
  | "invalid_preview_node"
  | "duplicate_preview_id"
  | "missing_parent"
  | "parent_cycle"
  | "duplicate_node_id"
  | "conflicting_scene_file"
  | "unsafe_relative_path";

export interface ImportStructureRefreshIssue {
  code: ImportStructureRefreshIssueCode;
  previewId: string;
  relatedPreviewId?: string;
  message: string;
}

export interface ImportRefreshSceneFileAction {
  nodeId: string;
  relativePath: string;
  text: string;
}

export interface ImportStructureRefreshPlan {
  nodes: StructureNode[];
  sceneFileActions: ImportRefreshSceneFileAction[];
  retainedNodeIds: string[];
  addedNodeIds: string[];
  removedNodeIds: string[];
  issues: ImportStructureRefreshIssue[];
}

export interface ImportStructureRefreshInput {
  currentNodes: readonly StructureNode[];
  previewNodes: readonly ImportPreviewNode[];
  /** 节点 ID 生成函数；缺省时保持已有稳定 ID，仅新增节点要求传入。 */
  provideNewNodeId?: () => string;
}

/** 项目目录内相对路径禁止绝对路径、盘符、UNC、控制字符、NUL 与穿越父目录。 */
export function isSafeSceneRelativePath(relativePath: string): boolean {
  if (relativePath === "" || relativePath.includes("\0")) {
    return false;
  }
  if (/^[\\/]|^[A-Za-z]:|\\\\/.test(relativePath)) {
    return false;
  }
  const normalized = relativePath.replace(/\\/g, "/");
  if (/[\u0000-\u001f\u007f]/.test(normalized)) {
    return false;
  }
  const segments = normalized.split("/");
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function validateParentLinks(previewNodes: readonly ImportPreviewNode[]): ImportStructureRefreshIssue[] {
  const issues: ImportStructureRefreshIssue[] = [];
  const byPreviewId = new Map(previewNodes.map((node) => [node.previewId, node]));
  const seenPreviewIds = new Set<string>();

  for (const node of previewNodes) {
    if (seenPreviewIds.has(node.previewId)) {
      issues.push({
        code: "duplicate_preview_id",
        previewId: node.previewId,
        message: "预览节点标识重复",
      });
    }
    seenPreviewIds.add(node.previewId);
    if (node.parentPreviewId === null) {
      continue;
    }
    if (!byPreviewId.has(node.parentPreviewId)) {
      issues.push({
        code: "missing_parent",
        previewId: node.previewId,
        relatedPreviewId: node.parentPreviewId,
        message: "预览节点父级不存在",
      });
    }
  }

  const visitState = new Map<string, "visiting" | "visited">();
  for (const node of previewNodes) {
    const path: string[] = [];
    let current: ImportPreviewNode | undefined = node;
    while (current !== undefined && visitState.get(current.previewId) !== "visited") {
      const existingIndex = path.indexOf(current.previewId);
      if (existingIndex >= 0) {
        const cycleIds = path.slice(existingIndex);
        for (const cycleId of cycleIds) {
          issues.push({
            code: "parent_cycle",
            previewId: cycleId,
            message: "预览节点父子链成环",
          });
        }
        break;
      }
      path.push(current.previewId);
      current = current.parentPreviewId === null
        ? undefined
        : byPreviewId.get(current.parentPreviewId);
    }
    for (const visitedId of path) {
      visitState.set(visitedId, "visited");
    }
  }
  return issues;
}

/**
 * 生成外部导入后刷新结构树与场景文件的纯计划：
 * 按预览节点保留已有稳定 ID、重编号叙事顺序、校验路径安全；调用方确认后才落盘。
 */
export function planImportStructureRefresh(
  input: ImportStructureRefreshInput,
): ImportStructureRefreshPlan {
  const issues: ImportStructureRefreshIssue[] = [];
  const parsedNodes: ImportPreviewNode[] = [];
  for (const preview of input.previewNodes) {
    const parsed = ImportPreviewNodeSchema.safeParse(preview);
    if (!parsed.success) {
      issues.push({
        code: "invalid_preview_node",
        previewId: preview.previewId,
        message: parsed.error.issues.map((issue) => issue.message).join("；"),
      });
      continue;
    }
    parsedNodes.push(parsed.data);
  }

  issues.push(...validateParentLinks(parsedNodes));
  const currentById = new Map(input.currentNodes.map((node) => [node.nodeId, node]));
  const usedNodeIds = new Set<string>();
  const nodeIdByPreviewId = new Map<string, string>();
  const retainedNodeIds: string[] = [];
  const addedNodeIds: string[] = [];

  for (const preview of parsedNodes) {
    let nodeId: string | undefined = preview.nodeId;
    if (nodeId !== undefined) {
      if (!StableIdSchema.safeParse(nodeId).success || usedNodeIds.has(nodeId)) {
        issues.push({
          code: "duplicate_node_id",
          previewId: preview.previewId,
          message: "预览节点稳定 ID 非法或重复",
        });
        nodeId = undefined;
      } else if (!currentById.has(nodeId)) {
        issues.push({
          code: "duplicate_node_id",
          previewId: preview.previewId,
          message: "预览节点引用了当前结构树中不存在的稳定 ID",
        });
        nodeId = undefined;
      }
    }
    if (nodeId === undefined) {
      if (input.provideNewNodeId === undefined) {
        issues.push({
          code: "invalid_preview_node",
          previewId: preview.previewId,
          message: "新增预览节点缺少稳定 ID 生成函数",
        });
        continue;
      }
      nodeId = input.provideNewNodeId();
      if (!StableIdSchema.safeParse(nodeId).success || usedNodeIds.has(nodeId)) {
        issues.push({
          code: "duplicate_node_id",
          previewId: preview.previewId,
          message: "新生成的稳定 ID 非法或重复",
        });
        continue;
      }
      addedNodeIds.push(nodeId);
    } else {
      retainedNodeIds.push(nodeId);
    }
    usedNodeIds.add(nodeId);
    nodeIdByPreviewId.set(preview.previewId, nodeId);
  }

  const nodes: StructureNode[] = [];
  const sceneFileActions: ImportRefreshSceneFileAction[] = [];
  const pathByNodeId = new Map<string, string>();

  for (const [index, preview] of parsedNodes.entries()) {
    const nodeId = nodeIdByPreviewId.get(preview.previewId);
    if (nodeId === undefined) {
      continue;
    }
    const parentNodeId = preview.parentPreviewId === null
      ? null
      : (nodeIdByPreviewId.get(preview.parentPreviewId) ?? null);
    if (preview.parentPreviewId !== null && parentNodeId === null) {
      continue;
    }
    const relativePath = preview.sceneFileRelativePath === null
      ? null
      : preview.sceneFileRelativePath.replace(/\\/g, "/");
    if (relativePath !== null && !isSafeSceneRelativePath(relativePath)) {
      issues.push({
        code: "unsafe_relative_path",
        previewId: preview.previewId,
        message: "场景相对路径指向项目目录之外或含非法字符",
      });
      continue;
    }
    if (relativePath !== null) {
      const ownerNodeId = pathByNodeId.get(relativePath);
      if (ownerNodeId !== undefined && ownerNodeId !== nodeId) {
        issues.push({
          code: "conflicting_scene_file",
          previewId: preview.previewId,
          relatedPreviewId: preview.previewId,
          message: "多个预览节点指向同一场景文件",
        });
        continue;
      }
      pathByNodeId.set(relativePath, nodeId);
    }

    nodes.push({
      nodeId,
      parentNodeId,
      levelKind: preview.levelKind,
      displayTitle: preview.displayTitle,
      summary: preview.summary,
      status: preview.status,
      narrativeOrder: index + 1,
      storyTimeKey: preview.storyTimeKey,
      tags: [...preview.tags],
      sceneFileRelativePath: relativePath,
      formatPresetId: null,
      writingMode: null,
    });
    if (preview.sceneText !== undefined && relativePath !== null) {
      sceneFileActions.push({ nodeId, relativePath, text: preview.sceneText });
    }
  }

  const removedNodeIds = input.currentNodes
    .filter((node) => !usedNodeIds.has(node.nodeId))
    .map((node) => node.nodeId);

  return {
    nodes,
    sceneFileActions,
    retainedNodeIds,
    addedNodeIds,
    removedNodeIds,
    issues,
  };
}
