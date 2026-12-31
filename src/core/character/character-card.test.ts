import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import { CharacterCardSchema } from "./character-card";

function createVoiceSamples() {
  return [0, 1, 2].map((sampleIndex) => ({
    id: v7(),
    text: `样本话语 ${sampleIndex + 1}`,
    isPositiveExample: true,
    context: "审讯室",
    emotion: "calm" as const,
    group: "常态",
  }));
}

function createShenYanCard(overrides: Record<string, unknown> = {}) {
  return {
    id: v7(),
    version: 1,
    canonicalName: "沈砚",
    displayName: "沈砚",
    reading: "shěn yàn",
    aliasTable: [
      {
        id: v7(),
        text: "沈小砚",
        type: "nickname",
        usagePeriod: {
          startStoryTimeKeyId: null,
          endStoryTimeKeyId: null,
          description: "少年时期",
        },
        userScope: {
          characterIds: [],
          includesNarrator: false,
          description: "仅长辈称呼",
        },
        tone: "亲昵",
      },
      {
        id: v7(),
        text: "砚",
        type: "formal",
      },
    ],
    identityLayer: {
      gender: "男",
      age: "二十八岁",
      appearance: "清瘦，左眉有旧疤",
      voice: "低沉",
      occupation: "案卷修撰",
      affiliation: "藏书阁",
      firstAppearanceSceneId: null,
      importance: "protagonist",
    },
    psychologyLayer: {
      coreDesire: "查清旧案",
      surfaceGoal: "找回失窃卷宗",
      fear: "被旧友认出",
      valuePriorities: ["真相", "承诺"],
      personalityDimensions: [
        { name: "克制", lowLabel: "外露", highLabel: "内敛", value: 82 },
      ],
      characterArc: "从独行到托付",
      innerConflict: "职责与私情",
      trauma: "十三岁那场大火",
    },
    behaviorLayer: {
      verbalTics: ["先叫对方全名"],
      dictionLevel: "书面语",
      sentencePreferences: "短句",
      forbiddenWords: ["兄弟"],
      habitualActions: ["摩挲袖口"],
      reactionUnderPressure: "停顿三息再答",
      decisionPattern: "先列证据",
      knowledgeBoundary: {
        knows: ["卷宗编号"],
        doesNotKnow: ["纵火者身份"],
        mistakenlyBelieves: ["陆青已死"],
      },
      abilityBoundary: {
        strengths: ["辨伪"],
        limitations: ["不擅搏斗"],
      },
    },
    voiceSampleLibrary: {
      positiveSamples: createVoiceSamples(),
      negativeSamples: [
        {
          id: v7(),
          text: "这事包在我身上，兄弟！",
          isPositiveExample: false,
          context: "酒馆",
          emotion: "joyful",
          group: "反例",
        },
      ],
    },
    relationLayer: [
      {
        id: v7(),
        targetCharacterId: v7(),
        publicAttitude: "客气",
        trueAttitude: "戒备",
        trustLevel: -2,
        powerDifference: 1,
        startSceneId: v7(),
      },
    ],
    freeNotes: {
      text: "手边常备冷茶",
      referenceImages: ["assets/shen-yan.png"],
      colorPalette: ["#2c3e50"],
      moodWords: ["克制", "旧纸"],
    },
    addressDictionary: {
      selfAddresses: [{ form: "我", relationStage: "初识" }],
      addresseeAddresses: [
        {
          targetCharacterId: "01900000-0000-7000-8000-000000000002",
          form: "陆先生",
          relationStage: "疏离",
        },
      ],
    },
    ...overrides,
  };
}

describe("CharacterCardSchema", () => {
  it("接受 2 字中文人名「沈砚」作为规范名与别名", () => {
    const card = CharacterCardSchema.parse(createShenYanCard());
    expect(card.canonicalName).toBe("沈砚");
    expect(card.aliasTable.map((alias) => alias.text)).toEqual(["沈小砚", "砚"]);
    expect(card.aliasTable[0].usagePeriod.description).toBe("少年时期");
    expect(card.aliasTable[0].userScope.includesNarrator).toBe(false);
    expect(card.behaviorLayer.knowledgeBoundary.mistakenlyBelieves).toEqual(["陆青已死"]);
    expect(card.relationLayer[0].trustLevel).toBe(-2);
    expect(card.addressDictionary.selfAddresses[0].form).toBe("我");
  });

  it("拒绝重复别名、越界信任度与不足的正例样本", () => {
    const duplicateAlias = CharacterCardSchema.safeParse(
      createShenYanCard({
        aliasTable: [
          { id: v7(), text: "沈砚", type: "nickname" },
        ],
      }),
    );
    expect(duplicateAlias.success).toBe(false);

    const outOfRangeTrust = CharacterCardSchema.safeParse(
      createShenYanCard({
        relationLayer: [
          {
            id: v7(),
            targetCharacterId: v7(),
            trustLevel: 6,
          },
        ],
      }),
    );
    expect(outOfRangeTrust.success).toBe(false);

    const tooFewSamples = CharacterCardSchema.safeParse(
      createShenYanCard({
        voiceSampleLibrary: {
          positiveSamples: createVoiceSamples().slice(0, 2),
          negativeSamples: [],
        },
      }),
    );
    expect(tooFewSamples.success).toBe(false);
  });
});
