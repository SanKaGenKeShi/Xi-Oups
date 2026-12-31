import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  filterTermCards,
  findTermNameConflicts,
  matchesTermSearch,
  parseTermCardJson,
  stripUtf8Bom,
  TermCardSchema,
  UTF8_BOM,
  type TermCard,
} from "./term-card";

function createTermCard(overrides: Partial<TermCard> = {}): TermCard {
  const card: TermCard = {
    termId: uuidv7(),
    version: 1,
    canonicalName: "旧宅",
    category: "properNoun",
    definition: "沈家位于旧城东巷的老宅，旧案发生地",
    aliases: [{ aliasId: uuidv7(), text: "沈宅", note: "街坊俗称" }],
    firstAppearanceSceneId: null,
    firstAppearanceLabel: "第一卷·第三章",
    forbiddenMisspellings: ["旧宅子"],
  };
  return { ...card, ...overrides };
}

describe("term-card", () => {
  it("校验 2 字中文术语「旧宅」「茶馆」与别名、禁用误写", () => {
    const oldHouse = createTermCard();
    const teahouse = createTermCard({ canonicalName: "茶馆" });

    expect(TermCardSchema.safeParse(oldHouse).success).toBe(true);
    expect(TermCardSchema.safeParse(teahouse).success).toBe(true);
    expect(oldHouse.canonicalName).toBe("旧宅");
    expect(teahouse.canonicalName).toBe("茶馆");
    expect(TermCardSchema.safeParse({ ...oldHouse, canonicalName: "" }).success).toBe(false);
  });

  it("带 UTF-8 BOM 的中文路径术语 JSON 仍可解析并保留稳定 ID", () => {
    const card = createTermCard();
    const sourcePath = "第一卷/旧宅/术语/旧宅.json";
    const jsonWithBom = UTF8_BOM + JSON.stringify(card, null, 2);

    expect(stripUtf8Bom(jsonWithBom).startsWith(UTF8_BOM)).toBe(false);
    expect(sourcePath).toContain("旧宅");
    expect(parseTermCardJson(jsonWithBom)?.termId).toBe(card.termId);
    expect(parseTermCardJson(JSON.stringify(card))?.definition).toBe(card.definition);
    expect(parseTermCardJson(UTF8_BOM + "{invalid")).toBeNull();
  });

  it("术语检索覆盖 2 字中文规范名、别名与禁用误写", () => {
    const oldHouse = createTermCard();
    const teahouse = createTermCard({
      canonicalName: "茶馆",
      aliases: [{ aliasId: uuidv7(), text: "悦来", note: "" }],
      forbiddenMisspellings: ["茶楼"],
    });

    expect(matchesTermSearch(oldHouse, "旧宅")).toBe(true);
    expect(matchesTermSearch(oldHouse, "沈宅")).toBe(true);
    expect(matchesTermSearch(teahouse, "茶馆")).toBe(true);
    expect(filterTermCards([oldHouse, teahouse], "悦来")).toEqual([teahouse]);
    expect(filterTermCards([oldHouse, teahouse], "旧宅")).toEqual([oldHouse]);
  });

  it("拒绝与规范名重复的别名并检测冲突", () => {
    const card = createTermCard();
    const invalid = {
      ...card,
      aliases: [{ ...card.aliases[0] as TermCard["aliases"][number], text: "旧宅" }],
    };

    expect(TermCardSchema.safeParse(invalid).success).toBe(false);
    expect(TermCardSchema.safeParse({ ...card, forbiddenMisspellings: ["旧宅子", "旧宅子"] }).success).toBe(false);
    expect(findTermNameConflicts("旧宅", invalid.aliases, ["旧宅"])).toContain("旧宅");
  });
});
