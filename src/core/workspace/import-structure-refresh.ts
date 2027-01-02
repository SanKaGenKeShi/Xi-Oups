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

export const ImportEncodingKindSchema = z.enum(["utf-8", "utf-16le", "utf-16be", "gb18030"]);
export type ImportEncodingKind = z.infer<typeof ImportEncodingKindSchema>;

export const DetectedImportEncodingSchema = z.union([ImportEncodingKindSchema, z.literal("auto")]);
export type DetectedImportEncoding = z.infer<typeof DetectedImportEncodingSchema>;

export const ImportHeadingLevelKindSchema = z.enum(["volume", "chapter", "scene"]);
export type ImportHeadingLevelKind = z.infer<typeof ImportHeadingLevelKindSchema>;

export interface ImportHeadingOutlineEntry {
  readonly lineIndex: number;
  readonly sourceLevel: number;
  readonly title: string;
  readonly bodyStartLineIndex: number;
}

export interface ImportHeadingOutline {
  readonly encoding: ImportEncodingKind;
  readonly text: string;
  readonly headings: readonly ImportHeadingOutlineEntry[];
}

export interface ImportStructurePreviewAdjustment {
  readonly previewId: string;
  readonly levelKind?: StructureNode["levelKind"];
  readonly displayTitle?: string;
  readonly parentPreviewId?: string | null;
  readonly action?: "merge-into-previous" | "split-from-heading";
  readonly splitHeadingLineIndex?: number;
}

export interface ImportStructurePreviewInput {
  readonly text: string;
  readonly encoding?: DetectedImportEncoding;
  readonly sourcePath?: string;
  readonly adjustments?: readonly ImportStructurePreviewAdjustment[];
}

export interface ImportStructurePreview {
  readonly encoding: ImportEncodingKind;
  readonly headings: readonly ImportHeadingOutlineEntry[];
  readonly previewNodes: readonly ImportPreviewNode[];
  readonly adjustmentsApplied: number;
  readonly issues: readonly ImportStructureRefreshIssue[];
}

export interface ImportSourceTextDecodeResult {
  readonly encoding: ImportEncodingKind;
  readonly text: string;
}

export const IMPORT_PREVIEW_FIRST_ID = "import-preview-1";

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

function detectImportEncoding(rawBytes: Uint8Array): ImportEncodingKind {
  if (rawBytes.length >= 2 && rawBytes[0] === 0xFF && rawBytes[1] === 0xFE) {
    return "utf-16le";
  }
  if (rawBytes.length >= 2 && rawBytes[0] === 0xFE && rawBytes[1] === 0xFF) {
    return "utf-16be";
  }
  if (rawBytes.length >= 3 && rawBytes[0] === 0xEF && rawBytes[1] === 0xBB && rawBytes[2] === 0xBF) {
    return "utf-8";
  }
  let evenZeros = 0;
  let oddZeros = 0;
  for (let byteIndex = 0; byteIndex < rawBytes.length; byteIndex += 1) {
    if (rawBytes[byteIndex] === 0) {
      if (byteIndex % 2 === 0) {
        evenZeros += 1;
      } else {
        oddZeros += 1;
      }
    }
  }
  if (rawBytes.length >= 4 && rawBytes.length % 2 === 0) {
    if (oddZeros === 0 && evenZeros > rawBytes.length / 8) {
      return "utf-16le";
    }
    if (evenZeros === 0 && oddZeros > rawBytes.length / 8) {
      return "utf-16be";
    }
  }
  const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    utf8Decoder.decode(rawBytes);
    return "utf-8";
  } catch {
    return "gb18030";
  }
}

function decodeUtf16(rawBytes: Uint8Array, littleEndian: boolean): string {
  const byteOffset = 2;
  const codeUnits: string[] = [];
  for (let index = byteOffset; index + 1 < rawBytes.length; index += 2) {
    const lowByte = rawBytes[index];
    const highByte = rawBytes[index + 1];
    const codeUnit = littleEndian
      ? lowByte | (highByte << 8)
      : (lowByte << 8) | highByte;
    codeUnits.push(String.fromCharCode(codeUnit));
  }
  return codeUnits.join("");
}

/**
 * 导入前将源字节按 BOM/零字节/UTF-8 失败特征解码为文本，供纯预览解析使用；
 * 与 Rust decode_import_bytes 同源判断，不读写文件。
 */
export function decodeImportSourceBytes(
  rawBytes: Uint8Array,
  requested: DetectedImportEncoding = "auto",
): ImportSourceTextDecodeResult {
  const validatedRequest = DetectedImportEncodingSchema.parse(requested);
  const encoding = validatedRequest === "auto" ? detectImportEncoding(rawBytes) : validatedRequest;
  if (encoding === "utf-16le" || encoding === "utf-16be") {
    return { encoding, text: decodeUtf16(rawBytes, encoding === "utf-16le") };
  }
  const decoder = new TextDecoder(encoding, { fatal: true });
  return { encoding, text: decoder.decode(rawBytes) };
}

function parseHeadingLine(line: string, markdownHeadings: boolean): { level: number; title: string } | null {
  if (markdownHeadings) {
    const trimmed = line.trimStart();
    let level = 0;
    while (level < trimmed.length && trimmed[level] === "#") {
      level += 1;
    }
    if (level > 0 && trimmed[level] === " ") {
      return { level, title: trimmed.slice(level).trim() };
    }
    return null;
  }
  const trimmed = line.trim();
  const isChineseChapter = trimmed.startsWith("第") && (trimmed.includes("章") || trimmed.includes("卷"));
  if (isChineseChapter && Array.from(trimmed).length <= 40) {
    return { level: 1, title: trimmed };
  }
  return null;
}

/**
 * 按 Markdown # 标题或中文「第X卷/第X章」提取卷/章/场景标题层级，
 * 返回每条标题的行号与正文起点，供后续人工调整与拆分复用。
 */
export function parseImportHeadingOutline(
  text: string,
  options: { encoding?: DetectedImportEncoding; sourcePath?: string } = {},
): ImportHeadingOutline {
  const encoding = DetectedImportEncodingSchema.parse(options.encoding ?? "auto");
  const sourcePath = options.sourcePath;
  const markdownHeadings = sourcePath === undefined
    ? true
    : sourcePath.toLowerCase().endsWith(".md") || sourcePath.toLowerCase().endsWith(".markdown");
  const lines = text.split(/\r\n|\n|\r/);
  const headings: ImportHeadingOutlineEntry[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const heading = parseHeadingLine(lines[lineIndex], markdownHeadings);
    if (heading === null) {
      continue;
    }
    headings.push({
      lineIndex,
      sourceLevel: heading.level,
      title: heading.title || "未命名场景",
      bodyStartLineIndex: lineIndex + 1,
    });
  }
  return {
    encoding: encoding === "auto" ? "utf-8" : encoding,
    text,
    headings,
  };
}

function headingLevelToKind(sourceLevel: number): StructureNode["levelKind"] {
  if (sourceLevel <= 1) return "act";
  if (sourceLevel === 2) return "sequence";
  return "scene";
}

function previewIdAt(index: number): string {
  return `import-preview-${index + 1}`;
}

function computeParentPreviewId(
  entries: readonly { previewId: string; levelKind: StructureNode["levelKind"]; sourceLevel: number }[],
  index: number,
): string | null {
  for (let previousIndex = index - 1; previousIndex >= 0; previousIndex -= 1) {
    const previous = entries[previousIndex];
    if (previous.levelKind === "act" && previous.sourceLevel <= 1) {
      return previous.previewId;
    }
  }
  return null;
}

function buildPreviewNodesFromOutline(
  outline: ImportHeadingOutline,
  sourcePath: string | undefined,
  markdownHeadings: boolean,
): ImportPreviewNode[] {
  if (outline.headings.length === 0) {
    const body = outline.text.trim();
    if (body.length === 0) {
      return [];
    }
    return [ImportPreviewNodeSchema.parse({
      previewId: IMPORT_PREVIEW_FIRST_ID,
      levelKind: "scene",
      displayTitle: "导入正文",
      sceneFileRelativePath: sourcePath ?? null,
      sceneText: outline.text,
    })];
  }
  const lines = outline.text.split(/\r\n|\n|\r/);
  const provisional = outline.headings.map((heading, index) => ({
    previewId: previewIdAt(index),
    levelKind: headingLevelToKind(heading.sourceLevel),
    sourceLevel: heading.sourceLevel,
  }));
  return outline.headings.map((heading, index) => {
    const bodyLines = markdownHeadings
      ? lines.slice(heading.bodyStartLineIndex, outline.headings[index + 1]?.lineIndex ?? lines.length)
      : [lines[heading.lineIndex], ...lines.slice(heading.bodyStartLineIndex, outline.headings[index + 1]?.lineIndex ?? lines.length)];
    const body = bodyLines.join("\n");
    return ImportPreviewNodeSchema.parse({
      previewId: provisional[index].previewId,
      parentPreviewId: computeParentPreviewId(provisional, index),
      levelKind: provisional[index].levelKind,
      displayTitle: heading.title,
      sceneFileRelativePath: sourcePath ?? null,
      sceneText: body,
    });
  });
}

interface MutablePreviewNode {
  readonly previewId: string;
  levelKind: StructureNode["levelKind"];
  displayTitle: string;
  parentPreviewId: string | null;
  sceneText: string;
  sourceHeadingLine: string | null;
}

/**
 * 导入前结构预览与人工修正纯计划：
 * 解析标题层级、应用层级/父子/标题/合并/拆分修正后产出待确认预览节点；
 * 落盘计划由 planImportStructureRefresh 在人工确认后单独生成，绝不写真源。
 */
export function planImportStructurePreview(
  input: ImportStructurePreviewInput,
): ImportStructurePreview {
  const issues: ImportStructureRefreshIssue[] = [];
  const decoded = decodeImportSourceBytes(
    new TextEncoder().encode(input.text),
    input.encoding ?? "auto",
  );
  if (input.encoding !== undefined && input.encoding !== "auto" && decoded.encoding !== input.encoding) {
    issues.push({
      code: "invalid_preview_node",
      previewId: IMPORT_PREVIEW_FIRST_ID,
      message: "导入前文本编码与声明不一致",
    });
  }
  const outline = parseImportHeadingOutline(decoded.text, {
    encoding: decoded.encoding,
    sourcePath: input.sourcePath,
  });
  const markdownHeadings = input.sourcePath === undefined
    ? true
    : input.sourcePath.toLowerCase().endsWith(".md") || input.sourcePath.toLowerCase().endsWith(".markdown");
  const sourceLines = outline.text.split(/\r\n|\n|\r/);
  const mutableNodes: MutablePreviewNode[] = buildPreviewNodesFromOutline(outline, input.sourcePath, markdownHeadings)
    .map((node, index) => ({
      previewId: node.previewId,
      levelKind: node.levelKind,
      displayTitle: node.displayTitle,
      parentPreviewId: node.parentPreviewId,
      sceneText: node.sceneText ?? "",
      sourceHeadingLine: sourceLines[outline.headings[index]?.lineIndex ?? -1] ?? null,
    }));
  const byPreviewId = new Map(mutableNodes.map((node) => [node.previewId, node]));
  let adjustmentsApplied = 0;

  for (const adjustment of input.adjustments ?? []) {
    const target = byPreviewId.get(adjustment.previewId);
    if (target === undefined) {
      issues.push({
        code: "invalid_preview_node",
        previewId: adjustment.previewId,
        message: "修正目标预览节点不存在",
      });
      continue;
    }
    if (adjustment.levelKind !== undefined) {
      target.levelKind = StructureNodeSchema.shape.levelKind.parse(adjustment.levelKind);
      adjustmentsApplied += 1;
    }
    if (adjustment.displayTitle !== undefined) {
      target.displayTitle = NonEmptyTextSchema.parse(adjustment.displayTitle);
      adjustmentsApplied += 1;
    }
    if (adjustment.parentPreviewId !== undefined) {
      if (adjustment.parentPreviewId !== null && !byPreviewId.has(adjustment.parentPreviewId)) {
        issues.push({
          code: "missing_parent",
          previewId: target.previewId,
          relatedPreviewId: adjustment.parentPreviewId,
          message: "调整后的父级预览节点不存在",
        });
        continue;
      }
      target.parentPreviewId = adjustment.parentPreviewId;
      adjustmentsApplied += 1;
    }
    if (adjustment.action === "merge-into-previous") {
      const targetIndex = mutableNodes.findIndex((node) => node.previewId === target.previewId);
      const previous = targetIndex > 0 ? mutableNodes[targetIndex - 1] : undefined;
      if (previous === undefined) {
        issues.push({
          code: "invalid_preview_node",
          previewId: target.previewId,
          message: "首个预览节点不能向前合并",
        });
        continue;
      }
      previous.sceneText = `${previous.sceneText}\n${target.displayTitle}\n${target.sceneText}`.trimEnd();
      mutableNodes.splice(targetIndex, 1);
      byPreviewId.delete(target.previewId);
      for (const node of mutableNodes) {
        if (node.parentPreviewId === target.previewId) {
          node.parentPreviewId = previous.previewId;
        }
      }
      adjustmentsApplied += 1;
    } else if (adjustment.action === "split-from-heading") {
      const targetStart = outline.headings[Number(target.previewId.replace("import-preview-", "")) - 1];
      const targetEnd = outline.headings.find((entry) => entry.lineIndex > (targetStart?.lineIndex ?? -1))?.lineIndex ?? sourceLines.length;
      const startIndex = targetStart?.lineIndex ?? -1;
      const splitStart = adjustment.displayTitle === undefined
        ? outline.headings.find((entry) => entry.lineIndex > startIndex && entry.lineIndex <= targetEnd)
        : outline.headings.find((entry) =>
          entry.lineIndex > startIndex
          && entry.lineIndex <= targetEnd
          && (entry.title === adjustment.displayTitle || sourceLines[entry.lineIndex] === adjustment.displayTitle));
      if (splitStart === undefined) {
        issues.push({
          code: "invalid_preview_node",
          previewId: target.previewId,
          message: "拆分目标中没有可作为新场景起点的标题行",
        });
        continue;
      }
      const splitEnd = outline.headings.find((entry) => entry.lineIndex > splitStart.lineIndex && entry.lineIndex <= targetEnd)?.lineIndex ?? targetEnd;
      const splitBody = sourceLines.slice(splitStart.bodyStartLineIndex, splitEnd).join("\n").trimEnd();
      const originalBody = sourceLines.slice((targetStart?.bodyStartLineIndex ?? 0), splitStart.lineIndex).join("\n").trimEnd();
      target.sceneText = originalBody;
      const newPreviewId = previewIdAt(mutableNodes.length);
      const newNode: MutablePreviewNode = {
        previewId: newPreviewId,
        levelKind: "scene",
        displayTitle: splitStart.title,
        parentPreviewId: target.parentPreviewId,
        sceneText: splitBody,
        sourceHeadingLine: sourceLines[splitStart.lineIndex],
      };
      mutableNodes.push(newNode);
      byPreviewId.set(newPreviewId, newNode);
      adjustmentsApplied += 1;
    }
  }

  const previewNodes = mutableNodes.map((node) => ImportPreviewNodeSchema.parse({
    previewId: node.previewId,
    parentPreviewId: node.parentPreviewId,
    levelKind: node.levelKind,
    displayTitle: node.displayTitle,
    sceneFileRelativePath: input.sourcePath ?? null,
    sceneText: node.sceneText,
  }));
  issues.push(...validateParentLinks(previewNodes));
  return {
    encoding: decoded.encoding,
    headings: outline.headings,
    previewNodes,
    adjustmentsApplied,
    issues,
  };
}
