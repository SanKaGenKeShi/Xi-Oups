import { describe, expect, it } from "vitest";
import {
  evaluateMultiCandidates,
  type MultiCandidateRequest,
} from "./multi-candidate-evaluation";

const OPERATION_ID = "0198e5c0-0000-7000-8000-0000000000a1";
const SCENE_ID = "0198e5c0-0000-7000-8000-0000000000a2";

function makeRequest(): MultiCandidateRequest {
  return {
    operationId: OPERATION_ID,
    sceneId: SCENE_ID,
    originalText: "沈砚推门而入，雨声骤急。",
    mode: "multi-candidate",
    characterSheet: "沈砚：长安旧吏，沈砚不知密室真相。",
    candidateCount: 3,
  };
}

describe("F8.4 多候选并排求值", () => {
  it("按候选标签拆分输出并给出并排候选与待审阅建议块，不写真源", () => {
    const rawOutput = [
      "候选甲：沈砚推门，青瓷杯微颤。",
      "候选乙：门轴轻响，沈砚停在门槛上。",
      "候选丙：雨点随门缝卷入，沈砚收伞。",
    ].join("\n");
    const evaluation = evaluateMultiCandidates(makeRequest(), rawOutput);
    expect(evaluation.candidates.map((candidate) => candidate.label)).toEqual(["候选甲", "候选乙", "候选丙"]);
    expect(evaluation.suggestionBlocks).toHaveLength(3);
    expect(evaluation.suggestionBlocks.map((block) => block.suggestedText)).toEqual([
      "沈砚推门，青瓷杯微颤。",
      "门轴轻响，沈砚停在门槛上。",
      "雨点随门缝卷入，沈砚收伞。",
    ]);
    expect(evaluation.candidates.every((candidate) => candidate.status === "pending_confirmation")).toBe(true);
    expect(evaluation.suggestionBlocks.every((block) => block.status === "pending" && block.origin === "ai")).toBe(true);
    expect(evaluation.canWriteSourceOfTruth).toBe(false);
    expect(evaluation.systemPrompt).toContain("基于同一原文生成多个并列候选版本");
    expect(evaluation.wrappedManuscript).toContain(evaluation.wrapperDelimiter);
  });

  it("支持 --- 分隔输出并拒绝候选数量不足或越界", () => {
    const evaluation = evaluateMultiCandidates(
      makeRequest(),
      "甲稿：沈砚抬手。\n---\n乙稿：林清回头。",
    );
    expect(evaluation.candidates).toHaveLength(2);
    expect(() => evaluateMultiCandidates(makeRequest(), "只有一个候选版本")).toThrow();
    expect(() => evaluateMultiCandidates(makeRequest(), "候选甲：一\n候选乙：二\n候选丙：三\n候选丁：四")).toThrow();
  });
});
