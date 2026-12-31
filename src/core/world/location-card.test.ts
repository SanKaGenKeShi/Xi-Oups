import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { LocationCardSchema, type LocationCard } from "./location-card";

function createLocationCard(overrides: Partial<LocationCard> = {}): LocationCard {
  const card: LocationCard = {
    locationId: uuidv7(),
    version: 1,
    canonicalName: "旧宅",
    aliases: ["沈家老宅"],
    locationType: "residence",
    geography: "旧城东巷尽头",
    appearance: "青砖高墙，檐角塌了一角",
    sensoryDetails: {
      sight: "窗纸泛黄",
      sound: "院中滴水",
      smell: "潮湿木料",
      touch: "冰冷门环",
      taste: "",
    },
    moodWords: ["沉寂", "压抑"],
    socialRules: ["入内须卸剑", "不得直呼主人名讳"],
    accessibility: {
      level: "conditional",
      conditions: "需持有通行木牌",
      routes: ["东巷正门", "后院水道"],
    },
    relatedCharacterIds: [uuidv7()],
    appearanceSceneIds: [uuidv7()],
    freeNotes: "门槛下压着一张旧契",
  };
  return { ...card, ...overrides };
}

describe("location-card", () => {
  it("校验 2 字中文地点名「旧宅」「茶馆」与别名", () => {
    const oldHouse = createLocationCard();
    const teahouse = createLocationCard({
      canonicalName: "茶馆",
      aliases: ["悦来茶馆"],
      locationType: "commercial",
      accessibility: { level: "open", conditions: "", routes: [] },
    });

    expect(LocationCardSchema.safeParse(oldHouse).success).toBe(true);
    expect(LocationCardSchema.safeParse(teahouse).success).toBe(true);
    expect(oldHouse.canonicalName).toBe("旧宅");
    expect(teahouse.canonicalName).toBe("茶馆");
  });

  it("拒绝与规范名重复或互相重复的别名", () => {
    const duplicateCanonical = createLocationCard({ aliases: ["旧宅"] });
    const duplicateAlias = createLocationCard({ aliases: ["沈家老宅", "沈家老宅"] });

    expect(LocationCardSchema.safeParse(duplicateCanonical).success).toBe(false);
    expect(LocationCardSchema.safeParse(duplicateAlias).success).toBe(false);
  });

  it("在中文路径设定中保持地点 ID 稳定且可往返序列化", () => {
    const locationFilePath = "第一卷/旧宅与茶馆/settings/location/旧宅.json";
    const card = createLocationCard();
    const serialized = JSON.stringify(card);
    const parsed = LocationCardSchema.parse(JSON.parse(serialized));

    expect(locationFilePath).toContain("旧宅");
    expect(parsed.locationId).toBe(card.locationId);
    expect(parsed.canonicalName).toBe("旧宅");
    expect(parsed.socialRules).toEqual(card.socialRules);
  });
});
