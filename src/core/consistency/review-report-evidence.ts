import { z } from "zod";
import { ReviewDimensionSchema } from "../ai";
import { countDialogueLines, countNarrativeWords, countSceneChanges, diagnosePacing } from "./pacing-diagnostics";
import type { ConsistencyIssue, SceneTimelineEntry } from "./rule-engine";

export const ReviewEvidenceDimensionSchema = ReviewDimensionSchema;
export type ReviewEvidenceDimension = z.infer<typeof ReviewEvidenceDimensionSchema>;

export const ReviewEvidenceSceneStatsSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
  wordCount: z.number().int().nonnegative(),
  dialogueLines: z.number().int().nonnegative(),
  sceneChanges: z.number().int().nonnegative(),
  excerpt: z.string(),
});
export type ReviewEvidenceSceneStats = z.infer<typeof ReviewEvidenceSceneStatsSchema>;

export const ReviewEvidenceIssueSchema = z.object({
  issue: z.custom<ConsistencyIssue>(),
  dimension: ReviewEvidenceDimensionSchema,
  sceneId: z.string().nullable(),
  narrativeOrder: z.number().int().nonnegative(),
  suppressionKey: z.string().min(1),
  canLocateOriginal: z.boolean(),
  canConvertToSuggestion: z.boolean(),
  suggestedRevision: z.string().default(""),
  excerpt: z.string().default(""),
});
export type ReviewEvidenceIssue = z.infer<typeof ReviewEvidenceIssueSchema>;

export const ReviewEvidenceInputSchema = z.object({
  projectId: z.string().min(1),
  scenes: z.array(ReviewEvidenceSceneStatsSchema),
  issues: z.array(z.custom<ConsistencyIssue>()),
  pacingThresholds: z.custom<import("./pacing-diagnostics").PacingThresholds>().optional(),
  generatedAt: z.string().min(1),
});
export type ReviewEvidenceInput = z.infer<typeof ReviewEvidenceInputSchema>;

export const ReviewEvidenceReportSchema = z.object({
  projectId: z.string().min(1),
  generatedAt: z.string().min(1),
  dimensions: z.array(ReviewEvidenceDimensionSchema).length(6),
  sceneStats: z.array(ReviewEvidenceSceneStatsSchema),
  issues: z.array(ReviewEvidenceIssueSchema),
  pacingDiagnostics: z.custom<import("./pacing-diagnostics").PacingReport>(),
  summary: z.string(),
});
export type ReviewEvidenceReport = z.infer<typeof ReviewEvidenceReportSchema>;

const DIMENSION_ORDER: readonly ReviewEvidenceDimension[] = [
  "motivation",
  "logic",
  "setting",
  "pacing",
  "dialogue",
  "viewpoint",
];

const RULE_DIMENSION: Readonly<Record<string, ReviewEvidenceDimension>> = {
  "f7.1.deceased-appearance": "logic",
  "f7.1.name-alias-spelling": "dialogue",
  "f7.1.time-inversion": "logic",
  "f7.1.item-possession-conflict": "setting",
  "f7.2.knowledge-boundary": "viewpoint",
  "f7.3.overdue-foreshadow": "logic",
  "f7.3.recovery-contradiction": "logic",
};

function excerptAround(hit: string, text: string): string {
  if (hit.length === 0) {
    return "";
  }
  const offset = text.indexOf(hit);
  if (offset < 0) {
    return "";
  }
  const start = Math.max(0, offset - 18);
  const end = Math.min(text.length, offset + hit.length + 18);
  return text.slice(start, end);
}

export function classifyConsistencyIssueDimension(
  issue: ConsistencyIssue,
): ReviewEvidenceDimension {
  return RULE_DIMENSION[issue.ruleId] ?? "logic";
}

/** 仅汇总本地一致性问题与真实正文统计；不生成 AI 结论，也不把 suggestion 写成真源。 */
export function buildReviewEvidenceReport(
  input: ReviewEvidenceInput,
  sceneTexts: Readonly<Record<string, string>>,
  scenes: readonly SceneTimelineEntry[] = [],
): ReviewEvidenceReport {
  const parsed = ReviewEvidenceInputSchema.parse(input);
  const orderedStats = [...parsed.scenes].sort(
    (left, right) => left.narrativeOrder - right.narrativeOrder ||
      (left.sceneId < right.sceneId ? -1 : left.sceneId > right.sceneId ? 1 : 0),
  );
  const sceneOrderById = new Map<string, number>();
  for (const scene of scenes) {
    sceneOrderById.set(scene.sceneId, scene.narrativeOrder);
  }
  for (const stat of orderedStats) {
    sceneOrderById.set(stat.sceneId, stat.narrativeOrder);
  }

  const evidenceIssues: ReviewEvidenceIssue[] = parsed.issues.map((issue) => {
    const text = sceneTexts[issue.sceneId ?? ""] ?? "";
    const surfaceForm = issue.evidence.surfaceForm ?? "";
    const excerpt = excerptAround(surfaceForm, text);
    const sceneId = issue.sceneId;
    const resolvedOrder = sceneId === null ? issue.narrativeOrder : sceneOrderById.get(sceneId) ?? issue.narrativeOrder;
    return {
      issue,
      dimension: classifyConsistencyIssueDimension(issue),
      sceneId,
      narrativeOrder: resolvedOrder,
      suppressionKey: issue.suppressionKey,
      canLocateOriginal: sceneId !== null || scenes.some((scene) => scene.narrativeOrder === issue.narrativeOrder),
      canConvertToSuggestion: excerpt.length > 0 && surfaceForm.length > 0,
      suggestedRevision: "",
      excerpt,
    };
  });

  const pacingReport = diagnosePacing(
    orderedStats.map((stat) => ({
      sceneId: stat.sceneId,
      chapterLabel: stat.sceneId,
      narrativeOrder: stat.narrativeOrder,
      text: sceneTexts[stat.sceneId] ?? "",
      tension: null,
      viewpointCharacterId: null,
    })),
    parsed.pacingThresholds,
  );

  const errors = evidenceIssues.filter((entry) => entry.issue.severity === "error").length;
  const warnings = evidenceIssues.filter((entry) => entry.issue.severity === "warning").length;
  const info = evidenceIssues.filter((entry) => entry.issue.severity === "info").length;
  const summary = `本地证据汇总：错误 ${errors} / 警告 ${warnings} / 提示 ${info}；统计场景 ${orderedStats.length} 处；节奏诊断 ${pacingReport.diagnostics.length} 条。未调用 AI，未生成改写结论。`;

  return ReviewEvidenceReportSchema.parse({
    projectId: parsed.projectId,
    generatedAt: parsed.generatedAt,
    dimensions: [...DIMENSION_ORDER],
    sceneStats: orderedStats,
    issues: evidenceIssues,
    pacingDiagnostics: pacingReport,
    summary,
  });
}

/** 从真实场景正文派生统计；字数按中文单字、英文单词口径，与节奏诊断保持一致。 */
export function buildReviewSceneStats(
  sceneTexts: Readonly<Record<string, string>>,
  scenes: readonly SceneTimelineEntry[],
): ReviewEvidenceSceneStats[] {
  return scenes.map((scene) => {
    const text = sceneTexts[scene.sceneId] ?? "";
    return ReviewEvidenceSceneStatsSchema.parse({
      sceneId: scene.sceneId,
      narrativeOrder: scene.narrativeOrder,
      wordCount: countNarrativeWords(text),
      dialogueLines: countDialogueLines(text),
      sceneChanges: countSceneChanges(text),
      excerpt: text.slice(0, 80),
    });
  });
}
