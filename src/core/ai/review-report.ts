import { z } from "zod";
import { SuggestionBlockSchema, type SuggestionBlock } from "../diff/suggestion-block";

export const ReviewDimensionSchema = z.enum([
  "motivation",
  "logic",
  "setting",
  "pacing",
  "dialogue",
  "viewpoint",
]);
export type ReviewDimension = z.infer<typeof ReviewDimensionSchema>;

export const ReviewDimensionLabels: Readonly<Record<ReviewDimension, string>> = {
  motivation: "动机",
  logic: "逻辑",
  setting: "设定",
  pacing: "节奏",
  dialogue: "对白",
  viewpoint: "视角",
};

export const ReviewIssueSchema = z.strictObject({
  issueId: z.string().min(1),
  dimension: ReviewDimensionSchema,
  severity: z.enum(["error", "warning", "info"]),
  sceneId: z.string().min(1),
  narrativeAnchor: z.string().min(1),
  excerpt: z.string(),
  explanation: z.string().min(1),
  suggestedRevision: z.string(),
  suppressionKey: z.string().min(1).nullable(),
});
export type ReviewIssue = z.infer<typeof ReviewIssueSchema>;

export const ReviewReportSchema = z.strictObject({
  reportId: z.string().min(1),
  operationId: z.string().min(1),
  projectId: z.string().min(1),
  generatedAt: z.iso.datetime(),
  dimensions: z.array(ReviewDimensionSchema).length(6),
  issues: z.array(ReviewIssueSchema),
  summary: z.string(),
});
export type ReviewReport = z.infer<typeof ReviewReportSchema>;

export interface ReviewIssueSuggestionMapping {
  readonly sceneId: string;
  readonly suggestionBlock: SuggestionBlock;
}

/**
 * 审稿问题转建议块时只允许产出待确认对象；采纳前快照由人工采纳流程另行标记，
 * 绝不在这里写回正文真源。
 */
export function mapReviewIssueToSuggestion(
  issue: ReviewIssue,
  suggestionId: string,
): ReviewIssueSuggestionMapping {
  const validated = ReviewIssueSchema.parse(issue);
  const suggestionBlock = SuggestionBlockSchema.parse({
    id: suggestionId,
    sceneId: validated.sceneId,
    originalText: validated.excerpt,
    suggestedText: validated.suggestedRevision,
    segments: [],
    status: "pending",
    origin: "ai",
    snapshotBeforeAcceptance: null,
    acceptedText: null,
  });
  return { sceneId: validated.sceneId, suggestionBlock };
}
