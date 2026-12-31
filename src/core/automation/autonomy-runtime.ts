import {
  AUTONOMY_LEVEL_ORDER,
  canRunAutonomousTask,
  type AutonomyLevel,
  type AutonomousTask,
} from "./autonomy-policy";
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
