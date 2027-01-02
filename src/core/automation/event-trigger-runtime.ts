import {
  AUTONOMY_LEVEL_ORDER,
  canRunAutonomousTask,
  isAutonomyLevelEnabled,
  type AutonomyLevel,
  type AutonomousTaskKind,
} from "./autonomy-policy";
import {
  buildAutomationIdempotencyKey,
  validateAutomationRule,
  type AutomationRule,
} from "../ai/automation-rule";
import { toStoredAutomationRule } from "./batch-automation-rules";
import {
  PipelineTaskKindSchema,
  createPipelineChain,
  type PipelineTaskKind,
} from "./rule-state-machine";

import {
  BatchAutomationEventTypeSchema,
  resolveStoredTriggerEventType,
  type EventTriggerEventType,
} from "./automation-events";

export {
  BatchAutomationEventTypeSchema,
  isBatchAutomationEventType,
  resolveStoredTriggerEventType,
  type BatchAutomationEventType,
  type EventTriggerEventType,
} from "./automation-events";

export interface EventTriggerInput {
  readonly eventId: string;
  readonly projectId: string;
  readonly eventType: EventTriggerEventType;
  readonly occurredAtMs: number;
  readonly nowMs: number;
  readonly autonomyLevel: AutonomyLevel;
  readonly rules: readonly AutomationRule[];
  readonly seenIdempotencyKeys: readonly string[];
  readonly pendingDebounceByKey?: Readonly<Record<string, number>>;
}

export interface AutomationActionCandidate {
  readonly idempotencyKey: string;
  readonly ruleId: string;
  readonly projectId: string;
  readonly sourceEventId: string;
  readonly kind: PipelineTaskKind;
  readonly order: number;
  readonly lowRisk: true;
  readonly targetQueue: "review_queue";
  readonly writesSourceOfTruth: false;
  readonly requiresHumanConfirmation: true;
  readonly reason: string;
}

export interface AutomationWriteGate {
  readonly idempotencyKey: string;
  readonly ruleId: string;
  readonly kind: AutonomousTaskKind;
  readonly decision: "requires_human_confirmation";
  readonly reason: string;
}

export interface AutomationSkipRecord {
  readonly ruleId: string;
  readonly reason: string;
}

export interface EventTriggerResult {
  readonly candidates: readonly AutomationActionCandidate[];
  readonly writeGates: readonly AutomationWriteGate[];
  readonly skipped: readonly AutomationSkipRecord[];
  readonly seenIdempotencyKeys: readonly string[];
  readonly pendingDebounceByKey: Readonly<Record<string, number>>;
}

const LOW_RISK_KINDS: ReadonlySet<PipelineTaskKind> = new Set([
  "consistency_check",
  "chapter_summary",
  "foreshadowing_update",
  "card_fact_enrichment",
]);

/**
 * 写真源的候选动作只生成人工裁决记录；即使 L4 也不产出可直接执行的写入候选。
 */
const WRITE_ACTION_KINDS: readonly AutonomousTaskKind[] = [
  "manuscript_write",
  "card_write",
];

function matchesRuleEvent(rule: AutomationRule, input: EventTriggerInput): boolean {
  const projectMatches =
    rule.triggerProjectId === null
      ? rule.projectId === input.projectId
      : rule.triggerProjectId === input.projectId;
  return (
    projectMatches &&
    BatchAutomationEventTypeSchema.safeParse(input.eventType).success &&
    resolveStoredTriggerEventType(rule.triggerEventType) === resolveStoredTriggerEventType(input.eventType)
  );
}

/**
 * 规则按 ID 排序后串行求值，去抖状态与幂等键都按 `${projectId}:${ruleId}:${sourceEventId}` 隔离，
 * 多规则冲突按同一项目同一任务类型去重，输出只进待确认队列。
 */
export function evaluateEventTriggerRuntime(input: EventTriggerInput): EventTriggerResult {
  const seenKeys = new Set<string>(input.seenIdempotencyKeys);
  const pendingDebounceByKey: Record<string, number> = {
    ...(input.pendingDebounceByKey ?? {}),
  };
  const skipped: AutomationSkipRecord[] = [];
  const writeGates: AutomationWriteGate[] = [];
  const candidates: AutomationActionCandidate[] = [];
  const queuedSignatures = new Set<string>();

  if (
    !isAutonomyLevelEnabled(input.autonomyLevel) ||
    AUTONOMY_LEVEL_ORDER[input.autonomyLevel] < AUTONOMY_LEVEL_ORDER.L2
  ) {
    for (const rule of input.rules) {
      skipped.push({
        ruleId: rule.ruleId,
        reason: `${input.autonomyLevel} 不允许自动化规则触发`,
      });
    }
    return {
      candidates,
      writeGates,
      skipped,
      seenIdempotencyKeys: input.seenIdempotencyKeys,
      pendingDebounceByKey,
    };
  }

  const sortedRules = [...input.rules].sort((left, right) =>
    left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0,
  );

  for (const rule of sortedRules) {
    const storedRule = 'severity' in rule
      ? toStoredAutomationRule({ ...rule, severity: 'info', minAutonomyLevel: 'L2' })
      : rule;
    const effectiveRule = storedRule;
    const validation = validateAutomationRule(storedRule, input.autonomyLevel);
    if (!validation.valid) {
      skipped.push({
        ruleId: rule.ruleId,
        reason: validation.reason ?? "自动化规则校验未通过",
      });
      continue;
    }
    if (!effectiveRule.enabled || !matchesRuleEvent(effectiveRule, input)) {
      continue;
    }

    const idempotencyKey = buildAutomationIdempotencyKey(
      effectiveRule.projectId,
      effectiveRule.ruleId,
      input.eventId,
    );
    if (seenKeys.has(idempotencyKey)) {
      skipped.push({
        ruleId: rule.ruleId,
        reason: "同一源事件的规则执行已登记幂等键",
      });
      continue;
    }

    const previousDebounceAtMs = pendingDebounceByKey[idempotencyKey];
    if (
      previousDebounceAtMs !== undefined &&
      input.occurredAtMs < previousDebounceAtMs
    ) {
      skipped.push({
        ruleId: rule.ruleId,
        reason: "迟到的乱序事件不重置去抖窗口",
      });
      continue;
    }

    if (
      previousDebounceAtMs !== undefined &&
      input.nowMs - previousDebounceAtMs < effectiveRule.debounceMs
    ) {
      pendingDebounceByKey[idempotencyKey] = Math.max(
        previousDebounceAtMs,
        input.occurredAtMs,
      );
      skipped.push({
        ruleId: rule.ruleId,
        reason: "事件在去抖时间窗内，尚未生成动作候选",
      });
      continue;
    }
    if (
      previousDebounceAtMs === undefined &&
      input.nowMs - input.occurredAtMs < effectiveRule.debounceMs
    ) {
      pendingDebounceByKey[idempotencyKey] = input.occurredAtMs;
      skipped.push({
        ruleId: rule.ruleId,
        reason: "事件在去抖时间窗内，尚未生成动作候选",
      });
      continue;
    }

    delete pendingDebounceByKey[idempotencyKey];
    seenKeys.add(idempotencyKey);

    for (const kind of WRITE_ACTION_KINDS) {
      const decision = canRunAutonomousTask(
        input.autonomyLevel,
        { kind, triggeredBy: "event", writesSourceOfTruth: true },
        false,
      );
      if (!decision.allowed) {
        writeGates.push({
          idempotencyKey,
          ruleId: rule.ruleId,
          kind,
          decision: "requires_human_confirmation",
          reason: decision.reason,
        });
      }
    }

    const chain = createPipelineChain(idempotencyKey, input.eventId);
    const allowedKinds = new Set<PipelineTaskKind>();
    for (const step of effectiveRule.taskSequence) {
      const parsedKind = PipelineTaskKindSchema.safeParse(step.kind);
      if (!parsedKind.success || !LOW_RISK_KINDS.has(parsedKind.data)) {
        continue;
      }
      const decision = canRunAutonomousTask(
        input.autonomyLevel,
        { kind: parsedKind.data, triggeredBy: "event", writesSourceOfTruth: false },
        false,
      );
      if (decision.allowed) {
        allowedKinds.add(parsedKind.data);
      }
    }

    for (const chainStep of chain.steps) {
      if (!allowedKinds.has(chainStep.kind)) {
        continue;
      }
      const signature = `${effectiveRule.projectId}:${chainStep.kind}`;
      if (queuedSignatures.has(signature)) {
        continue;
      }
      queuedSignatures.add(signature);
      candidates.push({
        idempotencyKey,
        ruleId: effectiveRule.ruleId,
        projectId: effectiveRule.projectId,
        sourceEventId: input.eventId,
        kind: chainStep.kind,
        order: candidates.length,
        lowRisk: true,
        targetQueue: "review_queue",
        writesSourceOfTruth: false,
        requiresHumanConfirmation: true,
        reason: "低风险自动动作候选，进入待确认队列等待人工裁决",
      });
    }
  }

  return {
    candidates,
    writeGates,
    skipped,
    seenIdempotencyKeys: [...seenKeys],
    pendingDebounceByKey,
  };
}
