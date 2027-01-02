import { z } from "zod";
import { hardConsistencyRules } from "./hard-rules";
import { foreshadowConsistencyRules } from "./foreshadow-rules";
import { knowledgeBoundaryRule } from "./knowledge-boundary-rules";
import {
  ReviewBundleInputSchema,
  buildConsistencyCheckInput,
  buildReviewIssueSummary,
  reviewIssueCounts,
  type ReviewBundleInput,
  type ReviewIssue,
} from "./review-inputs";
import {
  RulePolicySchema,
  type RulePolicy,
  runConsistencyRules,
  type ConsistencyRule,
  type RuleSeverity,
} from "./rule-engine";
import { RuleSettingSchema } from "./rule-settings";

export const BookScanModeSchema = z.enum(["light", "full"]);
export type BookScanMode = z.infer<typeof BookScanModeSchema>;

export const BookScanOptionsSchema = z.object({
  mode: BookScanModeSchema.default("full"),
  batchSize: z.number().int().positive().default(20),
  page: z.number().int().nonnegative().default(0),
  pageSize: z.number().int().positive().default(50),
  policy: RulePolicySchema.optional(),
  settings: z.array(RuleSettingSchema).optional(),
});
export type BookScanOptions = z.input<typeof BookScanOptionsSchema>;

export const BookScanProgressSchema = z.object({
  mode: BookScanModeSchema,
  totalScenes: z.number().int().nonnegative(),
  processedBatches: z.number().int().nonnegative(),
  totalBatches: z.number().int().nonnegative(),
  page: z.number().int().nonnegative(),
  pageSize: z.number().int().positive(),
  totalIssueCount: z.number().int().nonnegative(),
  hasMorePages: z.boolean(),
});
export type BookScanProgress = z.infer<typeof BookScanProgressSchema>;

export const LocatableBookIssueSchema = z.object({
  issue: z.custom<ReviewIssue>(),
  sceneId: z.string().nullable(),
  narrativeOrder: z.number().int().nonnegative(),
  sceneTitle: z.string().nullable(),
  suppressionKey: z.string().min(1),
})
export type LocatableBookIssue = z.infer<typeof LocatableBookIssueSchema>;

export const BookScanReportSchema = z.object({
  mode: BookScanModeSchema,
  issues: z.array(z.custom<ReviewIssue>()),
  locatableIssues: z.array(LocatableBookIssueSchema),
  issuesBySeverity: z.object({
    error: z.array(z.custom<ReviewIssue>()),
    warning: z.array(z.custom<ReviewIssue>()),
    info: z.array(z.custom<ReviewIssue>()),
  }),
  counts: z.object({ error: z.number(), warning: z.number(), info: z.number() }),
  suppressionKeys: z.array(z.string()),
  progress: BookScanProgressSchema,
});
export type BookScanReport = z.infer<typeof BookScanReportSchema>;

const LIGHT_RULE_IDS = new Set([
  "f7.1.deceased-appearance",
  "f7.1.name-alias-spelling",
  "f7.1.item-possession-conflict",
]);

function activeRules(
  mode: z.infer<typeof BookScanModeSchema>,
): readonly ConsistencyRule[] {
  const fullRules: readonly ConsistencyRule[] = [
    ...hardConsistencyRules,
    knowledgeBoundaryRule,
    ...foreshadowConsistencyRules,
  ];
  return mode === "light"
    ? fullRules.filter((rule) => LIGHT_RULE_IDS.has(rule.id))
    : fullRules;
}

function sceneTitleByNodeId(
  bundle: ReviewBundleInput,
): Map<string, string> {
  const titles = new Map<string, string>();
  for (const node of bundle.nodes) {
    titles.set(node.sceneId, node.displayTitle);
  }
  return titles;
}

/**
 * 实时轻量模式只跑高频硬规则，全书批量模式跑全部规则；
 * 场景按 batchSize 分批聚合后交由 runConsistencyRules 统一应用开关、级别覆盖与抑制键。
 */
export function scanBookConsistency(
  bundle: ReviewBundleInput,
  options: BookScanOptions = {},
): BookScanReport {
  const parsedBundle = ReviewBundleInputSchema.parse(bundle);
  const parsedOptions = BookScanOptionsSchema.parse(options);
  const basePolicy: RulePolicy | undefined = parsedOptions.policy
    ? RulePolicySchema.parse(parsedOptions.policy)
    : undefined;
  const policy: RulePolicy | undefined = parsedOptions.settings
    ? {
        enabled: Object.fromEntries(parsedOptions.settings.map((setting) => [setting.ruleId, setting.enabled])),
        severityOverrides: Object.fromEntries(
          parsedOptions.settings.map((setting) => [setting.ruleId, setting.severity]),
        ),
        suppressedKeys: [...new Set([
          ...(basePolicy?.suppressedKeys ?? []),
          ...parsedOptions.settings.flatMap((setting) => setting.suppressedKeys),
        ])],
      }
    : basePolicy;
  const rules = activeRules(parsedOptions.mode);
  const orderedScenes = [...parsedBundle.scenes].sort(
    (left, right) => left.narrativeOrder - right.narrativeOrder ||
    (left.sceneId < right.sceneId ? -1 : left.sceneId > right.sceneId ? 1 : 0),
  );
  const totalBatches =
    orderedScenes.length === 0 ? 0 : Math.ceil(orderedScenes.length / parsedOptions.batchSize);
  const sceneTitles = sceneTitleByNodeId(parsedBundle);

  const collectedIssues: ReviewIssue[] = [];
  const seenKeys = new Set<string>();
  let processedBatches = 0;

  if (totalBatches === 0) {
    const summary = buildReviewIssueSummary(
      { ...parsedBundle, rules },
      policy,
    );
    for (const issue of summary.issues) {
      if (!seenKeys.has(issue.suppressionKey)) {
        seenKeys.add(issue.suppressionKey);
        collectedIssues.push(issue);
      }
    }
  } else {
    for (let batchStart = 0; batchStart < orderedScenes.length; batchStart += parsedOptions.batchSize) {
      const batchScenes = orderedScenes.slice(batchStart, batchStart + parsedOptions.batchSize);
      const batchOrder = new Set(batchScenes.map((scene) => scene.sceneId));
      const batchBundle: ReviewBundleInput = {
        ...parsedBundle,
        scenes: batchScenes,
        cards: {
          ...parsedBundle.cards,
          viewpointMentions: parsedBundle.cards.viewpointMentions.filter((mention) =>
            batchOrder.has(mention.sceneId),
          ),
          knowledgeMentions: parsedBundle.cards.knowledgeMentions.filter((mention) =>
            batchOrder.has(mention.sceneId),
          ),
        },
        rules,
      };
      const batchInput = buildConsistencyCheckInput(batchBundle);
      for (const issue of runConsistencyRules(rules, batchInput, policy)) {
        if (!seenKeys.has(issue.suppressionKey)) {
          seenKeys.add(issue.suppressionKey);
          collectedIssues.push(issue);
        }
      }
      processedBatches += 1;
    }
  }

  collectedIssues.sort(
    (left, right) =>
      left.narrativeOrder - right.narrativeOrder ||
      (left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0) ||
      (left.suppressionKey < right.suppressionKey ? -1 : 1),
  );

  const pageStart = parsedOptions.page * parsedOptions.pageSize;
  const pageIssues = collectedIssues.slice(pageStart, pageStart + parsedOptions.pageSize);
  const locatableIssues: LocatableBookIssue[] = pageIssues.map((issue) => ({
    issue,
    sceneId: issue.sceneId,
    narrativeOrder: issue.narrativeOrder,
    sceneTitle: issue.sceneId ? sceneTitles.get(issue.sceneId) ?? null : null,
    suppressionKey: issue.suppressionKey,
  }));
  const issuesBySeverity: Record<RuleSeverity, readonly ReviewIssue[]> = {
    error: pageIssues.filter((issue) => issue.severity === "error"),
    warning: pageIssues.filter((issue) => issue.severity === "warning"),
    info: pageIssues.filter((issue) => issue.severity === "info"),
  };
  const counts = reviewIssueCounts({
    issues: pageIssues,
    issuesBySeverity,
    suppressionKeys: [],
    scenes: [],
  });

  return BookScanReportSchema.parse({
    mode: parsedOptions.mode,
    issues: pageIssues,
    locatableIssues,
    issuesBySeverity,
    counts,
    suppressionKeys: [
      ...new Set([
        ...(policy?.suppressedKeys ?? []),
        ...collectedIssues.map((issue) => issue.suppressionKey),
      ]),
    ],
    progress: {
      mode: parsedOptions.mode,
      totalScenes: orderedScenes.length,
      processedBatches,
      totalBatches,
      page: parsedOptions.page,
      pageSize: parsedOptions.pageSize,
      totalIssueCount: collectedIssues.length,
      hasMorePages: pageStart + parsedOptions.pageSize < collectedIssues.length,
    },
  });
}
