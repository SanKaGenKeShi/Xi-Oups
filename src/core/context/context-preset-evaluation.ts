import { z } from "zod";
import { assembleContextSnapshot, type AssembleContextInput } from "./context-assembler-base";
import {
  ContextSegmentSchema,
  ContextSnapshotSchema,
  estimateChineseTokens,
  type ContextSegment,
} from "./context-snapshot";
import { ContextPresetSchema } from "./context-preset-store";

/**
 * 固定段包含角色卡、知识边界与关系状态；预设的排除列表与预算裁剪均不得移除它们。
 * 这里的层标识沿用上下文装配器的 `layer-<层名>` 段 ID 约定，不引入第二套命名。
 */
export const CONTEXT_PROTECTED_LAYERS: readonly string[] = [
  "project-setting",
  "viewpoint-full-card",
  "relation-state",
];

export const ContextPresetEvaluationInputSchema = z.strictObject({
  snapshotId: z.string().min(1),
  modelId: z.string().min(1),
  tokenBudget: z.number().int().positive(),
  reservedOutputTokens: z.number().int().nonnegative().optional(),
  segments: z.array(ContextSegmentSchema),
  preset: ContextPresetSchema,
  protectedSegmentIds: z.array(z.string().min(1)).prefault([]),
});
export type ContextPresetEvaluationInput = z.infer<typeof ContextPresetEvaluationInputSchema>;

export const ContextPresetEvaluationSchema = z.strictObject({
  snapshot: ContextSnapshotSchema,
  promptText: z.string(),
  includedSegmentIds: z.array(z.string().min(1)),
  excludedSegmentIds: z.array(z.string().min(1)),
  protectedSegmentIds: z.array(z.string().min(1)),
  ignoredExcludedSegmentIds: z.array(z.string().min(1)),
});
export type ContextPresetEvaluation = z.infer<typeof ContextPresetEvaluationSchema>;

function segmentIdAliases(segmentId: string): readonly string[] {
  const bareId = segmentId.startsWith("layer-") ? segmentId.slice("layer-".length) : segmentId;
  return bareId === segmentId ? [segmentId] : [segmentId, bareId];
}

function isProtectedSegment(segment: ContextSegment, protectedIds: ReadonlySet<string>): boolean {
  if (protectedIds.has(segment.segmentId)) {
    return true;
  }
  if (segmentIdAliases(segment.segmentId).some((alias) => protectedIds.has(alias))) {
    return true;
  }
  const aliases = segmentIdAliases(segment.segmentId);
  return CONTEXT_PROTECTED_LAYERS.some((layer) => aliases.includes(`layer-${layer}`) || aliases.includes(layer));
}

/**
 * 上下文预设的纯求值：排除段按 ID 或来源标签过滤（兼容裸层名与 layer- 前缀），
 * 固定段与受保护层始终保留且不可裁，最终 token 预算裁剪交给 assembleContextSnapshot；
 * 返回的 promptText 与 snapshot.includedSegments 同源，确保上下文预览即实际发送内容。
 */
export function evaluateContextPreset(input: ContextPresetEvaluationInput): ContextPresetEvaluation {
  const validated = ContextPresetEvaluationInputSchema.parse(input);
  const fixedIds = new Set(validated.preset.fixedSegmentIds);
  const excludedKeys = new Set(validated.preset.excludedSegmentIds);
  const protectedIds = new Set([
    ...validated.preset.fixedSegmentIds,
    ...validated.protectedSegmentIds,
  ]);

  const includedSource: ContextSegment[] = [];
  const excludedSource: ContextSegment[] = [];
  const ignoredExcludedSegmentIds: string[] = [];

  for (const segment of validated.segments) {
    const protectedSegment = isProtectedSegment(segment, protectedIds);
    const aliases = segmentIdAliases(segment.segmentId);
    const excludedByPreset =
      aliases.some((alias) => excludedKeys.has(alias)) ||
      excludedKeys.has(segment.sourceLabel);
    if (excludedByPreset && protectedSegment) {
      ignoredExcludedSegmentIds.push(segment.segmentId);
    }
    const prepared = ContextSegmentSchema.parse({
      ...segment,
      indivisible: protectedSegment || fixedIds.has(segment.segmentId) || segment.indivisible,
    });
    if (excludedByPreset && !protectedSegment) {
      excludedSource.push(prepared);
    } else {
      includedSource.push(prepared);
    }
  }

  const reservedOutputTokens =
    validated.preset.reservedOutputTokens ??
    validated.reservedOutputTokens ??
    Math.ceil(validated.preset.tokenBudget * 0.15);
  const availableTokens = validated.preset.tokenBudget - reservedOutputTokens;
  if (availableTokens <= 0) {
    throw new RangeError("tokenBudget must exceed reservedOutputTokens");
  }
  const protectedTokens = includedSource
    .filter((segment) => isProtectedSegment(segment, protectedIds))
    .reduce((total, segment) => total + estimateChineseTokens(segment.text), 0);
  if (protectedTokens > availableTokens) {
    throw new RangeError("固定段与受保护段超出 token 预算，不能裁剪受保护内容");
  }

  const assembleInput: AssembleContextInput = {
    snapshotId: validated.snapshotId,
    modelId: validated.modelId,
    tokenBudget: validated.preset.tokenBudget,
    reservedOutputTokens,
    segments: includedSource,
  };
  const assembled = assembleContextSnapshot(assembleInput);
  const excludedSegmentIds = [...new Set([
    ...assembled.excludedSegmentIds,
    ...excludedSource.map((segment) => segment.segmentId),
  ])];
  const excludedIdSet = new Set(excludedSegmentIds);
  const includedSegments = assembled.includedSegments.filter(
    (segment) => !excludedIdSet.has(segment.segmentId),
  );
  const excludedSegments = [...assembled.excludedSegments];
  for (const segment of excludedSource) {
    if (!excludedSegments.some((item) => item.segmentId === segment.segmentId)) {
      excludedSegments.push(segment);
    }
  }
  const snapshot = ContextSnapshotSchema.parse({
    ...assembled,
    includedSegments,
    excludedSegmentIds,
    excludedSegments,
  });
  const promptText = includedSegments
    .map((segment) => `[${segment.sourceLabel}]\n${segment.text}`)
    .join("\n\n");

  return ContextPresetEvaluationSchema.parse({
    snapshot,
    promptText,
    includedSegmentIds: includedSegments.map((segment) => segment.segmentId),
    excludedSegmentIds,
    protectedSegmentIds: validated.segments
      .filter((segment) => isProtectedSegment(segment, protectedIds))
      .map((segment) => segment.segmentId),
    ignoredExcludedSegmentIds,
  });
}
