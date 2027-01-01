import { describe, expect, it } from "vitest";
import {
  buildSummaryTaskPrompt,
  formatSummarySuggestions,
  SummaryRequestSchema,
} from "./summary-suggestions";

function makeRequest(overrides: Partial<ReturnType<typeof SummaryRequestSchema.parse>> = {}) {
  return SummaryRequestSchema.parse({
    operationId: "018f4c2a-0000-7000-8000-000000000031",
    snapshotId: "snapshot-summary-001",
    slotId: "summary-extraction",
    sources: [
      {
        sourceId: "chapter-3",
        scope: "chapter",
        displayTitle: "第三章·夜雨",
        manuscriptText: "沈砚把青瓷杯推到桌沿，林清站在门边。两人谈起城主失踪。",
        characterNames: ["沈砚", "林清"],
        styleConstraints: ["保留2字中文人名"],
      },
    ],
    candidateCount: 3,
    ...overrides,
  });
}

describe("F8.7 摘要与命名建议", () => {
  it("按卷/章正文构造 prompt，包裹正文并保留 2 字中文人名", () => {
    const prompt = buildSummaryTaskPrompt(makeRequest());

    expect(prompt.wrapperDelimiter.length).toBeGreaterThan(32);
    expect(prompt.wrappedManuscript.startsWith(prompt.wrapperDelimiter)).toBe(true);
    expect(prompt.wrappedManuscript).toContain("沈砚把青瓷杯推到桌沿");
    expect(prompt.systemPrompt).toContain("沈砚、林清");
    expect(prompt.systemPrompt).not.toContain("沈砚把青瓷杯推到桌沿");
    expect(prompt.requiresManualAdoption).toBe(true);
    expect(prompt.candidateCount).toBe(3);
  });

  it("摘要/标题/卷名候选全部标记待确认且禁止写真源", () => {
    const request = makeRequest();
    const bundle = formatSummarySuggestions(request, [
      {
        summaryText: "沈砚与林清在夜雨中谈及城主失踪。",
        titleSuggestions: ["夜雨谈城主", "青瓷杯与旧事"],
        volumeNameSuggestions: ["夜雨卷"],
      },
      {
        summaryText: "第三章揭示城主失踪线索，沈砚开始调查。",
        titleSuggestions: ["失踪的城主"],
        volumeNameSuggestions: ["长夜卷"],
      },
    ]);

    expect(bundle.status).toBe("pending_confirmation");
    expect(bundle.candidates).toHaveLength(2);
    expect(bundle.candidates[0].sourceId).toBe("chapter-3");
    expect(bundle.candidates[0].summaryText).toContain("沈砚");
    expect(bundle.candidates[0].titleSuggestions).toContain("夜雨谈城主");
    expect(bundle.candidates[0].volumeNameSuggestions).toContain("夜雨卷");
    for (const candidate of bundle.candidates) {
      expect(candidate.status).toBe("pending_confirmation");
      expect(candidate.canWriteSourceOfTruth).toBe(false);
    }
  });

  it("候选数量越界时拒绝格式化", () => {
    const request = makeRequest({ candidateCount: 1 });
    expect(() =>
      formatSummarySuggestions(request, [
        { summaryText: "甲", titleSuggestions: ["一"], volumeNameSuggestions: [] },
        { summaryText: "乙", titleSuggestions: ["二"], volumeNameSuggestions: [] },
      ]),
    ).toThrow(/candidateCount/);
  });
});
