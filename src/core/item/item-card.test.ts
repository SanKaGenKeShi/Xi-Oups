import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import { ItemCardSchema } from "./item-card";

function createJadePendantCard(overrides: Record<string, unknown> = {}) {
  return {
    id: v7(),
    version: 1,
    name: "玉佩",
    aliasTable: [
      {
        id: v7(),
        text: "旧玉",
        type: "nickname",
        usagePeriod: "少年时期",
        note: "仅沈砚母亲称呼",
      },
    ],
    appearance: "半寸见方，青白温润，边缘有磨痕",
    properties: {
      category: "信物",
      material: "和田青玉",
      physicalDescription: "背面刻「砚」字",
      ruleText: "持佩者可凭半枚纹路开启藏书阁暗格",
      restrictions: [
        {
          id: v7(),
          text: "不得离开藏书阁十里",
          condition: "离阁即失灵",
          consequence: "暗格自锁",
        },
      ],
    },
    origin: {
      summary: "沈母遗留",
      creationContext: "沈家旧匠所制",
      acquisitionContext: "十三岁生辰赠予",
    },
    maker: "沈家老匠",
    firstAppearanceSceneId: v7(),
    importance: "key",
    references: {
      characterIds: [v7()],
      locationIds: [v7()],
    },
    notes: {
      text: "与卷宗上的印痕互为印证",
      referenceImages: ["设定/物品/玉佩.png"],
      moodWords: ["温润", "旧痕"],
    },
    ...overrides,
  };
}

describe("ItemCardSchema", () => {
  it("接受 2 字中文物品名「玉佩」「卷宗」与中文路径", () => {
    const jadePendant = ItemCardSchema.parse(createJadePendantCard());
    expect(jadePendant.name).toBe("玉佩");
    expect(jadePendant.aliasTable[0]?.text).toBe("旧玉");
    expect(jadePendant.properties.ruleText).toContain("藏书阁");
    expect(jadePendant.properties.restrictions[0]?.text).toBe("不得离开藏书阁十里");
    expect(jadePendant.notes.referenceImages).toEqual(["设定/物品/玉佩.png"]);

    const dossier = ItemCardSchema.parse(
      createJadePendantCard({
        name: "卷宗",
        aliasTable: [
          { id: v7(), text: "旧档", type: "abbreviation" },
        ],
        notes: { text: "存放于资料室/案卷/卷宗.md", referenceImages: [], moodWords: [] },
      }),
    );
    expect(dossier.name).toBe("卷宗");
    expect(dossier.aliasTable[0]?.text).toBe("旧档");
  });

  it("拒绝空规范名、重复别名与重复规则限制 ID", () => {
    expect(ItemCardSchema.safeParse(createJadePendantCard({ name: "  " })).success).toBe(false);
    expect(
      ItemCardSchema.safeParse(
        createJadePendantCard({
          aliasTable: [{ id: v7(), text: "玉佩", type: "nickname" }],
        }),
      ).success,
    ).toBe(false);

    const repeatedRestrictionId = v7();
    expect(
      ItemCardSchema.safeParse(
        createJadePendantCard({
          properties: {
            restrictions: [
              { id: repeatedRestrictionId, text: "不得离阁" },
              { id: repeatedRestrictionId, text: "不得示人" },
            ],
          },
        }),
      ).success,
    ).toBe(false);
  });

  it("在未知字段使用默认值时仍保持严格版本与重要度约束", () => {
    const minimalCard = ItemCardSchema.parse({
      id: v7(),
      version: 1,
      name: "卷宗",
      importance: "supporting",
    });
    expect(minimalCard.aliasTable).toEqual([]);
    expect(minimalCard.properties.restrictions).toEqual([]);
    expect(minimalCard.firstAppearanceSceneId).toBeNull();
    expect(minimalCard.references.characterIds).toEqual([]);

    expect(
      ItemCardSchema.safeParse({
        id: v7(),
        version: 0,
        name: "卷宗",
        importance: "supporting",
      }).success,
    ).toBe(false);
  });
});
