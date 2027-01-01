import { describe, expect, it } from "vitest";
import { buildAddressContextForPrompt, compileAddressContext } from "./address-context";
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

describe("buildAddressContextForPrompt", () => {
  const LU_QING = "01900000-0000-7000-8000-000000000003";

  function createPromptInput(currentStage: string, addresseeCharacterIds: string[]) {
    const shenYanDictionary = AddressDictionarySchema.parse({
      selfAddresses: [
        { form: "在下", relationStage: "初识" },
        { form: "我", relationStage: "共事" },
        { form: "沈某", relationStage: "决裂" },
      ],
      addresseeAddresses: [
        { targetCharacterId: LIN_QING, form: "林姑娘", relationStage: "初识" },
        { targetCharacterId: LIN_QING, form: "林清", relationStage: "共事" },
        { targetCharacterId: LIN_QING, form: "林大人", relationStage: "决裂" },
        { targetCharacterId: LIN_QING, form: "清兄", relationStage: "共事", context: "私下" },
        { targetCharacterId: LU_QING, form: "陆先生", relationStage: "初识" },
      ],
    });
    return {
      viewpointCharacterId: SHEN_YAN,
      stageOrder: STAGE_ORDER,
      currentStage,
      addresseeCharacterIds,
      cards: [
        {
          characterId: SHEN_YAN,
          canonicalName: "沈砚",
          addressDictionary: shenYanDictionary,
        },
        {
          characterId: LIN_QING,
          canonicalName: "林清",
          addressDictionary: AddressDictionarySchema.parse({}),
        },
        {
          characterId: LU_QING,
          canonicalName: "陆青",
          addressDictionary: AddressDictionarySchema.parse({}),
        },
      ],
    };
  }

  it("由角色卡称呼词典、视点人物与受话人推导 2 字中文人名及多别名的对白约束", () => {
    const result = buildAddressContextForPrompt(createPromptInput("共事", [LIN_QING, LU_QING]));
    expect(result.segment.indivisible).toBe(true);
    expect(result.speakerSelfAddress).toBe("我");
    expect(result.addresseeAddresses.map((item) => item.addresseeAddress)).toEqual([
      "林清",
      "陆先生",
    ]);
    expect(result.addresseeAddresses.map((item) => item.addresseePart)).toEqual([
      "称呼林清「林清」",
      "称呼陆青「陆先生」",
    ]);
    expect(result.segment.text).toContain("沈砚自称「我」");
    expect(result.segment.text).toContain("称呼林清「林清」");
    expect(result.segment.text).toContain("称呼陆青「陆先生」");
    expect(result.segment.text).not.toContain("清兄");
  });

  it("同一人随关系阶段切换称谓时输出当前阶段的唯一称呼", () => {
    const atFirstMeeting = buildAddressContextForPrompt(createPromptInput("初识", [LIN_QING]));
    expect(atFirstMeeting.speakerSelfAddress).toBe("在下");
    expect(atFirstMeeting.addresseeAddresses[0].addresseeAddress).toBe("林姑娘");
    expect(atFirstMeeting.segment.text).toContain("称呼林清「林姑娘」");

    const atEstrangement = buildAddressContextForPrompt(createPromptInput("决裂", [LIN_QING]));
    expect(atEstrangement.speakerSelfAddress).toBe("沈某");
    expect(atEstrangement.addresseeAddresses[0].addresseeAddress).toBe("林大人");
    expect(atEstrangement.segment.text).toContain("称呼林清「林大人」");
  });

  it("视点人物不在角色卡列表中时明确报错", () => {
    const input = createPromptInput("共事", [LIN_QING]);
    expect(() =>
      buildAddressContextForPrompt({
        ...input,
        viewpointCharacterId: LU_QING,
      }),
    ).toThrow(/视点人物/);
  });
});
