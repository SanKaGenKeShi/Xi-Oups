import { describe, expect, it } from "vitest";
import { compileAddressContext } from "./address-context";
import { AddressDictionarySchema } from "./character-card";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_QING = "01900000-0000-7000-8000-000000000002";
const STAGE_ORDER = ["初识", "共事", "决裂"];

function createDictionary() {
  return AddressDictionarySchema.parse({
    selfAddresses: [
      { form: "在下", relationStage: "初识" },
      { form: "我", relationStage: "共事" },
      { form: "沈某", relationStage: "决裂" },
    ],
    addresseeAddresses: [
      {
        targetCharacterId: LIN_QING,
        form: "林姑娘",
        relationStage: "初识",
      },
      {
        targetCharacterId: LIN_QING,
        form: "林清",
        relationStage: "共事",
      },
      {
        targetCharacterId: LIN_QING,
        form: "林大人",
        relationStage: "决裂",
      },
    ],
  });
}

describe("F2.15 称呼词典编译为 AI 上下文原子", () => {
  it("按关系阶段输出可预览的称呼约束段并切换 2 字中文人名「林清」的称呼", () => {
    const resultAtColleague = compileAddressContext({
      speaker: {
        characterId: SHEN_YAN,
        canonicalName: "沈砚",
        evaluationContext: {
          addressDictionary: createDictionary(),
          stageOrder: STAGE_ORDER,
          currentStage: "共事",
          addresseeCharacterId: LIN_QING,
        },
      },
      addressees: [
        {
          characterId: LIN_QING,
          canonicalName: "林清",
          evaluationContext: {
            addressDictionary: createDictionary(),
            stageOrder: STAGE_ORDER,
            currentStage: "共事",
            addresseeCharacterId: LIN_QING,
          },
        },
      ],
    });

    expect(resultAtColleague.segment.sourceLabel).toBe("角色内称呼词典");
    expect(resultAtColleague.segment.indivisible).toBe(true);
    expect(resultAtColleague.segment.estimatedTokens).toBeGreaterThan(0);
    expect(resultAtColleague.speakerSelfAddress).toBe("我");
    expect(resultAtColleague.addresseeAddresses[0].addresseeAddress).toBe("林清");
    expect(resultAtColleague.segment.text).toContain("沈砚自称「我」");
    expect(resultAtColleague.segment.text).toContain("称呼林清「林清」");
    expect(resultAtColleague.segment.text).toContain("关系阶段：共事");

    const resultAtEstranged = compileAddressContext({
      speaker: {
        characterId: SHEN_YAN,
        canonicalName: "沈砚",
        evaluationContext: {
          addressDictionary: createDictionary(),
          stageOrder: STAGE_ORDER,
          currentStage: "决裂",
          addresseeCharacterId: LIN_QING,
        },
      },
      addressees: [
        {
          characterId: LIN_QING,
          canonicalName: "林清",
          evaluationContext: {
            addressDictionary: createDictionary(),
            stageOrder: STAGE_ORDER,
            currentStage: "决裂",
            addresseeCharacterId: LIN_QING,
          },
        },
      ],
    });
    expect(resultAtEstranged.segment.text).toContain("沈某");
    expect(resultAtEstranged.segment.text).toContain("林大人");
  });

  it("未解锁称呼的对象被标记为未解析，不产出虚构称呼", () => {
    const OTHER_CHARACTER = "01900000-0000-7000-8000-000000000003";
    const result = compileAddressContext({
      speaker: {
        characterId: SHEN_YAN,
        canonicalName: "沈砚",
        evaluationContext: {
          addressDictionary: createDictionary(),
          stageOrder: STAGE_ORDER,
          currentStage: "初识",
          addresseeCharacterId: LIN_QING,
        },
      },
      addressees: [
        {
          characterId: OTHER_CHARACTER,
          canonicalName: "陆青",
          evaluationContext: {
            addressDictionary: createDictionary(),
            stageOrder: STAGE_ORDER,
            currentStage: "初识",
            addresseeCharacterId: OTHER_CHARACTER,
          },
        },
      ],
    });
    expect(result.addresseeAddresses).toEqual([]);
    expect(result.unresolvedAddresseeIds).toEqual([OTHER_CHARACTER]);
    expect(result.segment.text).toContain("沈砚自称「在下」");
  });
});
