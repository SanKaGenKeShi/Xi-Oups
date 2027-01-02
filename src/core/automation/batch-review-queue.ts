export const AUTOMATION_REVIEW_SEVERITIES = ["info", "warning", "high"] as const;
export type AutomationReviewSeverity = (typeof AUTOMATION_REVIEW_SEVERITIES)[number];

export const AUTOMATION_REVIEW_CATEGORIES = [
  "automation_candidate",
  "write_gate",
  "ai_suggestion",
  "card_change",
  "review_issue",
] as const;
export type AutomationReviewCategory = (typeof AUTOMATION_REVIEW_CATEGORIES)[number];

export interface AutomationReviewQueueItem {
  readonly itemId: string;
  readonly category: AutomationReviewCategory;
  readonly severity: AutomationReviewSeverity;
  readonly ruleId: string | null;
  readonly sourceEventType: string;
  readonly sourceEventId: string;
  readonly actionKind: string;
  readonly writesSourceOfTruth: false;
  readonly requiresHumanConfirmation: true;
  readonly reviewNote: string;
  readonly severityReason: string;
}

export interface AutomationReviewQueueInput {
  readonly eventType: string;
  readonly eventId: string;
  readonly candidates: readonly {
    readonly idempotencyKey: string;
    readonly ruleId: string;
    readonly kind: string;
    readonly reason: string;
  }[];
  readonly writeGates: readonly {
    readonly idempotencyKey: string;
    readonly ruleId: string;
    readonly kind: string;
    readonly reason: string;
  }[];
}

const REVIEW_SEVERITY_ORDER: Readonly<Record<AutomationReviewSeverity, number>> = {
  info: 0,
  warning: 1,
  high: 2,
};

const WRITE_GATE_CATEGORY_BY_EVENT: Readonly<Record<string, AutomationReviewCategory>> = {
  scene_saved: "automation_candidate",
  card_updated: "card_change",
  status_changed: "automation_candidate",
  ai_accepted: "ai_suggestion",
  snapshot_created: "automation_candidate",
  review_issue_raised: "review_issue",
};

const CANDIDATE_CATEGORY_BY_EVENT: Readonly<Record<string, AutomationReviewCategory>> = {
  scene_saved: "automation_candidate",
  card_updated: "card_change",
  status_changed: "automation_candidate",
  ai_accepted: "ai_suggestion",
  snapshot_created: "automation_candidate",
  review_issue_raised: "review_issue",
};

export function compareAutomationReviewSeverity(
  left: AutomationReviewSeverity,
  right: AutomationReviewSeverity,
): number {
  return REVIEW_SEVERITY_ORDER[left] - REVIEW_SEVERITY_ORDER[right];
}

/**
 * 写真源的动作永远只升级为人工裁决条目，不产生可执行写入；
 * 严重级别只决定审阅排序与提示强度，不改变人工最终裁决。
 */
export function buildAutomationReviewQueueItems(
  input: AutomationReviewQueueInput,
): readonly AutomationReviewQueueItem[] {
  const seenIds = new Set<string>();
  const items: AutomationReviewQueueItem[] = [];

  for (const gate of input.writeGates) {
    const itemId = `${gate.idempotencyKey}:write-gate:${gate.kind}`;
    if (seenIds.has(itemId)) continue;
    seenIds.add(itemId);
    items.push({
      itemId,
      category: "write_gate",
      severity: "high",
      ruleId: gate.ruleId,
      sourceEventType: input.eventType,
      sourceEventId: input.eventId,
      actionKind: gate.kind,
      writesSourceOfTruth: false,
      requiresHumanConfirmation: true,
      reviewNote: `写真源动作被拦截（${gate.kind}）：须人工确认，不自动改正文或卡片`,
      severityReason: gate.reason,
    });
  }

  for (const candidate of input.candidates) {
    const itemId = candidate.idempotencyKey;
    if (seenIds.has(itemId)) continue;
    seenIds.add(itemId);
    const category = CANDIDATE_CATEGORY_BY_EVENT[input.eventType] ?? "automation_candidate";
    const severity: AutomationReviewSeverity =
      input.eventType === "review_issue_raised" || category === "card_change"
        ? "warning"
        : "info";
    items.push({
      itemId,
      category,
      severity,
      ruleId: candidate.ruleId,
      sourceEventType: input.eventType,
      sourceEventId: input.eventId,
      actionKind: candidate.kind,
      writesSourceOfTruth: false,
      requiresHumanConfirmation: true,
      reviewNote: `自动化候选（${candidate.kind}）：须人工确认，不写真源`,
      severityReason: candidate.reason,
    });
  }

  return items.sort((left, right) => {
    const bySeverity = compareAutomationReviewSeverity(right.severity, left.severity);
    return bySeverity !== 0 ? bySeverity : (left.itemId < right.itemId ? -1 : left.itemId > right.itemId ? 1 : 0);
  });
}

export function groupAutomationReviewQueueItems(
  items: readonly AutomationReviewQueueItem[],
): Readonly<Record<AutomationReviewCategory, readonly AutomationReviewQueueItem[]>> {
  const grouped: Record<AutomationReviewCategory, AutomationReviewQueueItem[]> = {
    automation_candidate: [],
    write_gate: [],
    ai_suggestion: [],
    card_change: [],
    review_issue: [],
  };
  for (const item of items) {
    grouped[item.category].push(item);
  }
  return grouped;
}

export function describeAutomationWriteGateCategory(eventType: string): AutomationReviewCategory {
  return WRITE_GATE_CATEGORY_BY_EVENT[eventType] ?? "automation_candidate";
}
