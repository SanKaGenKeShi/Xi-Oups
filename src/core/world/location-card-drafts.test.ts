import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  defaultLocationDraft,
  findCrossLocationAliasConflicts,
  findLocationDraftAliasConflicts,
  LocationCardDraftSchema,
  parseLocationCardDraft,
} from "./location-card-drafts";

describe("location-card-drafts", () => {
  it("用 2 字中文地点名「茶寮」推导默认草稿并构造地点卡", () => {
    const locationId = uuidv7();
    const draft = defaultLocationDraft("茶寮", "commercial");

    expect(draft.canonicalName).toBe("茶寮");
    expect(draft.locationType).toBe("commercial");
    expect(draft.accessibilityLevel).toBe("open");
    expect(LocationCardDraftSchema.safeParse(draft).success).toBe(true);

    const result = parseLocationCardDraft(
      { ...draft, aliases: ["旧茶寮"], moodWords: ["喧闹"] },
      { locationId },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.card.locationId).toBe(locationId);
      expect(result.card.canonicalName).toBe("茶寮");
      expect(result.card.aliases).toEqual(["旧茶寮"]);
      expect(result.card.version).toBe(1);
    }
  });

  it("检测别名与规范名重复及别名之间重复", () => {
    const draft = {
      ...defaultLocationDraft("茶寮"),
      aliases: ["茶寮", "东巷茶寮", "东巷茶寮"],
    };

    const conflicts = findLocationDraftAliasConflicts(draft);
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0]?.conflictsWithCanonicalName).toBe(true);
    expect(conflicts[0]?.reason).toBe("别名与规范名重复");
    expect(conflicts[1]?.duplicateAlias).toBe(true);
    expect(conflicts[1]?.reason).toBe("同一地点卡的别名重复");
    expect(parseLocationCardDraft(draft, { locationId: uuidv7() }).ok).toBe(false);
  });

  it("跨地点卡检测规范名或别名撞名", () => {
    const draft = {
      ...defaultLocationDraft("茶寮"),
      aliases: ["沈宅"],
    };
    const conflicts = findCrossLocationAliasConflicts(draft, [
      { locationId: uuidv7(), canonicalName: "旧宅", aliases: ["沈宅"] },
      { locationId: uuidv7(), canonicalName: "茶寮", aliases: [] },
    ]);

    expect(conflicts).toHaveLength(2);
    expect(conflicts[0]?.alias).toBe("沈宅");
    expect(conflicts[1]?.alias).toBe("茶寮");
  });

  it("空白规范名与非法稳定 ID 在边界被拒绝", () => {
    const locationId = uuidv7();
    expect(defaultLocationDraft("  ").canonicalName).toBe("");
    expect(parseLocationCardDraft({ ...defaultLocationDraft("茶寮"), canonicalName: "  " }, { locationId }).ok).toBe(false);
    expect(parseLocationCardDraft(defaultLocationDraft("茶寮"), { locationId: "not-a-uuid" }).ok).toBe(false);
  });
});
