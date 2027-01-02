export {
  AutomationTriggerStateSchema,
  AutomationTriggerRequestSchema,
  createAutomationTriggerState,
  evaluateAutomationTrigger,
  mergeAutomationTriggerStates,
  pruneAutomationTriggerState,
} from "./automation-runtime";
export type {
  AutomationTriggerState,
  AutomationTriggerRequest,
  AutomationTriggerEvaluation,
} from "./automation-runtime";

export {
  AutonomyLevelSchema,
  AUTONOMY_LEVEL_LABELS,
  AUTONOMY_LEVEL_ORDER,
  AutonomousTaskKindSchema,
  MANUSCRIPT_WRITE_TASKS,
  CARD_WRITE_TASKS,
  isAutonomyLevelEnabled,
  canRunAutonomousTask,
} from "./autonomy-policy";
export type {
  AutonomyLevel,
  AutonomousTaskKind,
  AutonomousTask,
  AutonomyDecision,
} from "./autonomy-policy";

export {
  evaluateAutonomyGate,
  planAutomationForEvent,
} from "./autonomy-runtime";
export type {
  AutonomyGateDecision,
  AutonomyGateResult,
  AutomationPlan,
} from "./autonomy-runtime";

export {
  BatchAutomationEventTypeSchema,
  evaluateEventTriggerRuntime,
  isBatchAutomationEventType,
  resolveStoredTriggerEventType,
} from "./event-trigger-runtime";
export type {
  BatchAutomationEventType,
  EventTriggerEventType,
} from "./event-trigger-runtime";

export {
  AutomationSeveritySchema,
  AUTOMATION_ACTIONS,
  BATCH_EVENT_LABELS,
  BatchAutomationRuleSchema,
  describeBatchAutomationRule,
  parseBatchAutomationRule,
  toStoredAutomationRule,
} from "./batch-automation-rules";
export type {
  AutomationSeverity,
  BatchAutomationRule,
} from "./batch-automation-rules";

export {
  AUTOMATION_REVIEW_CATEGORIES,
  AUTOMATION_REVIEW_SEVERITIES,
  buildAutomationReviewQueueItems,
  compareAutomationReviewSeverity,
  describeAutomationWriteGateCategory,
  groupAutomationReviewQueueItems,
} from "./batch-review-queue";
export type {
  AutomationReviewCategory,
  AutomationReviewQueueItem,
  AutomationReviewSeverity,
} from "./batch-review-queue";
export type {
  EventTriggerInput,
  AutomationActionCandidate,
  AutomationWriteGate,
  AutomationSkipRecord,
  EventTriggerResult,
} from "./event-trigger-runtime";

export {
  AutomationEventTypeSchema,
  PipelineTaskKindSchema,
  PIPELINE_TASK_ORDER,
  MAX_RETRY_COUNT,
  INITIAL_BACKOFF_MS,
  createInitialRuleState,
  makeIdempotencyKey,
  ingestAutomationEvent,
  resolveDueWindow,
  recordStepFailure,
  createPipelineChain,
  getActiveStep,
  recordStepSuccess,
  advanceChain,
} from "./rule-state-machine";
export type {
  AutomationEventType,
  AutomationEvent,
  PipelineTaskKind,
  AutomationRule,
  DebounceWindow,
  PipelineStepStatus,
  PipelineStepState,
  PipelineChainState,
  RuleState,
  IngestResult,
  WindowResolution,
  ChainAdvance,
} from "./rule-state-machine";

export {
  createAutomationRuntimeState,
  planAutomationRuntimeForEvent,
} from "./rule-trigger-runtime";
export type {
  AutomationRuntimeEvent,
  AutomationPendingTask,
  AutomationDebounceWindow,
  AutomationRuntimeState,
  AutomationRuntimePlan,
} from "./rule-trigger-runtime";
