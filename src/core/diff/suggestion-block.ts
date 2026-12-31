import { z } from "zod";

const StableIdSchema = z.uuidv7();

export const SuggestionOriginSchema = z.enum(["ai", "manual"]);
export type SuggestionOrigin = z.infer<typeof SuggestionOriginSchema>;

export const SuggestionStatusSchema = z.enum([
  "pending",
  "accepted",
  "rejected",
  "partially_accepted",
]);
export type SuggestionStatus = z.infer<typeof SuggestionStatusSchema>;

export const SuggestionSegmentSchema = z.object({
  segmentId: StableIdSchema,
  originalText: z.string(),
  suggestedText: z.string(),
  status: SuggestionStatusSchema.default("pending"),
});
export type SuggestionSegment = z.infer<typeof SuggestionSegmentSchema>;

export const SuggestionBlockSchema = z.object({
  id: StableIdSchema,
  sceneId: StableIdSchema,
  originalText: z.string(),
  suggestedText: z.string(),
  segments: z.array(SuggestionSegmentSchema).default([]),
  status: SuggestionStatusSchema.default("pending"),
  origin: SuggestionOriginSchema,
  snapshotBeforeAcceptance: z.string().nullable().default(null),
  acceptedText: z.string().nullable().default(null),
});
export type SuggestionBlock = z.infer<typeof SuggestionBlockSchema>;

export interface PartialAcceptance {
  readonly acceptedText: string;
  readonly status: "accepted" | "partially_accepted" | "rejected";
  readonly acceptedSegmentIds: readonly string[];
  readonly rejectedSegmentIds: readonly string[];
}

function locateUniqueOccurrence(originalText: string, segmentText: string): number {
  if (segmentText.length === 0) {
    return -1;
  }
  const firstMatch = originalText.indexOf(segmentText);
  if (firstMatch === -1) {
    return -1;
  }
  return firstMatch === originalText.lastIndexOf(segmentText) ? firstMatch : -1;
}

export function applyPartialSuggestion(
  block: SuggestionBlock,
  acceptedSegmentIds: readonly string[],
): PartialAcceptance {
  const acceptedIdSet = new Set(acceptedSegmentIds);
  const orderedMatches: { start: number; end: number; replacement: string; segmentId: string }[] = [];

  for (const segment of block.segments) {
    const start = locateUniqueOccurrence(block.originalText, segment.originalText);
    if (start === -1) {
      throw new Error(`建议块片段 ${segment.segmentId} 在原文中缺失或不唯一`);
    }
    if (acceptedIdSet.has(segment.segmentId)) {
      orderedMatches.push({
        start,
        end: start + segment.originalText.length,
        replacement: segment.suggestedText,
        segmentId: segment.segmentId,
      });
    }
  }

  orderedMatches.sort((left, right) => left.start - right.start);
  for (let index = 1; index < orderedMatches.length; index += 1) {
    if (orderedMatches[index].start < orderedMatches[index - 1].end) {
      throw new Error("建议块片段区间重叠，无法逐段部分采纳");
    }
  }

  let acceptedText = "";
  let cursor = 0;
  for (const match of orderedMatches) {
    acceptedText += block.originalText.slice(cursor, match.start) + match.replacement;
    cursor = match.end;
  }
  acceptedText += block.originalText.slice(cursor);

  const acceptedCount = orderedMatches.length;
  const status =
    acceptedCount === 0
      ? "rejected"
      : acceptedCount === block.segments.length
        ? "accepted"
        : "partially_accepted";

  return {
    acceptedText,
    status,
    acceptedSegmentIds: orderedMatches.map((match) => match.segmentId),
    rejectedSegmentIds: block.segments
      .filter((segment) => !acceptedIdSet.has(segment.segmentId))
      .map((segment) => segment.segmentId),
  };
}

export function markSnapshotBeforeAcceptance(
  block: SuggestionBlock,
  snapshotId: string,
): SuggestionBlock {
  return {
    ...block,
    snapshotBeforeAcceptance: snapshotId,
  };
}
