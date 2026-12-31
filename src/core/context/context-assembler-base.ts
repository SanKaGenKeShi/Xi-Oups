import {
  ContextSegmentSchema,
  ContextSnapshotSchema,
  estimateChineseTokens,
  type ContextSegment,
  type ContextSnapshot,
} from './context-snapshot';

export interface AssembleContextInput {
  snapshotId: string;
  modelId: string;
  tokenBudget: number;
  reservedOutputTokens?: number;
  segments: ContextSegment[];
}

const DEFAULT_RESERVED_OUTPUT_RATIO = 0.15;

function compareForStablePrefix(first: ContextSegment, second: ContextSegment): number {
  return (
    Number(second.indivisible) - Number(first.indivisible) ||
    second.priority - first.priority ||
    second.sourceLabel.localeCompare(first.sourceLabel, 'zh-CN') ||
    first.segmentId.localeCompare(second.segmentId, 'zh-CN')
  );
}

export function assembleContextSnapshot(input: AssembleContextInput): ContextSnapshot {
  const reservedOutputTokens =
    input.reservedOutputTokens ??
    Math.ceil(input.tokenBudget * DEFAULT_RESERVED_OUTPUT_RATIO);
  const availableTokens = input.tokenBudget - reservedOutputTokens;
  if (availableTokens <= 0) {
    throw new RangeError('tokenBudget must exceed reservedOutputTokens');
  }

  const validatedSegments = input.segments.map((segment) =>
    ContextSegmentSchema.parse({
      ...segment,
      estimatedTokens: estimateChineseTokens(segment.text),
    }),
  );

  const included: ContextSegment[] = [];
  const excluded: ContextSegment[] = [];
  let usedTokens = 0;

  // 不可分段落按整段纳入或排除，避免裁断角色卡等原子内容。
  const fixedSegments = validatedSegments
    .filter((segment) => segment.indivisible)
    .sort(compareForStablePrefix);
  const elasticSegments = validatedSegments
    .filter((segment) => !segment.indivisible)
    .sort(compareForStablePrefix);

  for (const segment of fixedSegments) {
    const tokens = segment.estimatedTokens ?? 0;
    if (usedTokens + tokens <= availableTokens) {
      included.push(segment);
      usedTokens += tokens;
    } else {
      excluded.push(segment);
    }
  }

  for (const segment of elasticSegments) {
    const tokens = segment.estimatedTokens ?? 0;
    if (usedTokens + tokens <= availableTokens) {
      included.push(segment);
      usedTokens += tokens;
    } else {
      excluded.push(segment);
    }
  }

  // 稳定前缀置前提高缓存命中；排除段保留完整字段，使预览与真实发送内容同源。
  included.sort(compareForStablePrefix);
  excluded.sort(compareForStablePrefix);

  return ContextSnapshotSchema.parse({
    snapshotId: input.snapshotId,
    modelId: input.modelId,
    tokenBudget: input.tokenBudget,
    includedSegments: included,
    excludedSegmentIds: excluded.map((segment) => segment.segmentId),
    excludedSegments: excluded,
    reservedOutputTokens,
  });
}
