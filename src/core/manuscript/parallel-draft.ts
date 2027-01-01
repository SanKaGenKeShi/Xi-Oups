import { z } from "zod";
import { computeAnchorHash, isSurrogateBoundary } from "./annotation-model";

export { computeAnchorHash };

export const ParallelDraftStatusSchema = z.enum([
  "draft",
  "comparing",
  "selected",
  "discarded",
]);
export type ParallelDraftStatus = z.infer<typeof ParallelDraftStatusSchema>;

export const ParallelDraftUtf16RangeSchema = z.strictObject({
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().nonnegative(),
  anchorHash: z.string().regex(/^[a-f0-9]{8}$/, "锚点文本哈希需为 8 位小写十六进制"),
});
export type ParallelDraftUtf16Range = z.infer<typeof ParallelDraftUtf16RangeSchema>;

export const ParallelDraftDiffSummarySchema = z.strictObject({
  insertedCharacters: z.number().int().nonnegative(),
  deletedCharacters: z.number().int().nonnegative(),
  replacementSegments: z.array(ParallelDraftUtf16RangeSchema),
});
export type ParallelDraftDiffSummary = z.infer<typeof ParallelDraftDiffSummarySchema>;

export const ParallelDraftBranchSchema = z.strictObject({
  branchId: z.string().min(1),
  sceneId: z.string().min(1),
  baseContentHash: z.string().regex(/^[a-f0-9]{8}$/, "基线内容哈希需为 8 位小写十六进制"),
  parentBranchId: z.string().min(1).nullable(),
  utf16Range: ParallelDraftUtf16RangeSchema,
  diffSummary: ParallelDraftDiffSummarySchema,
  status: ParallelDraftStatusSchema,
  previewText: z.string(),
});
export type ParallelDraftBranch = z.infer<typeof ParallelDraftBranchSchema>;

export const ParallelDraftWorkspaceSchema = z.strictObject({
  sceneId: z.string().min(1),
  baseContentHash: z.string().regex(/^[a-f0-9]{8}$/),
  branches: z.array(ParallelDraftBranchSchema),
});
export type ParallelDraftWorkspace = z.infer<typeof ParallelDraftWorkspaceSchema>;

export const ParallelDraftPreviewPlanSchema = z.strictObject({
  sceneId: z.string().min(1),
  branchIds: z.array(z.string().min(1)),
  readOnly: z.literal(true),
  canOverwriteSourceOfTruth: z.literal(false),
  requiresSnapshotBeforeAdoption: z.literal(true),
  branchPreviews: z.array(
    z.strictObject({
      branchId: z.string().min(1),
      originalText: z.string(),
      previewText: z.string(),
      utf16Range: ParallelDraftUtf16RangeSchema,
    }),
  ),
});
export type ParallelDraftPreviewPlan = z.infer<typeof ParallelDraftPreviewPlanSchema>;

export const ParallelDraftCreationInputSchema = z.strictObject({
  branchId: z.string().min(1),
  sceneId: z.string().min(1),
  parentBranchId: z.string().min(1).nullable(),
  baseContent: z.string(),
  utf16StartOffset: z.number().int().nonnegative(),
  utf16EndOffset: z.number().int().nonnegative(),
  previewText: z.string(),
});
export type ParallelDraftCreationInput = z.infer<typeof ParallelDraftCreationInputSchema>;

export type ParallelDraftOffsetIssueKind =
  | "empty-range"
  | "out-of-bounds"
  | "surrogate-split";

export interface ParallelDraftOffsetIssue {
  readonly kind: ParallelDraftOffsetIssueKind;
  readonly message: string;
}

export type ParallelDraftOffsetValidation =
  | { readonly valid: true }
  | { readonly valid: false; readonly issues: readonly ParallelDraftOffsetIssue[] };

/**
 * 偏移范围采用 UTF-16 码元坐标，与 CodeMirror / JS 字符串一致；
 * 边界不得切开 emoji 或「𠮷」等代理对，否则预览替换会破坏正文字符。
 */
export function validateParallelDraftOffsets(
  baseContent: string,
  startOffset: number,
  endOffset: number,
): ParallelDraftOffsetValidation {
  const issues: ParallelDraftOffsetIssue[] = [];
  if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset) || startOffset < 0 || endOffset < 0) {
    issues.push({ kind: "out-of-bounds", message: "UTF-16 偏移必须为非负整数" });
    return { valid: false, issues };
  }
  if (endOffset <= startOffset) {
    issues.push({ kind: "empty-range", message: "平行草稿改写区间不能为空或倒置" });
    return { valid: false, issues };
  }
  if (endOffset > baseContent.length) {
    issues.push({ kind: "out-of-bounds", message: "改写区间超出基线正文 UTF-16 长度" });
    return { valid: false, issues };
  }
  if (!isSurrogateBoundary(baseContent, startOffset) || !isSurrogateBoundary(baseContent, endOffset)) {
    issues.push({ kind: "surrogate-split", message: "改写区间边界不得切分 UTF-16 代理对" });
  }
  return issues.length === 0 ? { valid: true } : { valid: false, issues };
}

export function computeParallelDraftDiffSummary(
  originalText: string,
  previewText: string,
  utf16StartOffset: number,
): ParallelDraftDiffSummary {
  const originalLength = Array.from(originalText).length;
  const previewLength = Array.from(previewText).length;
  let commonPrefix = 0;
  const prefixLimit = Math.min(originalLength, previewLength);
  const originalCodePoints = Array.from(originalText);
  const previewCodePoints = Array.from(previewText);
  while (commonPrefix < prefixLimit && originalCodePoints[commonPrefix] === previewCodePoints[commonPrefix]) {
    commonPrefix += 1;
  }
  let commonSuffix = 0;
  const suffixLimit = Math.min(originalLength, previewLength) - commonPrefix;
  while (
    commonSuffix < suffixLimit &&
    originalCodePoints[originalLength - 1 - commonSuffix] === previewCodePoints[previewLength - 1 - commonSuffix]
  ) {
    commonSuffix += 1;
  }
  const deletedCharacters = originalLength - commonPrefix - commonSuffix;
  const insertedCharacters = previewLength - commonPrefix - commonSuffix;
  const replacementStartOffset = utf16StartOffset + originalCodePoints.slice(0, commonPrefix).join("").length;
  const replacementEndOffset = replacementStartOffset + originalCodePoints.slice(commonPrefix, originalLength - commonSuffix).join("").length;
  return ParallelDraftDiffSummarySchema.parse({
    insertedCharacters,
    deletedCharacters,
    replacementSegments: [
      ParallelDraftUtf16RangeSchema.parse({
        startOffset: replacementStartOffset,
        endOffset: replacementEndOffset,
        anchorHash: computeAnchorHash(originalText),
      }),
    ],
  });
}

/**
 * 平行草稿只创建分支元数据，不生成写回正文真源的事务或命令；
 * 采纳须经人工裁决并先留快照。
 */
export function createParallelDraftBranch(
  input: ParallelDraftCreationInput,
): ParallelDraftBranch {
  const validated = ParallelDraftCreationInputSchema.parse(input);
  const offsetValidation = validateParallelDraftOffsets(
    validated.baseContent,
    validated.utf16StartOffset,
    validated.utf16EndOffset,
  );
  if (!offsetValidation.valid) {
    throw new Error(offsetValidation.issues.map((issue) => issue.message).join("；"));
  }
  const originalText = validated.baseContent.slice(validated.utf16StartOffset, validated.utf16EndOffset);
  const previewText = [
    validated.baseContent.slice(0, validated.utf16StartOffset),
    validated.previewText,
    validated.baseContent.slice(validated.utf16EndOffset),
  ].join("");

  return ParallelDraftBranchSchema.parse({
    branchId: validated.branchId,
    sceneId: validated.sceneId,
    baseContentHash: computeAnchorHash(validated.baseContent),
    parentBranchId: validated.parentBranchId,
    utf16Range: ParallelDraftUtf16RangeSchema.parse({
      startOffset: validated.utf16StartOffset,
      endOffset: validated.utf16EndOffset,
      anchorHash: computeAnchorHash(originalText),
    }),
    diffSummary: computeParallelDraftDiffSummary(originalText, validated.previewText, validated.utf16StartOffset),
    status: "draft",
    previewText,
  });
}

export function appendParallelDraftBranch(
  workspace: ParallelDraftWorkspace,
  branch: ParallelDraftBranch,
): ParallelDraftWorkspace {
  const validatedWorkspace = ParallelDraftWorkspaceSchema.parse(workspace);
  const validatedBranch = ParallelDraftBranchSchema.parse(branch);
  if (validatedWorkspace.sceneId !== validatedBranch.sceneId) {
    throw new Error("平行草稿分支必须属于同一场景");
  }
  if (validatedWorkspace.baseContentHash !== validatedBranch.baseContentHash) {
    throw new Error("平行草稿分支的基线内容哈希与工作区不一致");
  }
  if (validatedWorkspace.branches.some((existing) => existing.branchId === validatedBranch.branchId)) {
    throw new Error(`平行草稿分支 ID 重复：${validatedBranch.branchId}`);
  }
  return ParallelDraftWorkspaceSchema.parse({
    ...validatedWorkspace,
    branches: [...validatedWorkspace.branches, validatedBranch],
  });
}

/**
 * 只读预览计划把每个分支的替换结果与原文区间并列展示；
 * 计划本身不含任何写回标记，采纳前仍须人工确认并留快照。
 */
export function buildParallelDraftPreviewPlan(
  workspace: ParallelDraftWorkspace,
  baseContent: string,
): ParallelDraftPreviewPlan {
  const validated = ParallelDraftWorkspaceSchema.parse(workspace);
  if (computeAnchorHash(baseContent) !== validated.baseContentHash) {
    throw new Error("基线正文已变化，不能构建旧哈希的平行草稿预览计划");
  }
  return ParallelDraftPreviewPlanSchema.parse({
    sceneId: validated.sceneId,
    branchIds: validated.branches.map((branch) => branch.branchId),
    readOnly: true,
    canOverwriteSourceOfTruth: false,
    requiresSnapshotBeforeAdoption: true,
    branchPreviews: validated.branches.map((branch) => ({
      branchId: branch.branchId,
      originalText: baseContent.slice(branch.utf16Range.startOffset, branch.utf16Range.endOffset),
      previewText: branch.previewText,
      utf16Range: branch.utf16Range,
    })),
  });
}
