import { estimateChineseTokens, type ContextSegment, type ContextSnapshot } from '../../core/context/context-snapshot';
import type { ContextPresetSettings } from './context-preset-ui';

export interface OrderedContextSegment {
  readonly segment: ContextSegment;
  readonly estimatedTokens: number;
  readonly isIncluded: boolean;
}

function describeSegment(segmentId: string): ContextSegment {
  return {
    segmentId,
    sourceLabel: '已按预算裁剪',
    priority: 0,
    text: '',
    indivisible: false,
  };
}

/** 预览顺序必须与 assembleContextSnapshot 输出的发送顺序一致，不得按优先级二次重排。 */
export function sortContextSegmentsForPreview(
  snapshot: ContextSnapshot,
  originalSegments: readonly ContextSegment[] = [],
  presetSettings?: ContextPresetSettings,
): readonly OrderedContextSegment[] {
  const excludedSegmentsById = new Map(
    (snapshot.excludedSegments ?? []).map((segment) => [segment.segmentId, segment]),
  );
  const originalSegmentsById = new Map(
    originalSegments.map((segment) => [segment.segmentId, segment]),
  );
  const manuallyExcludedIds = new Set(presetSettings?.excludedSegmentIds ?? []);
  const snapshotExcludedIds = new Set(snapshot.excludedSegmentIds);

  const included = snapshot.includedSegments
    .filter((segment) => !manuallyExcludedIds.has(segment.segmentId))
    .map((segment) => ({
      segment,
      estimatedTokens: segment.estimatedTokens ?? estimateChineseTokens(segment.text),
      isIncluded: true,
    }));

  const allExcludedIds = [
    ...snapshot.excludedSegmentIds,
    ...(presetSettings?.excludedSegmentIds ?? []).filter(
      (segmentId) => !snapshotExcludedIds.has(segmentId),
    ),
  ];

  const excluded = allExcludedIds.map((segmentId) => {
    const segment =
      excludedSegmentsById.get(segmentId) ??
      originalSegmentsById.get(segmentId) ??
      describeSegment(segmentId);
    return {
      segment,
      estimatedTokens: segment.estimatedTokens ?? estimateChineseTokens(segment.text),
      isIncluded: false,
    };
  });

  return [...included, ...excluded];
}

export function totalSnapshotTokens(orderedSegments: readonly OrderedContextSegment[]): number {
  return orderedSegments
    .filter((entry) => entry.isIncluded)
    .reduce((total, entry) => total + entry.estimatedTokens, 0);
}
