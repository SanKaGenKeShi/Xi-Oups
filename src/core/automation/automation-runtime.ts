import { z } from "zod";
import {
  AUTONOMY_LEVEL_ORDER,
  canRunAutonomousTask,
  type AutonomyLevel,
  type AutonomousTask,
} from "./autonomy-policy";
import {
  AutomationEventTypeSchema,
  buildAutomationIdempotencyKey,
  validateAutomationRule,
  type AutomationEventType,
  type AutomationRule as ConfiguredAutomationRule,
} from "../ai/automation-rule";
import {
  advanceChain,
  createPipelineChain,
  ingestAutomationEvent,
  resolveDueWindow,
  type AutomationEvent,
  type AutomationRule,
  type PipelineChainState,
  type PipelineStepState,
  type RuleState,
} from "./rule-state-machine";
import {
  evaluateEventTriggerRuntime,
  type AutomationActionCandidate,
  type AutomationSkipRecord,
  type AutomationWriteGate,
} from "./event-trigger-runtime";

export type AutonomyGateDecision = "allow" | "deny";

export interface AutonomyGateResult {
  readonly decision: AutonomyGateDecision;
  readonly requiresUserConfirmation: boolean;
  readonly reason: string;
}

export interface AutomationPlan {
  readonly state: RuleState;
  readonly pendingChain: PipelineChainState | null;
  readonly actionableStep: PipelineStepState | null;
  readonly reason: string;
}

export const AutomationTriggerStateSchema = z.object({
  version: z.literal(1),
  seenIdempotencyKeys: z.array(z.string().min(1)).default([]),
  pendingDebounceByKey: z.record(z.string().min(1), z.number().int().nonnegative()).default({}),
});
export type AutomationTriggerState = z.infer<typeof AutomationTriggerStateSchema>;

export const AutomationTriggerRequestSchema = z.object({
  eventId: z.string().min(1),
  projectId: z.string().min(1),
  eventType: AutomationEventTypeSchema,
  occurredAtMs: z.number().int().nonnegative(),
  nowMs: z.number().int().nonnegative(),
  autonomyLevel: z.enum(["L0", "L1", "L2", "L3", "L4"]),
  rules: z.array(z.unknown()),
  state: AutomationTriggerStateSchema,
});
export type AutomationTriggerRequest = z.infer<typeof AutomationTriggerRequestSchema>;

export interface AutomationTriggerEvaluation {
  readonly state: AutomationTriggerState;
  readonly candidates: readonly AutomationActionCandidate[];
  readonly writeGates: readonly AutomationWriteGate[];
  readonly skipped: readonly AutomationSkipRecord[];
}

export function createAutomationTriggerState(): AutomationTriggerState {
  return AutomationTriggerStateSchema.parse({ version: 1 });
}

/**
 * 主进程命令层与 UI 共用的授权门槛；真实链路的每次调用先过此函数，
 * 避免各入口各自解释 L0-L4 权限或绕过人工确认。
 */
export function evaluateAutonomyGate(
  level: AutonomyLevel,
  requestedAction: AutonomousTask,
  userConfirmed: boolean,
): AutonomyGateResult {
  const decision = canRunAutonomousTask(level, requestedAction, userConfirmed);
  return {
    decision: decision.allowed ? "allow" : "deny",
    requiresUserConfirmation: decision.requiresUserConfirmation,
    reason: decision.reason,
  };
}

/**
 * 规则流水线只在 L3/L4 生效，且只产出待确认队列条目，不写真源；
 * 去抖与幂等由外部时钟和持久化状态驱动，函数本身不持有定时器或 IO。
 */
export function planAutomationForEvent(
  rule: AutomationRule,
  state: RuleState,
  event: AutomationEvent,
  level: AutonomyLevel,
  nowMs: number,
): AutomationPlan {
  const gate = evaluateAutonomyGate(
    level,
    { kind: "consistency_check", triggeredBy: "event", writesSourceOfTruth: false },
    false,
  );
  if (gate.decision === "deny" || AUTONOMY_LEVEL_ORDER[level] < AUTONOMY_LEVEL_ORDER[rule.minAutonomyLevel]) {
    return {
      state,
      pendingChain: null,
      actionableStep: null,
      reason: "当前自主度档位未启用该规则",
    };
  }

  const ingested = ingestAutomationEvent(rule, event, state, level);
  if (!ingested.accepted) {
    return {
      state: ingested.state,
      pendingChain: null,
      actionableStep: null,
      reason: ingested.reason,
    };
  }

  const resolved = resolveDueWindow(rule, ingested.state, nowMs);
  if (!resolved.firedChain) {
    return {
      state: resolved.state,
      pendingChain: null,
      actionableStep: null,
      reason: "事件在去抖时间窗内，尚未触发流水线",
    };
  }

  const pendingChain = createPipelineChain(
    resolved.firedChain.idempotencyKey,
    resolved.firedChain.sourceEventId,
  );
  const { actionableStep } = advanceChain(pendingChain, nowMs);
  return {
    state: {
      ...resolved.state,
      chain: pendingChain,
    },
    pendingChain,
    actionableStep,
    reason: "已生成串行任务链，第一步为一致性检查",
  };
}

/**
 * App 持久化状态的统一入口：把去抖时间窗与已触发幂等键收拢为可 JSON 序列化的单一对象，
 * 复用 rule-trigger-runtime 的规则校验与幂等键构造，再由 event-trigger-runtime 求值候选动作。
 */
export function evaluateAutomationTrigger(
  request: AutomationTriggerRequest,
  rules: readonly ConfiguredAutomationRule[],
): AutomationTriggerEvaluation {
  const parsedRequest = AutomationTriggerRequestSchema.parse(request);
  const eventInput = {
    eventId: parsedRequest.eventId,
    projectId: parsedRequest.projectId,
    eventType: parsedRequest.eventType as AutomationEventType,
    occurredAtMs: parsedRequest.occurredAtMs,
    nowMs: parsedRequest.nowMs,
    autonomyLevel: parsedRequest.autonomyLevel as AutonomyLevel,
    rules,
    seenIdempotencyKeys: parsedRequest.state.seenIdempotencyKeys,
    pendingDebounceByKey: parsedRequest.state.pendingDebounceByKey,
  };
  const result = evaluateEventTriggerRuntime(eventInput);
  const nextState = AutomationTriggerStateSchema.parse({
    version: 1,
    seenIdempotencyKeys: result.seenIdempotencyKeys,
    pendingDebounceByKey: result.pendingDebounceByKey,
  });

  for (const rule of rules) {
    validateAutomationRule(rule, eventInput.autonomyLevel);
    buildAutomationIdempotencyKey(rule.projectId, rule.ruleId, eventInput.eventId);
  }

  return {
    state: nextState,
    candidates: result.candidates,
    writeGates: result.writeGates,
    skipped: result.skipped,
  };
}
