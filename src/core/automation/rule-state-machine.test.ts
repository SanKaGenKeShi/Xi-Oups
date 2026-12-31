import { describe, expect, it } from "vitest";
import {
  MAX_RETRY_COUNT,
  advanceChain,
  createInitialRuleState,
  createPipelineChain,
  getActiveStep,
  ingestAutomationEvent,
  makeIdempotencyKey,
  recordStepFailure,
  recordStepSuccess,
  resolveDueWindow,
  type AutomationRule,
} from "./rule-state-machine";

const pipelineRule: AutomationRule = {
  ruleId: "rule-chapter-finished",
  projectId: "project-xiopus",
  minAutonomyLevel: "L3",
  triggerEventTypes: ["chapter_completed"],
  debounceWindowMs: 800,
  enabled: true,
};

describe("L3/L4 触发器状态机", () => {
  it("按项目、规则、源事件生成幂等键并对同一源事件去重", () => {
    expect(makeIdempotencyKey("project-xiopus", "rule-1", "event-9")).toBe(
      "project-xiopus:rule-1:event-9",
    );

    const first = ingestAutomationEvent(
      pipelineRule,
      { eventId: "event-9", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000 },
      createInitialRuleState(pipelineRule.ruleId),
      "L3",
    );
    expect(first.accepted).toBe(true);

    const second = ingestAutomationEvent(pipelineRule, {
      eventId: "event-9", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1200,
    }, first.state, "L3");
    expect(second.accepted).toBe(false);
    expect(second.reason).toContain("幂等键");

    const fired = resolveDueWindow(pipelineRule, first.state, 2000);
    expect(fired.firedChain?.steps.map((step) => step.kind)).toEqual([
      "consistency_check",
      "chapter_summary",
      "foreshadowing_update",
      "card_fact_enrichment",
    ]);
    expect(resolveDueWindow(pipelineRule, fired.state, 3000).firedChain).toBeNull();
  });

  it("去抖时间窗内合并连续事件，按最后事件时刻起算窗口", () => {
    const first = ingestAutomationEvent(
      pipelineRule,
      { eventId: "event-1", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000 },
      createInitialRuleState(pipelineRule.ruleId),
      "L3",
    );
    const second = ingestAutomationEvent(pipelineRule, {
      eventId: "event-2", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1300,
    }, first.state, "L3");
    expect(second.accepted).toBe(true);
    expect(resolveDueWindow(pipelineRule, second.state, 2000).firedChain).toBeNull();
    expect(resolveDueWindow(pipelineRule, second.state, 2100).firedChain?.sourceEventId).toBe("event-2");
  });

  it("L2 不触发 L3 规则，且项目与事件类型不匹配时不入窗", () => {
    const initial = createInitialRuleState(pipelineRule.ruleId);
    expect(
      ingestAutomationEvent(pipelineRule, {
        eventId: "event-1", projectId: "project-xiopus", eventType: "chapter_completed", occurredAtMs: 1000,
      }, initial, "L2").accepted,
    ).toBe(false);
    expect(
      ingestAutomationEvent(pipelineRule, {
        eventId: "event-2", projectId: "other-project", eventType: "chapter_completed", occurredAtMs: 1000,
      }, initial, "L4").accepted,
    ).toBe(false);
    expect(
      ingestAutomationEvent(pipelineRule, {
        eventId: "event-3", projectId: "project-xiopus", eventType: "scene_saved", occurredAtMs: 1000,
      }, initial, "L4").accepted,
    ).toBe(false);
  });

  it("串行任务链按一致性→摘要→伏笔→卡片反哺顺序推进", () => {
    const initialChain = createPipelineChain("key", "event-1");
    expect(advanceChain(initialChain, 0).actionableStep?.kind).toBe("consistency_check");
    expect(getActiveStep(initialChain)?.kind).toBe("consistency_check");

    let chain = recordStepSuccess(initialChain, "consistency_check");
    expect(advanceChain(chain, 0).actionableStep?.kind).toBe("chapter_summary");
    chain = recordStepSuccess(chain, "chapter_summary");
    expect(advanceChain(chain, 0).actionableStep?.kind).toBe("foreshadowing_update");
    chain = recordStepSuccess(chain, "foreshadowing_update");
    expect(advanceChain(chain, 0).actionableStep?.kind).toBe("card_fact_enrichment");
    chain = recordStepSuccess(chain, "card_fact_enrichment");
    expect(advanceChain(chain, 0).actionableStep).toBeNull();
  });

  it("失败按指数退避最多重试 3 次，且不阻塞后续链步骤", () => {
    let chain = createPipelineChain("key", "event-1");
    const firstFailure = recordStepFailure(chain, "consistency_check", "网络超时", 1000);
    expect(firstFailure.steps[0]).toMatchObject({
      status: "retrying",
      retryCount: 1,
      nextRetryAtMs: 1500,
    });
    expect(advanceChain(firstFailure, 1499).actionableStep).toBeNull();
    expect(advanceChain(firstFailure, 1500).actionableStep?.kind).toBe("consistency_check");

    chain = recordStepFailure(firstFailure, "consistency_check", "网络超时", 1500);
    expect(chain.steps[0].nextRetryAtMs).toBe(2500);
    chain = recordStepFailure(chain, "consistency_check", "网络超时", 2500);
    expect(chain.steps[0]).toMatchObject({
      status: "exhausted",
      retryCount: MAX_RETRY_COUNT,
      nextRetryAtMs: null,
      lastError: "网络超时",
    });
    expect(advanceChain(chain, 99999).actionableStep).toBeNull();

    const laterStep = recordStepSuccess(chain, "chapter_summary");
    expect(laterStep.steps[1].status).toBe("succeeded");
  });
});
