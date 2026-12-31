import { describe, expect, it } from "vitest";
import {
  DialoguePolishTaskSchema,
  scoreDialogueVoiceConsistency,
  VoiceConsistencyInputSchema,
  type VoiceConsistencyInput,
} from "./dialogue-polish";

function makeVoiceInput(candidateUtterance: string): VoiceConsistencyInput {
  return VoiceConsistencyInputSchema.parse({
    characterId: "0198e5c0-0000-7000-8000-000000000001",
    characterName: "沈砚",
    candidateUtterance,
    positiveSamples: [
      {
        sampleId: "pos-1",
        characterId: "0198e5c0-0000-7000-8000-000000000001",
        characterName: "沈砚",
        polarity: "positive",
        utterance: "不必多问，夜雨声里我听得清。",
        sceneAnchor: "第三章·夜雨",
        note: "短句克制",
      },
      {
        sampleId: "pos-2",
        characterId: "0198e5c0-0000-7000-8000-000000000001",
        characterName: "沈砚",
        polarity: "positive",
        utterance: "这杯茶，我还没喝完。",
        sceneAnchor: "第二章·茶肆",
        note: null,
      },
    ],
    negativeSamples: [
      {
        sampleId: "neg-1",
        characterId: "0198e5c0-0000-7000-8000-000000000001",
        characterName: "沈砚",
        polarity: "negative",
        utterance: "哈哈哈本少爷今日真是痛快至极，快把酒坛搬来！",
        sceneAnchor: null,
        note: "过度外放，与角色不符",
      },
    ],
  });
}

describe("对白打磨任务契约与口吻评分", () => {
  it("strictObject 任务契约限定 dialogue-polish 槽位与正例样本", () => {
    const base = {
      operationId: "op-dialogue-1",
      slotId: "dialogue-polish",
      characterId: "0198e5c0-0000-7000-8000-000000000001",
      characterName: "沈砚",
      sceneText: "沈砚放下茶杯。",
      originalUtterance: "我不管。",
      candidateUtterances: ["不必多问，夜雨声里我听得清。"],
      positiveSamples: makeVoiceInput("不必多问，夜雨声里我听得清。").positiveSamples,
      negativeSamples: makeVoiceInput("不必多问，夜雨声里我听得清。").negativeSamples,
      styleConstraints: ["短句", "克制"],
    };
    expect(() => DialoguePolishTaskSchema.parse(base)).not.toThrow();
    expect(() => DialoguePolishTaskSchema.parse({ ...base, slotId: "continue-prose" })).toThrow();
    expect(() => DialoguePolishTaskSchema.parse({ ...base, extra: 1 })).toThrow();
  });

  it("贴合正例的 2 字中文人名台词得分高于贴合反例的台词", () => {
    const aligned = scoreDialogueVoiceConsistency(makeVoiceInput("不必多问，夜雨声里我听得清。"));
    const misaligned = scoreDialogueVoiceConsistency(
      makeVoiceInput("哈哈哈本少爷今日真是痛快至极，快把酒坛搬来！"),
    );

    expect(aligned.score).toBeGreaterThan(misaligned.score);
    expect(aligned.matchedPositiveSampleIds).toContain("pos-1");
    expect(aligned.matchedNegativeSampleIds).toEqual([]);
    expect(misaligned.matchedNegativeSampleIds).toContain("neg-1");
    expect(misaligned.reasonCodes).toContain("negative_sample_overlap");
  });

  it("样本角色不一致或极性错标时拒绝评分", () => {
    const input = makeVoiceInput("不必多问。");
    expect(() =>
      scoreDialogueVoiceConsistency({
        ...input,
        negativeSamples: [
          {
            sampleId: "neg-wrong",
            characterId: "0198e5c0-0000-7000-8000-000000000099",
            characterName: "林清",
            polarity: "negative",
            utterance: "哈哈！",
            sceneAnchor: null,
            note: null,
          },
        ],
      }),
    ).toThrow(/characterId/);
  });
});
