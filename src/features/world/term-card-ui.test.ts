import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  TERM_CATEGORY_LABELS,
  UTF8_BOM,
  type TermCard,
} from "../../core/world/term-card";
import {
  createTermDraft,
  filterTermCardsByQuery,
  findTermDraftConflicts,
  parseTermDraft,
} from "./term-card-ui";

function createTermCard(overrides: Partial<TermCard> = {}): TermCard {
  return {
    termId: uuidv7(),
    version: 1,
    canonicalName: "旧宅",
    category: "properNoun",
    definition: "沈家位于旧城东巷的老宅",
    aliases: [{ aliasId: uuidv7(), text: "沈宅", note: "" }],
    firstAppearanceSceneId: null,
    firstAppearanceLabel: "第一卷·第三章",
    forbiddenMisspellings: ["旧宅子"],
    ...overrides,
  };
}

describe("术语卡界面辅助函数", () => {
  it("支持 2 字中文术语「旧宅」「茶馆」检索与类别标签", () => {
    const oldHouse = createTermCard();
    const teahouse = createTermCard({
      canonicalName: "茶馆",
      aliases: [{ aliasId: uuidv7(), text: "悦来", note: "" }],
      forbiddenMisspellings: ["茶楼"],
    });

    expect(filterTermCardsByQuery([oldHouse, teahouse], "旧宅")).toEqual([oldHouse]);
    expect(filterTermCardsByQuery([oldHouse, teahouse], "茶馆")).toEqual([teahouse]);
    expect(filterTermCardsByQuery([oldHouse, teahouse], "沈宅")).toEqual([oldHouse]);
    expect(TERM_CATEGORY_LABELS.properNoun).toBe("专名");
  });

  it("草稿编辑保留稳定 ID 并递增版本，新建时生成新 ID", () => {
    const oldHouse = createTermCard();
    const draft = createTermDraft(oldHouse);
    const updated = parseTermDraft(oldHouse, {
      ...draft,
      definition: `${UTF8_BOM}旧案发生地`,
      aliases: "沈宅、东巷旧屋",
      forbiddenMisspellings: "旧宅子、旧宅院",
    });

    expect(updated?.termId).toBe(oldHouse.termId);
    expect(updated?.version).toBe(2);
    expect(updated?.definition).toBe("旧案发生地");
    expect(updated?.aliases.map((alias) => alias.text)).toEqual(["沈宅", "东巷旧屋"]);
    expect(updated?.forbiddenMisspellings).toEqual(["旧宅子", "旧宅院"]);

    const created = parseTermDraft(createTermCard(), draft, { createNew: true });
    expect(created?.termId).not.toBe(oldHouse.termId);
    expect(created?.version).toBe(1);
  });

  it("检测与规范名或禁用误写冲突的别名", () => {
    const draft = {
      canonicalName: "茶馆",
      category: "properNoun" as const,
      definition: "旧城茶铺",
      aliases: "悦来、茶馆、旧宅子",
      firstAppearanceLabel: "",
      forbiddenMisspellings: "旧宅子",
    };
    expect(findTermDraftConflicts(draft)).toEqual(["茶馆", "旧宅子"]);
    expect(parseTermDraft(createTermCard(), {
      ...createTermDraft(createTermCard()),
      canonicalName: "",
    })).toBeNull();
  });
});
