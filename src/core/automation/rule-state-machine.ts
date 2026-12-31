import { z } from "zod";
import {
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
} from "./autonomy-policy";

export const AutomationEventTypeSchema = z.enum([
  "chapter_completed",
  "scene_saved",
  "card_updated",
  "foreshadowing_updated",
  "manual_trigger",
]);
export type AutomationEventType = z.infer<typeof AutomationEventTypeSchema>;

export interface AutomationEvent {
  readonly eventId: string;
  readonly projectId: string;
  readonly eventType: AutomationEventType;
  readonly occurredAtMs: number;
}

export const PipelineTaskKindSchema = z.enum([
  "consistency_check",
  "chapter_summary",
  "foreshadowing_update",
  "card_fact_enrichment",
]);
export type PipelineTaskKind = z.infer<typeof PipelineTaskKindSchema>;

export const PIPELINE_TASK_ORDER: readonly PipelineTaskKind[] = [
  "consistency_check",
  "chapter_summary",
  "foreshadowing_update",
  "card_fact_enrichment",
];

export interface AutomationRule {
  readonly ruleId: string;
  readonly projectId: string;
  readonly minAutonomyLevel: "L3" | "L4";
  readonly triggerEventTypes: readonly AutomationEventType[];
  readonly debounceWindowMs: number;
  readonly enabled: boolean;
}

export interface DebounceWindow {
  readonly sourceEventId: string;
  readonly windowStartMs: number;
  readonly lastEventAtMs: number;
}

export type PipelineStepStatus = "pending" | "retrying" | "succeeded" | "exhausted";

export interface PipelineStepState {
  readonly kind: PipelineTaskKind;
  readonly status: PipelineStepStatus;
  readonly retryCount: number;
  readonly nextRetryAtMs: number | null;
  readonly lastError: string | null;
}

export interface PipelineChainState {
  readonly idempotencyKey: string;
  readonly sourceEventId: string;
  readonly steps: readonly PipelineStepState[];
}

export interface RuleState {
  readonly ruleId: string;
  readonly pendingWindow: DebounceWindow | null;
  readonly seenIdempotencyKeys: readonly string[];
  readonly firedIdempotencyKeys: readonly string[];
  readonly chain: PipelineChainState | null;
}

export interface IngestResult {
  readonly state: RuleState;
  readonly accepted: boolean;
  readonly reason: string;
}

export interface WindowResolution {
  readonly state: RuleState;
  readonly firedChain: PipelineChainState | null;
}

export interface ChainAdvance {
  readonly chain: PipelineChainState;
  readonly actionableStep: PipelineStepState | null;
}

export const MAX_RETRY_COUNT = 3;
export const INITIAL_BACKOFF_MS = 500;

export function createInitialRuleState(ruleId: string): RuleState {
  return {
    ruleId,
    pendingWindow: null,
    seenIdempotencyKeys: [],
    firedIdempotencyKeys: [],
    chain: null,
  };
}

export function makeIdempotencyKey(
  projectId: string,
  ruleId: string,
  sourceEventId: string,
): string {
  return `${projectId}:${ruleId}:${sourceEventId}`;
}

function isRuleActiveForLevel(
  rule: AutomationRule,
  currentLevel: AutonomyLevel,
): boolean {
  return (
    rule.enabled &&
    AUTONOMY_LEVEL_ORDER[currentLevel] >= AUTONOMY_LEVEL_ORDER[rule.minAutonomyLevel]
  );
}

function matchesRule(rule: AutomationRule, event: AutomationEvent): boolean {
  return (
    event.projectId === rule.projectId &&
    rule.triggerEventTypes.includes(event.eventType)
  );
}

export function ingestAutomationEvent(
  rule: AutomationRule,
  event: AutomationEvent,
  state: RuleState,
  currentLevel: AutonomyLevel,
): IngestResult {
  if (!isRuleActiveForLevel(rule, currentLevel)) {
    return { state, accepted: false, reason: "当前自主度档位未启用该规则" };
  }
  if (!matchesRule(rule, event)) {
    return { state, accepted: false, reason: "事件不属于该规则的项目或触发类型" };
  }

  const idempotencyKey = makeIdempotencyKey(rule.projectId, rule.ruleId, event.eventId);
  if (
    state.seenIdempotencyKeys.includes(idempotencyKey) ||
    state.firedIdempotencyKeys.includes(idempotencyKey)
  ) {
    return { state, accepted: false, reason: "同一源事件的规则执行已登记幂等键" };
  }
  if (state.pendingWindow && event.occurredAtMs < state.pendingWindow.lastEventAtMs) {
    return { state, accepted: false, reason: "迟到的乱序事件不重置去抖窗口" };
  }

  const window: DebounceWindow = {
    sourceEventId: event.eventId,
    windowStartMs: state.pendingWindow?.windowStartMs ?? event.occurredAtMs,
    lastEventAtMs: event.occurredAtMs,
  };
  return {
    state: {
      ...state,
      pendingWindow: window,
      seenIdempotencyKeys: [...state.seenIdempotencyKeys, idempotencyKey],
    },
    accepted: true,
    reason: "事件已进入去抖时间窗",
  };
}

export function resolveDueWindow(
  rule: AutomationRule,
  state: RuleState,
  nowMs: number,
): WindowResolution {
  const pending = state.pendingWindow;
  if (pending === null || nowMs - pending.lastEventAtMs < rule.debounceWindowMs) {
    return { state, firedChain: null };
  }
  const idempotencyKey = makeIdempotencyKey(rule.projectId, rule.ruleId, pending.sourceEventId);
  if (state.firedIdempotencyKeys.includes(idempotencyKey)) {
    return { state: { ...state, pendingWindow: null }, firedChain: null };
  }
  const firedChain: PipelineChainState = {
    idempotencyKey,
    sourceEventId: pending.sourceEventId,
    steps: PIPELINE_TASK_ORDER.map((kind) => ({
      kind,
      status: "pending",
      retryCount: 0,
      nextRetryAtMs: null,
      lastError: null,
    })),
  };
  return {
    state: {
      ...state,
      pendingWindow: null,
      firedIdempotencyKeys: [...state.firedIdempotencyKeys, idempotencyKey],
      chain: firedChain,
    },
    firedChain,
  };
}

export function recordStepFailure(
  chain: PipelineChainState,
  kind: PipelineTaskKind,
  errorMessage: string,
  failedAtMs: number,
): PipelineChainState {
  return {
    ...chain,
    steps: chain.steps.map((step) => {
      if (step.kind !== kind) {
        return step;
      }
      const retryCount = step.retryCount + 1;
      const exhausted = retryCount >= MAX_RETRY_COUNT;
      return {
        ...step,
        status: exhausted ? "exhausted" : "retrying",
        retryCount,
        nextRetryAtMs: exhausted
          ? null
          : failedAtMs + INITIAL_BACKOFF_MS * 2 ** (retryCount - 1),
        lastError: errorMessage,
      };
    }),
  };
}


export function createPipelineChain(idempotencyKey: string, sourceEventId: string): PipelineChainState {
  return {
    idempotencyKey,
    sourceEventId,
    steps: PIPELINE_TASK_ORDER.map((kind) => ({
      kind,
      status: "pending",
      retryCount: 0,
      nextRetryAtMs: null,
      lastError: null,
    })),
  };
}

export function getActiveStep(chain: PipelineChainState): PipelineStepState | null {
  return chain.steps.find((step) => step.status === "pending" || step.status === "retrying") ?? null;
}

export function recordStepSuccess(
  chain: PipelineChainState,
  kind: PipelineTaskKind,
): PipelineChainState {
  return {
    ...chain,
    steps: chain.steps.map((step) =>
      step.kind === kind ? { ...step, status: "succeeded", nextRetryAtMs: null } : step,
    ),
  };
}

export function advanceChain(
  chain: PipelineChainState,
  nowMs: number,
): ChainAdvance {
  const firstExhaustedIndex = chain.steps.findIndex((step) => step.status === "exhausted");
  if (firstExhaustedIndex !== -1) {
    const dueRetry = chain.steps
      .slice(0, firstExhaustedIndex)
      .find(
        (step) =>
          step.status === "retrying" &&
          step.nextRetryAtMs !== null &&
          nowMs >= step.nextRetryAtMs,
      );
    return { chain, actionableStep: dueRetry ?? null };
  }
  const activeStep = chain.steps.find(
    (step) => step.status === "pending" || step.status === "retrying",
  );
  const actionableStep =
    activeStep?.status === "retrying" &&
    (activeStep.nextRetryAtMs === null || nowMs < activeStep.nextRetryAtMs)
      ? null
      : activeStep ?? null;
  return { chain, actionableStep };
}
