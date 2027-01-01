import { describe, expect, it } from "vitest";
import { scoreDialoguePolishCandidates, toDialogueSamples } from "./DialoguePolishReview";
import type { DialoguePolishPromptRequest } from "../../core/ai/dialogue-polish";

const SHEN_YAN_ID = "0198e5c0-0000-7000-8000-000000000001";

function makeRequest(): DialoguePolishPromptRequest {
  return {
    operationId: "018f4c2a-0000-7000-8000-000000000061",
    slotId: "dialogue-polish",
    characterId: SHEN_YAN_ID,
    characterName: "沈砚",
    sceneText: "沈砚把青瓷杯推到桌沿。",
    originalUtterance: "我不管。",
    voiceSamples: [
      {
        sampleId: "0198e5c0-0000-7000-8000-000000000021",
        characterId: SHEN_YAN_ID,
        characterName: "沈砚",
        polarity: "positive",
        utterance: "不必多问，夜雨声里我听得清。",
        context: "第三章·夜雨",
        emotion: null,
      },
      {
        sampleId: "0198e5c0-0000-7000-8000-000000000022",
        characterId: SHEN_YAN_ID,
        characterName: "沈砚",
        polarity: "negative",
        utterance: "哈哈哈本少爷今日痛快至极，快把酒坛搬来！",
        context: null,
        emotion: "angry",
      },
    ],
    styleConstraints: [],
    candidateCount: 3,
  };
}

describe("对白打磨审阅组件辅助", () => {
  it("正反面样本按极性映射为领域 DialogueSample", () => {
    const positive = toDialogueSamples(
      [{ sampleId: "sample-1", utterance: "不必多问", context: "第三章", emotion: "calm" }],
      "positive",
      SHEN_YAN_ID,
      "沈砚",
    );
    const negative = toDialogueSamples(
      [{ sampleId: "sample-2", utterance: "哈哈大笑", context: null, emotion: null }],
      "negative",
      SHEN_YAN_ID,
      "沈砚",
    );
    expect(positive[0].polarity).toBe("positive");
    expect(positive[0].note).toBe("情绪：calm");
    expect(negative[0].polarity).toBe("negative");
    expect(negative[0].sceneAnchor).toBeNull();
  });

  it("候选评分后全部标记 pending_confirmation 且禁止写真源", () => {
    const scored = scoreDialoguePolishCandidates(makeRequest(), [
      "不必多问，夜雨声里我听得清。",
      "哈哈哈本少爷今日痛快至极，快把酒坛搬来！",
    ]);
    expect(scored).toHaveLength(2);
    expect(scored[0].voiceScore.score).toBeGreaterThan(scored[1].voiceScore.score);
    for (const candidate of scored) {
      expect(candidate.status).toBe("pending_confirmation");
      expect(candidate.canWriteSourceOfTruth).toBe(false);
    }
  });
});
