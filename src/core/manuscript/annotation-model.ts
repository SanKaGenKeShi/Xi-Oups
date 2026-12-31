import { z } from "zod";

const StableIdSchema = z.uuidv7();

export const AnnotationStatusSchema = z.enum(["pending", "resolved", "intentional"]);
export type AnnotationStatus = z.infer<typeof AnnotationStatusSchema>;

export const AnnotationReplySchema = z.object({
  replyId: StableIdSchema,
  author: z.string().min(1),
  body: z.string().min(1),
  createdAt: z.string().datetime(),
});
export type AnnotationReply = z.infer<typeof AnnotationReplySchema>;

export const InlineAnnotationSchema = z
  .object({
    annotationId: StableIdSchema,
    sceneId: StableIdSchema,
    startOffset: z.number().int().min(0),
    endOffset: z.number().int().min(0),
    body: z.string().min(1),
    status: AnnotationStatusSchema.prefault("pending"),
    replies: z.array(AnnotationReplySchema).prefault([]),
    anchorHash: z.string().regex(/^[a-f0-9]{8}$/, "锚点文本哈希需为 8 位小写十六进制"),
  })
  .refine((annotation) => annotation.endOffset > annotation.startOffset, {
    message: "批注结束偏移必须大于起始偏移",
    path: ["endOffset"],
  });
export type InlineAnnotation = z.infer<typeof InlineAnnotationSchema>;

export type AnnotationOffsetErrorKind =
  | "negative-offset"
  | "empty-range"
  | "out-of-bounds"
  | "surrogate-split"
  | "hash-mismatch";

export interface AnnotationOffsetIssue {
  readonly kind: AnnotationOffsetErrorKind;
  readonly message: string;
}

export type AnnotationOffsetValidation =
  | { readonly valid: true }
  | { readonly valid: false; readonly issues: readonly AnnotationOffsetIssue[] };

/**
 * 锚点哈希用 FNV-1a 32 位纯函数计算，不引平台加密模块；
 * 正文偏移采用 UTF-16 码元坐标，与 CodeMirror 及前端字符串一致。
 */
export function computeAnchorHash(anchorText: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < anchorText.length; index += 1) {
    hash ^= anchorText.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

export function isSurrogateBoundary(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) {
    return true;
  }
  return !(isHighSurrogate(text.charCodeAt(offset - 1)) && isLowSurrogate(text.charCodeAt(offset)));
}

export function validateAnnotationOffsets(
  text: string,
  startOffset: number,
  endOffset: number,
  anchorHash?: string,
): AnnotationOffsetValidation {
  const issues: AnnotationOffsetIssue[] = [];
  if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset) || startOffset < 0 || endOffset < 0) {
    issues.push({ kind: "negative-offset", message: "批注偏移必须为非负整数" });
    return { valid: false, issues };
  }
  if (endOffset <= startOffset) {
    issues.push({ kind: "empty-range", message: "批注区间不能为空或倒置" });
    return { valid: false, issues };
  }
  if (endOffset > text.length) {
    issues.push({ kind: "out-of-bounds", message: "批注区间超出正文 UTF-16 长度" });
    return { valid: false, issues };
  }
  if (!isSurrogateBoundary(text, startOffset) || !isSurrogateBoundary(text, endOffset)) {
    issues.push({ kind: "surrogate-split", message: "批注边界不能切分 UTF-16 代理对" });
  }
  if (anchorHash !== undefined && anchorHash !== computeAnchorHash(text.slice(startOffset, endOffset))) {
    issues.push({ kind: "hash-mismatch", message: "锚点文本哈希与当前正文不一致" });
    return { valid: false, issues };
  }
  return issues.length === 0 ? { valid: true } : { valid: false, issues };
}

export type AnnotationOverlapKind = "disjoint" | "adjacent" | "overlap";

export function compareAnnotationRanges(
  left: Pick<InlineAnnotation, "startOffset" | "endOffset">,
  right: Pick<InlineAnnotation, "startOffset" | "endOffset">,
): AnnotationOverlapKind {
  if (left.endOffset <= right.startOffset || right.endOffset <= left.startOffset) {
    return left.endOffset === right.startOffset || right.endOffset === left.startOffset
      ? "adjacent"
      : "disjoint";
  }
  return "overlap";
}

export interface AnnotationOverlapConflict {
  readonly first: InlineAnnotation;
  readonly second: InlineAnnotation;
  readonly reason: string;
}

/**
 * 重叠批注会让采纳、解决与锚点重定位产生歧义，因此同一场景内按起始偏移排序后
 * 只报告实际区间相交的冲突；首尾相接（adjacent）不算重叠。
 */
export function detectAnnotationConflicts(
  annotations: readonly InlineAnnotation[],
): readonly AnnotationOverlapConflict[] {
  const ordered = [...annotations].sort((left, right) =>
    left.startOffset !== right.startOffset
      ? left.startOffset - right.startOffset
      : left.endOffset - right.endOffset,
  );
  const conflicts: AnnotationOverlapConflict[] = [];
  for (let firstIndex = 0; firstIndex < ordered.length; firstIndex += 1) {
    const first = ordered[firstIndex];
    for (let secondIndex = firstIndex + 1; secondIndex < ordered.length; secondIndex += 1) {
      const second = ordered[secondIndex];
      if (second.startOffset >= first.endOffset) {
        break;
      }
      const overlapStartOffset = Math.max(first.startOffset, second.startOffset);
      const overlapEndOffset = Math.min(first.endOffset, second.endOffset);
      if (overlapEndOffset <= overlapStartOffset) {
        continue;
      }
      conflicts.push({
        first,
        second,
        reason: `批注「${first.annotationId}」与「${second.annotationId}」区间 [${first.startOffset}, ${first.endOffset}) 与 [${second.startOffset}, ${second.endOffset}) 重叠`,
      });
    }
  }
  return conflicts;
}

export function hasAnnotationConflict(
  candidate: Pick<InlineAnnotation, "startOffset" | "endOffset">,
  existing: readonly Pick<InlineAnnotation, "startOffset" | "endOffset">[],
): boolean {
  return existing.some((annotation) => compareAnnotationRanges(candidate, annotation) === "overlap");
}
