import { z } from "zod";
import {
  AUTONOMY_LEVEL_ORDER,
  AutonomyLevelSchema,
  canRunAutonomousTask,
  isAutonomyLevelEnabled,
  type AutonomyLevel,
} from "../automation/autonomy-policy";

export const AutomationEventTypeSchema = z.enum([
  "scene_saved",
  "chapter_completed",
  "suggestion_accepted",
  "card_updated",
  "consistency_issue_found",
  "schedule_tick",
]);
export type AutomationEventType = z.infer<typeof AutomationEventTypeSchema>;

export const AutomationTaskSequenceKindSchema = z.enum([
  "consistency_check",
  "chapter_summary",
  "foreshadowing_update",
  "card_fact_enrichment",
  "dialogue_voice_scoring",
  "suggestion_draft",
]);
export type AutomationTaskSequenceKind = z.infer<typeof AutomationTaskSequenceKindSchema>;

export const AutomationTaskStepSchema = z.strictObject({
  stepId: z.string().min(1),
  kind: AutomationTaskSequenceKindSchema,
  slotId: z.string().min(1),
  timeoutMs: z.number().int().positive(),
  retryLimit: z.number().int().min(0).max(3),
});
export type AutomationTaskStep = z.infer<typeof AutomationTaskStepSchema>;

export const AutomationRuleSchema = z.strictObject({
  ruleId: z.string().min(1),
  projectId: z.string().min(1),
  displayName: z.string().min(1),
  enabled: z.boolean(),
  minAutonomyLevel: AutonomyLevelSchema,
  triggerEventType: AutomationEventTypeSchema,
  triggerProjectId: z.string().min(1).nullable(),
  debounceMs: z.number().int().min(500).max(1000),
  taskSequence: z.array(AutomationTaskStepSchema).min(1).max(8),
});
export type AutomationRule = z.infer<typeof AutomationRuleSchema>;

export interface AutomationRuleValidation {
  readonly valid: boolean;
  readonly reason: string | null;
}

export function buildAutomationIdempotencyKey(
  projectId: string,
  ruleId: string,
  sourceEventId: string,
): string {
  return `${projectId}:${ruleId}:${sourceEventId}`;
}

/**
 * L0/L1 不允许自动规则触发；规则校验只声明权限门槛，具体执行仍走 autonomy-policy 判定。
 */
export function validateAutomationRule(
  rule: AutomationRule,
  currentLevel: AutonomyLevel,
): AutomationRuleValidation {
  const parsed = AutomationRuleSchema.safeParse(rule);
  if (!parsed.success) {
    return { valid: false, reason: `自动化规则 schema 校验失败：${parsed.error.message}` };
  }
  if (AUTONOMY_LEVEL_ORDER[parsed.data.minAutonomyLevel] < AUTONOMY_LEVEL_ORDER.L2) {
    return { valid: false, reason: "自动化规则门槛不得低于 L2 协同模式" };
  }
  if (!isAutonomyLevelEnabled(currentLevel) ||
    AUTONOMY_LEVEL_ORDER[currentLevel] < AUTONOMY_LEVEL_ORDER[parsed.data.minAutonomyLevel]) {
    return {
      valid: false,
      reason: `当前自主度 ${currentLevel} 低于规则门槛 ${parsed.data.minAutonomyLevel}`,
    };
  }
  if (parsed.data.triggerProjectId !== null && parsed.data.triggerProjectId !== parsed.data.projectId) {
    return { valid: false, reason: "规则触发项目必须与规则所属项目一致" };
  }
  const stepIds = new Set<string>();
  for (const step of parsed.data.taskSequence) {
    if (stepIds.has(step.stepId)) {
      return { valid: false, reason: `规则任务步骤 ID 重复：${step.stepId}` };
    }
    stepIds.add(step.stepId);
    const decision = canRunAutonomousTask(
      currentLevel,
      { kind: step.kind, triggeredBy: "event", writesSourceOfTruth: false },
      false,
    );
    if (!decision.allowed) {
      return { valid: false, reason: `当前档位不允许自动执行 ${step.kind}：${decision.reason}` };
    }
  }
  return { valid: true, reason: null };
}
