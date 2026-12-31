import { v7 } from "uuid";
import {
  AnnotationReplySchema,
  InlineAnnotationSchema,
  computeAnchorHash,
  detectAnnotationConflicts,
  validateAnnotationOffsets,
  type AnnotationOffsetValidation,
  type AnnotationReply,
  type AnnotationStatus,
  type InlineAnnotation,
} from "../../core/manuscript/annotation-model";

export const ANNOTATION_STATUS_LABELS: Readonly<Record<AnnotationStatus, string>> = {
  pending: "待处理",
  resolved: "已解决",
  intentional: "有意保留",
};

export interface AnnotationDraft {
  readonly body: string;
  readonly author: string;
  readonly createdAt: string;
}

export type CreateAnnotationResult =
  | { readonly ok: true; readonly annotation: InlineAnnotation }
  | { readonly ok: false; readonly validation: AnnotationOffsetValidation; readonly message: string };

export interface AnnotationCreationInput {
  readonly sceneId: string;
  readonly sceneText: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly existingAnnotations: readonly InlineAnnotation[];
  readonly draft: AnnotationDraft;
  readonly annotationId?: string;
}

/**
 * 新建批注时先核对 UTF-16 偏移与锚点哈希，再检查与现有批注的区间重叠；
 * 重叠直接拒绝创建，避免后续解决或锚点重定位产生歧义。
 */
export function buildAnnotationFromSelection(input: AnnotationCreationInput): CreateAnnotationResult {
  const trimmedBody = input.draft.body.trim();
  if (trimmedBody.length === 0) {
    return {
      ok: false,
      validation: { valid: false, issues: [] },
      message: "批注正文不能为空",
    };
  }
  const anchorText = input.sceneText.slice(input.startOffset, input.endOffset);
  const validation = validateAnnotationOffsets(
    input.sceneText,
    input.startOffset,
    input.endOffset,
    computeAnchorHash(anchorText),
  );
  if (!validation.valid) {
    return {
      ok: false,
      validation,
      message: validation.issues.map((issue) => issue.message).join("；"),
    };
  }

  const candidate = InlineAnnotationSchema.parse({
    annotationId: input.annotationId ?? v7(),
    sceneId: input.sceneId,
    startOffset: input.startOffset,
    endOffset: input.endOffset,
    body: trimmedBody,
    status: "pending",
    replies: [],
    anchorHash: computeAnchorHash(anchorText),
  });
  const sameScene = input.existingAnnotations.filter(
    (annotation) => annotation.sceneId === candidate.sceneId,
  );
  const provisional = [...sameScene, candidate];
  if (detectAnnotationConflicts(provisional).some((conflict) =>
    conflict.first.annotationId === candidate.annotationId ||
    conflict.second.annotationId === candidate.annotationId,
  )) {
    return {
      ok: false,
      validation: { valid: true },
      message: "所选区间与现有批注重叠，请缩小选区或先处理重叠批注",
    };
  }
  return { ok: true, annotation: candidate };
}

export type AnnotationStatusChangeResult =
  | { readonly ok: true; readonly annotation: InlineAnnotation }
  | { readonly ok: false; readonly message: string };

export function changeAnnotationStatus(
  annotation: InlineAnnotation,
  nextStatus: AnnotationStatus,
): AnnotationStatusChangeResult {
  if (annotation.status === nextStatus) {
    return { ok: false, message: "批注已处于该状态" };
  }
  return InlineAnnotationSchema.safeParse({ ...annotation, status: nextStatus }).success
    ? { ok: true, annotation: { ...annotation, status: nextStatus } }
    : { ok: false, message: "批注状态变更校验失败" };
}

export function appendAnnotationReply(
  annotation: InlineAnnotation,
  draft: AnnotationDraft,
): AnnotationStatusChangeResult {
  const trimmedBody = draft.body.trim();
  if (trimmedBody.length === 0) {
    return { ok: false, message: "回复正文不能为空" };
  }
  const reply: AnnotationReply = AnnotationReplySchema.parse({
    replyId: v7(),
    author: draft.author.trim().length > 0 ? draft.author.trim() : "作者",
    body: trimmedBody,
    createdAt: draft.createdAt,
  });
  return {
    ok: true,
    annotation: { ...annotation, replies: [...annotation.replies, reply] },
  };
}

export type AnnotationFilterStatus = "all" | AnnotationStatus;

export interface AnnotationSummary {
  readonly total: number;
  readonly byStatus: Readonly<Record<AnnotationStatus, number>>;
  readonly staleAnchorIds: readonly string[];
  readonly conflictIds: readonly string[];
}

export function summarizeAnnotations(
  annotations: readonly InlineAnnotation[],
  sceneText: string,
): AnnotationSummary {
  const byStatus: Record<AnnotationStatus, number> = { pending: 0, resolved: 0, intentional: 0 };
  const staleAnchorIds: string[] = [];
  for (const annotation of annotations) {
    byStatus[annotation.status] += 1;
    const validation = validateAnnotationOffsets(
      sceneText,
      annotation.startOffset,
      annotation.endOffset,
      annotation.anchorHash,
    );
    if (!validation.valid) {
      staleAnchorIds.push(annotation.annotationId);
    }
  }
  const conflictIds = new Set<string>();
  for (const conflict of detectAnnotationConflicts(annotations)) {
    conflictIds.add(conflict.first.annotationId);
    conflictIds.add(conflict.second.annotationId);
  }
  return {
    total: annotations.length,
    byStatus,
    staleAnchorIds,
    conflictIds: [...conflictIds],
  };
}

export function listAnnotationsByStatus(
  annotations: readonly InlineAnnotation[],
  filter: AnnotationFilterStatus,
): readonly InlineAnnotation[] {
  const ordered = [...annotations].sort((left, right) =>
    left.startOffset !== right.startOffset
      ? left.startOffset - right.startOffset
      : left.endOffset - right.endOffset,
  );
  return filter === "all" ? ordered : ordered.filter((annotation) => annotation.status === filter);
}

export interface AnnotationJumpTarget {
  readonly annotationId: string;
  readonly fromOffset: number;
  readonly toOffset: number;
}

export function buildAnnotationJumpTarget(annotation: InlineAnnotation): AnnotationJumpTarget {
  return {
    annotationId: annotation.annotationId,
    fromOffset: annotation.startOffset,
    toOffset: annotation.endOffset,
  };
}
