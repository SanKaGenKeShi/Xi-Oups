import { z } from 'zod';

export const ContextPrioritySchema = z.number().int().min(0).max(100);

export const ContextSegmentSchema = z.object({
  segmentId: z.string().min(1),
  sourceLabel: z.string().min(1),
  priority: ContextPrioritySchema,
  text: z.string(),
  indivisible: z.boolean(),
  estimatedTokens: z.number().int().nonnegative().optional(),
});
export type ContextSegment = z.infer<typeof ContextSegmentSchema>;

export const ContextSnapshotSchema = z.object({
  snapshotId: z.string().min(1),
  modelId: z.string().min(1),
  tokenBudget: z.number().int().positive(),
  includedSegments: z.array(ContextSegmentSchema),
  excludedSegmentIds: z.array(z.string()),
  excludedSegments: z.array(ContextSegmentSchema).default([]),
  reservedOutputTokens: z.number().int().nonnegative(),
});
export type ContextSnapshot = z.infer<typeof ContextSnapshotSchema>;

export function estimateChineseTokens(text: string): number {
  let hanCount = 0;
  let otherCount = 0;
  for (const character of text) {
    if (/\p{Script=Han}/u.test(character)) {
      hanCount += 1;
    } else {
      otherCount += 1;
    }
  }
  return Math.ceil(hanCount / 1.4 + otherCount / 3);
}
