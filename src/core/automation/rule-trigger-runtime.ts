import {
  AUTONOMY_LEVEL_ORDER,
  canRunAutonomousTask,
  isAutonomyLevelEnabled,
  type AutonomyLevel,
} from "./autonomy-policy";
import {
  AutomationEventTypeSchema,
  buildAutomationIdempotencyKey,
  validateAutomationRule,
  type AutomationEventType,
  type AutomationRule,
} from "../ai/automation-rule";
import {
  PIPELINE_TASK_ORDER,
  PipelineTaskKindSchema,
  type PipelineTaskKind,
} from "./rule-state-machine";

export interface AutomationRuntimeEvent {
  readonly eventId: string;
  readonly projectId: string;
  readonly eventType: AutomationEventType;
  readonly occurredAtMs: number;
}

export interface AutomationPendingTask {
  readonly idempotencyKey: string;
  readonly ruleId: string;
  readonly projectId: string;
  readonly sourceEventId: string;
  readonly kind: PipelineTaskKind;
  readonly order: number;
  readonly reviewQueueOnly: true;
  readonly writesSourceOfTruth: false;
  readonly reason: string;
}

export interface AutomationDebounceWindow {
  readonly sourceEventId: string;
  readonly windowStartMs: number;
  readonly lastEventAtMs: number;
}

export interface AutomationRuntimeState {
  readonly ruleId: string;
  readonly pendingWindowsByProject: Readonly<Record<string, AutomationDebounceWindow>>;
  readonly firedIdempotencyKeys: readonly string[];
}

export interface AutomationRuntimePlan {
  readonly state: AutomationRuntimeState;
  readonly acceptedRuleIds: readonly string[];
  readonly pendingTasks: readonly AutomationPendingTask[];
  readonly rejectedRules: readonly { readonly ruleId: string; readonly reason: string }[];
}

export function createAutomationRuntimeState(ruleId: string): AutomationRuntimeState {
  return {
    ruleId,
    pendingWindowsByProject: {},
    firedIdempotencyKeys: [],
  };
}

function matchesEvent(
  rule: AutomationRule,
  event: AutomationRuntimeEvent,
): boolean {
  const projectMatches =
    rule.triggerProjectId === null
      ? rule.projectId === event.projectId
      : rule.triggerProjectId === event.projectId;
  return (
    projectMatches &&
    AutomationEventTypeSchema.safeParse(event.eventType).success &&
    rule.triggerEventType === event.eventType
  );
}

function isSourceEventIdempotent(
  rule: AutomationRule,
  event: AutomationRuntimeEvent,
  state: AutomationRuntimeState,
): boolean {
  return state.firedIdempotencyKeys.includes(
    buildAutomationIdempotencyKey(rule.projectId, rule.ruleId, event.eventId),
  );
}

/**
 * 多规则命中同一事件时按规则 ID 排序并合并幂等键，避免重复排队同一项目同一任务；
 * 每个输出任务都只声明待确认队列能力，执行与真源写入仍须命令层与人工确认。
 */
export function planAutomationRuntimeForEvent(
  rules: readonly AutomationRule[],
  state: AutomationRuntimeState,
  event: AutomationRuntimeEvent,
  level: AutonomyLevel,
  nowMs: number,
): AutomationRuntimePlan {
  if (AUTONOMY_LEVEL_ORDER[level] < AUTONOMY_LEVEL_ORDER.L2 || !isAutonomyLevelEnabled(level)) {
    return {
      state,
      acceptedRuleIds: [],
      pendingTasks: [],
      rejectedRules: rules.map((rule) => ({
        ruleId: rule.ruleId,
        reason: `当前自主度 ${level} 低于自动化规则门槛 L2`,
      })),
    };
  }

  const sortedRules = [...rules].sort((left, right) =>
    left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0,
  );
  let nextState: AutomationRuntimeState = state;
  const acceptedRuleIds: string[] = [];
  const pendingTasks: AutomationPendingTask[] = [];
  const rejectedRules: { ruleId: string; reason: string }[] = [];
  const queuedSignatures = new Set<string>();

  for (const rule of sortedRules) {
    const validation = validateAutomationRule(rule, level);
    if (!validation.valid) {
      rejectedRules.push({ ruleId: rule.ruleId, reason: validation.reason ?? "自动化规则校验未通过" });
      continue;
    }
    if (!rule.enabled || !matchesEvent(rule, event)) {
      continue;
    }
    const idempotencyKey = buildAutomationIdempotencyKey(rule.projectId, rule.ruleId, event.eventId);
    if (isSourceEventIdempotent(rule, event, nextState)) {
      rejectedRules.push({ ruleId: rule.ruleId, reason: "同一源事件的规则执行已登记幂等键" });
      continue;
    }

    const existingWindow = nextState.pendingWindowsByProject[event.projectId];
    if (existingWindow && event.occurredAtMs < existingWindow.lastEventAtMs) {
      rejectedRules.push({ ruleId: rule.ruleId, reason: "迟到的乱序事件不重置去抖窗口" });
      continue;
    }

    const window: AutomationDebounceWindow = {
      sourceEventId: event.eventId,
      windowStartMs: existingWindow?.windowStartMs ?? event.occurredAtMs,
      lastEventAtMs: event.occurredAtMs,
    };

    if (nowMs - window.lastEventAtMs < rule.debounceMs) {
      nextState = {
        ...nextState,
        pendingWindowsByProject: {
          ...nextState.pendingWindowsByProject,
          [event.projectId]: window,
        },
      };
      rejectedRules.push({ ruleId: rule.ruleId, reason: "事件在去抖时间窗内，尚未触发任务" });
      continue;
    }

    const allowedKinds = new Set<PipelineTaskKind>();
    for (const step of rule.taskSequence) {
      const decision = canRunAutonomousTask(
        level,
        { kind: step.kind, triggeredBy: "event", writesSourceOfTruth: false },
        false,
      );
      const parsedKind = PipelineTaskKindSchema.safeParse(step.kind);
      if (parsedKind.success && decision.allowed) {
        allowedKinds.add(parsedKind.data);
      }
    }

    acceptedRuleIds.push(rule.ruleId);
    nextState = {
      ...nextState,
      pendingWindowsByProject: Object.fromEntries(
        Object.entries(nextState.pendingWindowsByProject).filter(
          ([projectId]) => projectId !== event.projectId,
        ),
      ),
      firedIdempotencyKeys: [...nextState.firedIdempotencyKeys, idempotencyKey],
    };

    for (const kind of PIPELINE_TASK_ORDER) {
      if (!allowedKinds.has(kind)) {
        continue;
      }
      const signature = `${event.projectId}:${kind}`;
      if (queuedSignatures.has(signature)) {
        continue;
      }
      queuedSignatures.add(signature);
      pendingTasks.push({
        idempotencyKey,
        ruleId: rule.ruleId,
        projectId: event.projectId,
        sourceEventId: event.eventId,
        kind,
        order: pendingTasks.length,
        reviewQueueOnly: true,
        writesSourceOfTruth: false,
        reason: "自动化规则产出待确认队列任务，需人工审阅后才可执行或写入",
      });
    }
  }

  return {
    state: nextState,
    acceptedRuleIds,
    pendingTasks,
    rejectedRules,
  };
}
