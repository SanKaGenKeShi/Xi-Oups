import { describe, expect, it } from "vitest";
import { evaluateAddressDictionaryByStage } from "./address-dictionary-evaluator";
import { AddressDictionarySchema } from "./character-card";

const ADDRESSEE_ID = "01900000-0000-7000-8000-000000000002";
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
        targetCharacterId: ADDRESSEE_ID,
        form: "林姑娘",
        relationStage: "初识",
      },
      {
        targetCharacterId: ADDRESSEE_ID,
        form: "林清",
        relationStage: "共事",
      },
      {
        targetCharacterId: ADDRESSEE_ID,
        form: "林大人",
        relationStage: "决裂",
      },
    ],
  });
}

describe("F2.15 角色内称呼词典按关系阶段求值", () => {
  it("关系阶段从「初识」切换到「共事」时切换自称与对 2 字中文人名「林清」的称呼", () => {
    const dictionary = createDictionary();
    const initial = evaluateAddressDictionaryByStage({
      addressDictionary: dictionary,
      stageOrder: STAGE_ORDER,
      currentStage: "初识",
      addresseeCharacterId: ADDRESSEE_ID,
    });
    expect(initial.selfAddress).toBe("在下");
    expect(initial.addresseeAddress).toBe("林姑娘");
    expect(initial.fallbackUsed).toBe(false);

    const colleague = evaluateAddressDictionaryByStage({
      addressDictionary: dictionary,
      stageOrder: STAGE_ORDER,
      currentStage: "共事",
      addresseeCharacterId: ADDRESSEE_ID,
    });
    expect(colleague.selfAddress).toBe("我");
    expect(colleague.addresseeAddress).toBe("林清");
    expect(colleague.fallbackUsed).toBe(false);

    const estranged = evaluateAddressDictionaryByStage({
      addressDictionary: dictionary,
      stageOrder: STAGE_ORDER,
      currentStage: "决裂",
      addresseeCharacterId: ADDRESSEE_ID,
    });
    expect(estranged.selfAddress).toBe("沈某");
    expect(estranged.addresseeAddress).toBe("林大人");
  });

  it("中间阶段没有新称呼时沿用上一阶段称呼并标记 fallbackUsed", () => {
    const dictionary = AddressDictionarySchema.parse({
      selfAddresses: [
        { form: "在下", relationStage: "初识" },
        { form: "沈某", relationStage: "决裂" },
      ],
      addresseeAddresses: [
        {
          targetCharacterId: ADDRESSEE_ID,
          form: "林姑娘",
          relationStage: "初识",
        },
      ],
    });
    const result = evaluateAddressDictionaryByStage({
      addressDictionary: dictionary,
      stageOrder: STAGE_ORDER,
      currentStage: "共事",
      addresseeCharacterId: ADDRESSEE_ID,
    });
    expect(result.selfAddress).toBe("在下");
    expect(result.addresseeAddress).toBe("林姑娘");
    expect(result.fallbackUsed).toBe(true);
  });

  it("未指定称呼对象时只返回自称", () => {
    const result = evaluateAddressDictionaryByStage({
      addressDictionary: createDictionary(),
      stageOrder: STAGE_ORDER,
      currentStage: "共事",
      addresseeCharacterId: null,
    });
    expect(result.selfAddress).toBe("我");
    expect(result.addresseeAddress).toBeNull();
    expect(result.addresseeCharacterId).toBeNull();
  });
});
