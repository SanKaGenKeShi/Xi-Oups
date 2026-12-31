import { describe, expect, it } from "vitest";
import {
  canRunAutonomousTask,
  isAutonomyLevelEnabled,
  type AutonomousTask,
} from "../../src/core/automation/autonomy-policy";
import {
  MAX_RETRY_COUNT,
  advanceChain,
  createInitialRuleState,
  ingestAutomationEvent,
  makeIdempotencyKey,
  recordStepFailure,
  recordStepSuccess,
  resolveDueWindow,
  type AutomationEvent,
  type AutomationRule,
  type PipelineChainState,
} from "../../src/core/automation/rule-state-machine";
import {
  applyPartialSuggestion,
  markSnapshotBeforeAcceptance,
  SuggestionBlockSchema,
} from "../../src/core/diff/suggestion-block";
import { CHINESE_MANUSCRIPT_SAMPLE } from "../fixtures/chinese-manuscript";

const RULE_ID = "rule-chapter-completed-pipeline";
const PROJECT_ID = "project-xiopus";
const SOURCE_EVENT_ID = "event-chapter-3-saved";
const SUGGESTION_ID = "01a2cc5e-c3ae-71a4-ab86-f669c5c8e035";
const SEGMENT_ID = "01a2cc5e-c3b2-731e-990c-af2f0cdee942";
const SNAPSHOT_ID = "01a2cc5e-c3b2-731e-990c-b2de77e13ab9";

const pipelineRule: AutomationRule = {
  ruleId: RULE_ID,
  projectId: PROJECT_ID,
  minAutonomyLevel: "L3",
  triggerEventTypes: ["chapter_completed"],
  debounceWindowMs: 800,
  enabled: true,
};

function makeChapterCompletedEvent(occurredAtMs: number): AutomationEvent {
  return {
    eventId: SOURCE_EVENT_ID,
    projectId: PROJECT_ID,
    eventType: "chapter_completed",
    occurredAtMs,
  };
}

function makeTask(
  kind: AutonomousTask["kind"],
  triggeredBy: AutonomousTask["triggeredBy"] = "event",
  writesSourceOfTruth = false,
): AutonomousTask {
  return { kind, triggeredBy, writesSourceOfTruth };
}

describe("L0 不主动触发与人工最终裁决", () => {
  it("L0 未启用自动化，事件触发与非确认点按均被拒绝", () => {
    expect(isAutonomyLevelEnabled("L0")).toBe(false);
    expect(canRunAutonomousTask("L0", makeTask("consistency_check"), false).allowed).toBe(false);
    expect(canRunAutonomousTask("L0", makeTask("consistency_check", "schedule"), false)).toMatchObject({
      allowed: false,
      requiresUserConfirmation: true,
    });
    expect(canRunAutonomousTask("L0", makeTask("suggestion_draft", "user"), false).allowed).toBe(true);
  });

  it("即使 L4，未经用户确认的正文与卡片写入任务一律被拒", () => {
    const writeKinds: AutonomousTask["kind"][] = ["manuscript_write", "card_write"];
    for (const level of ["L0", "L1", "L2", "L3", "L4"] as const) {
      for (const kind of writeKinds) {
        expect(canRunAutonomousTask(level, makeTask(kind, "event"), false)).toMatchObject({
          allowed: false,
          requiresUserConfirmation: true,
        });
        expect(canRunAutonomousTask(level, makeTask(kind, "user", true), false)).toMatchObject({
          allowed: false,
          requiresUserConfirmation: true,
        });
        expect(canRunAutonomousTask(level, makeTask(kind, "user"), true).allowed).toBe(true);
      }
    }
  });

  it("建议块未经采纳只保留在待确认载荷中，不修改正文真源", () => {
    const originalText = "沈砚把茶杯推到桌沿，青瓷杯上还浮着一点热气。";
    const block = SuggestionBlockSchema.parse({
      id: SUGGESTION_ID,
      sceneId: "01a2cc5e-a17b-75eb-914a-9bab6a885dce",
      originalText,
      suggestedText: "沈砚把青瓷杯推到桌沿。",
      segments: [
        {
          segmentId: SEGMENT_ID,
          originalText: "把茶杯推到桌沿，青瓷杯上还浮着一点热气。",
          suggestedText: "把青瓷杯推到桌沿。",
        },
      ],
      origin: "ai",
    });
    expect(block.status).toBe("pending");
    expect(block.snapshotBeforeAcceptance).toBeNull();
    expect(block.acceptedText).toBeNull();

    const rejected = applyPartialSuggestion(block, []);
    expect(rejected.status).toBe("rejected");
    expect(rejected.acceptedText).toBe(originalText);

    const withSnapshot = markSnapshotBeforeAcceptance(block, SNAPSHOT_ID);
    const accepted = applyPartialSuggestion(withSnapshot, [SEGMENT_ID]);
    expect(withSnapshot.snapshotBeforeAcceptance).toBe(SNAPSHOT_ID);
    expect(block.snapshotBeforeAcceptance).toBeNull();
    expect(accepted.status).toBe("accepted");
    expect(accepted.acceptedText).toBe("沈砚把青瓷杯推到桌沿。");
    expect(CHINESE_MANUSCRIPT_SAMPLE).toContain("沈砚把茶杯推到桌沿");
  });
});

describe("幂等键去重、串行链顺序与失败指数退避", () => {
  it("同一源事件重复投递或重复到窗只生成一条任务链", () => {
    const firstEvent = makeChapterCompletedEvent(1000);
    const expectedKey = makeIdempotencyKey(PROJECT_ID, RULE_ID, SOURCE_EVENT_ID);
    expect(expectedKey).toBe(`${PROJECT_ID}:${RULE_ID}:${SOURCE_EVENT_ID}`);

    const ingested = ingestAutomationEvent(
      pipelineRule,
      firstEvent,
      createInitialRuleState(RULE_ID),
      "L3",
    );
    expect(ingested.accepted).toBe(true);
    expect(ingested.state.seenIdempotencyKeys).toEqual([expectedKey]);

    const duplicate = ingestAutomationEvent(pipelineRule, firstEvent, ingested.state, "L3");
    expect(duplicate.accepted).toBe(false);
    expect(duplicate.reason).toContain("幂等键");
    expect(duplicate.state).toBe(ingested.state);

    const fired = resolveDueWindow(pipelineRule, ingested.state, 1800);
    expect(fired.firedChain?.idempotencyKey).toBe(expectedKey);
    expect(fired.firedChain?.sourceEventId).toBe(SOURCE_EVENT_ID);
    expect(fired.state.firedIdempotencyKeys).toEqual([expectedKey]);

    const replayAfterFire = ingestAutomationEvent(pipelineRule, firstEvent, fired.state, "L3");
    expect(replayAfterFire.accepted).toBe(false);
    const secondWindow = resolveDueWindow(pipelineRule, fired.state, 1800);
    expect(secondWindow.firedChain).toBeNull();
  });

  it("串行链按一致性→摘要→伏笔→卡片反哺推进，前一步未成不执行后一步", () => {
    const chain = resolveDueWindow(
      pipelineRule,
      ingestAutomationEvent(
        pipelineRule,
        makeChapterCompletedEvent(1000),
        createInitialRuleState(RULE_ID),
        "L3",
      ).state,
      1800,
    ).firedChain;
    expect(chain).not.toBeNull();
    if (chain === null) return;

    const expectedOrder = ["consistency_check", "chapter_summary", "foreshadowing_update", "card_fact_enrichment"];
    expect(chain.steps.map((step) => step.kind)).toEqual(expectedOrder);
    expect(chain.steps.every((step) => step.status === "pending")).toBe(true);

    let currentChain: PipelineChainState = chain;
    for (const expectedKind of expectedOrder) {
      const actionable = advanceChain(currentChain, 1800).actionableStep;
      expect(actionable?.kind).toBe(expectedKind);
      expect(actionable?.status).toBe("pending");
      currentChain = recordStepSuccess(currentChain, expectedKind as Parameters<typeof recordStepSuccess>[1]);
    }
    expect(advanceChain(currentChain, 1800).actionableStep).toBeNull();
  });

  it("失败按 500/1000/2000ms 指数退避，最多重试 3 次后停止重试", () => {
    let chain = resolveDueWindow(
      pipelineRule,
      ingestAutomationEvent(
        pipelineRule,
        makeChapterCompletedEvent(1000),
        createInitialRuleState(RULE_ID),
        "L3",
      ).state,
      1800,
    ).firedChain;
    expect(chain).not.toBeNull();
    if (chain === null) return;

    const failedAtMs = 2000;
    chain = recordStepFailure(chain, "consistency_check", "上游超时", failedAtMs);
    expect(chain.steps[0]).toMatchObject({
      status: "retrying",
      retryCount: 1,
      nextRetryAtMs: 2500,
      lastError: "上游超时",
    });
    expect(advanceChain(chain, 2499).actionableStep).toBeNull();
    expect(advanceChain(chain, 2500).actionableStep?.kind).toBe("consistency_check");

    chain = recordStepFailure(chain, "consistency_check", "上游超时", 2500);
    expect(chain.steps[0]).toMatchObject({
      status: "retrying",
      retryCount: 2,
      nextRetryAtMs: 3500,
    });
    expect(advanceChain(chain, 3499).actionableStep).toBeNull();

    chain = recordStepFailure(chain, "consistency_check", "上游超时", 3500);
    expect(chain.steps[0]).toMatchObject({
      status: "exhausted",
      retryCount: MAX_RETRY_COUNT,
      nextRetryAtMs: null,
      lastError: "上游超时",
    });
    expect(advanceChain(chain, 999999).actionableStep).toBeNull();
    expect(chain.steps.slice(1).map((step) => step.status)).toEqual(["pending", "pending", "pending"]);

    const withLaterStepSucceeded = recordStepSuccess(chain, "chapter_summary");
    expect(withLaterStepSucceeded.steps[1].status).toBe("succeeded");
    expect(advanceChain(withLaterStepSucceeded, 999999).actionableStep).toBeNull();
    const recovered = recordStepSuccess(withLaterStepSucceeded, "consistency_check");
    expect(advanceChain(recovered, 999999).actionableStep?.kind).toBe("foreshadowing_update");
  });
});
