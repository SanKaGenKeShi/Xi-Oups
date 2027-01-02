import { z } from "zod";
import {
  AutomationRuleSchema,
  AutomationTaskStepSchema,
  buildAutomationIdempotencyKey,
  validateAutomationRule,
  type AutomationRule,
  type AutomationTaskStep,
} from "../ai/automation-rule";
import type { AutonomyLevel } from "./autonomy-policy";
import {
  BatchAutomationEventTypeSchema,
  resolveStoredTriggerEventType,
  type BatchAutomationEventType,
} from "./automation-events";

export const AutomationSeveritySchema = z.enum(["info", "warning", "high"]);
export type AutomationSeverity = z.infer<typeof AutomationSeveritySchema>;

export const BatchAutomationRuleSchema = z.strictObject({
  ruleId: z.string().min(1),
  projectId: z.string().min(1),
  displayName: z.string().min(1),
  enabled: z.boolean(),
  minAutonomyLevel: z.enum(["L2", "L3", "L4"]),
  triggerEventType: BatchAutomationEventTypeSchema,
  triggerProjectId: z.string().min(1).nullable(),
  debounceMs: z.number().int().min(500).max(1000),
  taskSequence: z.array(AutomationTaskStepSchema).min(1).max(8),
  severity: AutomationSeveritySchema.default("info"),
});
export type BatchAutomationRule = z.infer<typeof BatchAutomationRuleSchema>;

export const BATCH_EVENT_LABELS: Readonly<Record<BatchAutomationEventType, string>> = {
  scene_saved: '场景保存',
  card_updated: '角色卡更新',
  status_changed: '状态变更',
  ai_accepted: 'AI 建议采纳',
  snapshot_created: '快照创建',
  review_issue_raised: '审稿问题提出',
  chapter_completed: '章 / 集完稿',
  suggestion_accepted: '建议块采纳',
  consistency_issue_found: '发现一致性问题',
  schedule_tick: '定时到点',
};

export const AUTOMATION_ACTIONS: readonly AutomationTaskStep['kind'][] = [
  "consistency_check",
  "chapter_summary",
  "foreshadowing_update",
  "card_fact_enrichment",
  "dialogue_voice_scoring",
  "suggestion_draft",
];

export { isBatchAutomationEventType, resolveStoredTriggerEventType } from "./automation-events";

export function toStoredAutomationRule(rule: BatchAutomationRule): AutomationRule {
  const { severity: _severity, ...stored } = rule;
  return AutomationRuleSchema.parse({
    ...stored,
    triggerEventType: resolveStoredTriggerEventType(rule.triggerEventType),
  });
}

export function describeBatchAutomationRule(
  rule: BatchAutomationRule,
  currentLevel: AutonomyLevel,
): {
  readonly valid: boolean;
  readonly reason: string | null;
  readonly eventLabel: string;
  readonly idempotencyKeyTemplate: string;
} {
  const validation = validateAutomationRule(toStoredAutomationRule(rule), currentLevel);
  return {
    valid: validation.valid,
    reason: validation.reason,
    eventLabel: BATCH_EVENT_LABELS[rule.triggerEventType],
    idempotencyKeyTemplate: buildAutomationIdempotencyKey(rule.projectId, rule.ruleId, '{source_event_id}'),
  };
}

export function parseBatchAutomationRule(input: unknown): BatchAutomationRule {
  return BatchAutomationRuleSchema.parse(input);
}
