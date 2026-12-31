import { estimateChineseTokens, type ContextSegment, type ContextSnapshot } from '../../core/context/context-snapshot';

export interface OrderedContextSegment {
  readonly segment: ContextSegment;
  readonly estimatedTokens: number;
  readonly isIncluded: boolean;
}

/** 预览顺序必须与 assembleContextSnapshot 输出的发送顺序一致，不得按优先级二次重排。 */
export function sortContextSegmentsForPreview(
  snapshot: ContextSnapshot,
  originalSegments: readonly ContextSegment[] = [],
): readonly OrderedContextSegment[] {
  const excludedSegmentsById = new Map(
    (snapshot.excludedSegments ?? []).map((segment) => [segment.segmentId, segment]),
  );
  const originalSegmentsById = new Map(
    originalSegments.map((segment) => [segment.segmentId, segment]),
  );

  return [
    ...snapshot.includedSegments.map((segment) => ({
      segment,
      estimatedTokens: segment.estimatedTokens ?? estimateChineseTokens(segment.text),
      isIncluded: true,
    })),
    ...snapshot.excludedSegmentIds.map((segmentId) => {
      const segment =
        excludedSegmentsById.get(segmentId) ??
        originalSegmentsById.get(segmentId) ?? {
          segmentId,
          sourceLabel: '已按预算裁剪',
          priority: 0,
          text: '',
          indivisible: false,
        };
      return {
        segment,
        estimatedTokens: segment.estimatedTokens ?? estimateChineseTokens(segment.text),
        isIncluded: false,
      };
    }),
  ];
}

export function totalSnapshotTokens(orderedSegments: readonly OrderedContextSegment[]): number {
  return orderedSegments
    .filter((entry) => entry.isIncluded)
    .reduce((total, entry) => total + entry.estimatedTokens, 0);
}
