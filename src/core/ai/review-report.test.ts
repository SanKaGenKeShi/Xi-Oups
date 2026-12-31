import { describe, expect, it } from "vitest";
import {
  mapReviewIssueToSuggestion,
  ReviewDimensionSchema,
  ReviewIssueSchema,
  ReviewReportSchema,
  type ReviewIssue,
} from "./review-report";

function makeIssue(overrides: Partial<ReviewIssue> = {}): ReviewIssue {
  return ReviewIssueSchema.parse({
    issueId: "issue-1",
    dimension: "viewpoint",
    severity: "error",
    sceneId: "0198e5c0-0000-7000-8000-000000000002",
    narrativeAnchor: "第三章·夜雨",
    excerpt: "沈砚看见城主在密室里点头",
    explanation: "该场景视点为沈砚，他尚不知城主身在密室",
    suggestedRevision: "沈砚听见门外传来一声轻响",
    suppressionKey: "viewpoint:scene-3",
    ...overrides,
  });
}

describe("AI 综合审稿六维报告", () => {
  it("严格约束六个维度且列出动机/逻辑/设定/节奏/对白/视角", () => {
    expect(ReviewDimensionSchema.options).toEqual([
      "motivation",
      "logic",
      "setting",
      "pacing",
      "dialogue",
      "viewpoint",
    ]);
    expect(() =>
      ReviewReportSchema.parse({
        reportId: "report-1",
        operationId: "op-1",
        projectId: "project-changyelu",
        generatedAt: "2026-12-31T10:00:00.000Z",
        dimensions: ["motivation", "logic", "setting", "pacing", "dialogue", "viewpoint"],
        issues: [makeIssue()],
        summary: "仅发现一处视点越界",
        unexpected: true,
      }),
    ).toThrow();
  });

  it("问题转建议块产出 pending 且采纳前快照为空，不写真源", () => {
    const issue = makeIssue();
    const mapping = mapReviewIssueToSuggestion(issue, "0198e5c0-0000-7000-8000-000000000003");

    expect(mapping.sceneId).toBe(issue.sceneId);
    expect(mapping.suggestionBlock.status).toBe("pending");
    expect(mapping.suggestionBlock.origin).toBe("ai");
    expect(mapping.suggestionBlock.snapshotBeforeAcceptance).toBeNull();
    expect(mapping.suggestionBlock.originalText).toContain("沈砚");
    expect(mapping.suggestionBlock.suggestedText).toContain("轻响");
  });
});
