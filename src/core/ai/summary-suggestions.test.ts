import { describe, expect, it } from "vitest";
import {
  buildSummaryTaskPrompt,
  formatSummarySuggestions,
  parseSummaryModelOutputs,
  SUMMARY_MODEL_OUTPUT_JSON_SCHEMA,
  SummaryRequestSchema,
  validateSummaryModelOutput,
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

  it("按期号/卷名/场景范围生成 1..N 条候选并嵌入公共子集 JSON Schema", () => {
    const request = makeRequest({
      sources: [
        {
          sourceId: "volume-1",
          scope: "volume",
          displayTitle: "第一卷·夜雨之城",
          manuscriptText: "沈砚在夜雨之城调查城主失踪，林清提供了线索。",
          characterNames: ["沈砚", "林清"],
          styleConstraints: [],
        },
        {
          sourceId: "scene-chapter-3",
          scope: "scene",
          displayTitle: "第三章·夜雨对谈",
          manuscriptText: "沈砚把青瓷杯推到桌沿。",
          characterNames: ["沈砚"],
          styleConstraints: [],
        },
      ],
      candidateCount: 3,
    });
    const prompt = buildSummaryTaskPrompt(request);
    expect(prompt.systemPrompt).toContain("范围类型：volume/scene");
    expect(prompt.systemPrompt).toContain("第一卷·夜雨之城、第三章·夜雨对谈");
    expect(prompt.systemPrompt).toContain("候选数量：1 至 3");
    expect(prompt.systemPrompt).toContain(JSON.stringify(SUMMARY_MODEL_OUTPUT_JSON_SCHEMA));
    expect(prompt.wrappedManuscript).toContain("沈砚把青瓷杯推到桌沿");

    const rawJsonText = JSON.stringify({
      candidates: [
        {
          summaryText: "沈砚在夜雨之城调查城主失踪。",
          titleSuggestions: ["夜雨之城"],
          volumeNameSuggestions: ["第一卷·夜雨"],
        },
        {
          summaryText: "沈砚与林清对谈并发现青瓷杯线索。",
          titleSuggestions: ["青瓷杯"],
          volumeNameSuggestions: ["长夜卷"],
        },
        {
          summaryText: "第三章以夜雨收束，城主失踪未解。",
          titleSuggestions: ["夜雨未歇"],
          volumeNameSuggestions: [],
        },
      ],
    });
    const outputs = parseSummaryModelOutputs(rawJsonText, request.candidateCount);
    const bundle = formatSummarySuggestions(request, outputs);
    expect(bundle.candidates).toHaveLength(3);
    expect(bundle.candidates.map((candidate) => candidate.scope)).toEqual(["volume", "volume", "volume"]);
    expect(bundle.candidates[0].titleSuggestions).toContain("夜雨之城");
    expect(bundle.candidates[2].volumeNameSuggestions).toEqual([]);
    for (const candidate of bundle.candidates) {
      expect(candidate.status).toBe("pending_confirmation");
      expect(candidate.canWriteSourceOfTruth).toBe(false);
    }
  });

  it("结构化输出校验辅助兼容单对象与 1..N 候选数组并拒绝越界或非法 JSON", () => {
    const single = {
      summaryText: "沈砚夜谈城主失踪",
      titleSuggestions: ["夜雨谈"],
      volumeNameSuggestions: ["长夜卷"],
    };
    expect(validateSummaryModelOutput(JSON.stringify(single), 3).data).toEqual([single]);
    expect(validateSummaryModelOutput(JSON.stringify([single, single]), 3).data).toEqual([single, single]);
    expect(validateSummaryModelOutput(JSON.stringify({ candidates: [single] }), 3).data).toEqual([single]);

    expect(validateSummaryModelOutput("{not json", 3).success).toBe(false);
    expect(validateSummaryModelOutput(JSON.stringify([single, single]), 1).success).toBe(false);
    expect(validateSummaryModelOutput(JSON.stringify({ candidates: [single, single] }), 1).success).toBe(false);
    expect(validateSummaryModelOutput(JSON.stringify([]), 3).success).toBe(false);
  });
});
