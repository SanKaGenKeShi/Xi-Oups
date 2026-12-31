import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { FactionCardSchema, type FactionCard } from "../../core/world/faction-card";
import { LocationCardSchema, type LocationCard } from "../../core/world/location-card";
import {
  ACCESSIBILITY_LABELS,
  collectLocationSensoryDetails,
  createFactionDraft,
  createLocationDraft,
  describeFactionRelation,
  describeWorldRule,
  FACTION_STANCE_LABELS,
  filterFactionCards,
  filterLocationCards,
  findFactionRelationConflicts,
  findLocationAliasConflicts,
  joinStringList,
  LOCATION_TYPE_LABELS,
  parseCommaSeparatedList,
  parseFactionDraft,
  parseLocationDraft,
  RULE_VISIBILITY_LABELS,
} from "./world-card-ui";

function createOldHouseCard(): LocationCard {
  return {
    locationId: uuidv7(),
    version: 1,
    canonicalName: "旧宅",
    aliases: ["沈家老宅"],
    locationType: "residence",
    geography: "旧城东巷尽头",
    appearance: "青砖高墙",
    sensoryDetails: {
      sight: "窗纸泛黄",
      sound: "院中滴水",
      smell: "",
      touch: "",
      taste: "",
    },
    moodWords: ["沉寂"],
    socialRules: ["入内须卸剑"],
    accessibility: {
      level: "conditional",
      conditions: "持木牌",
      routes: ["东巷正门"],
    },
    relatedCharacterIds: [uuidv7()],
    appearanceSceneIds: [uuidv7()],
    freeNotes: "门槛下压着旧契",
  };
}

function createTeahouseCard(): LocationCard {
  return {
    ...createOldHouseCard(),
    locationId: uuidv7(),
    canonicalName: "茶馆",
    aliases: ["悦来茶馆"],
    locationType: "commercial",
    sensoryDetails: { sight: "", sound: "", smell: "", touch: "", taste: "" },
    moodWords: ["喧闹"],
    socialRules: [],
    accessibility: { level: "open", conditions: "", routes: [] },
  };
}

function createArchiveFaction(overrides: Partial<FactionCard> = {}): FactionCard {
  return {
    factionId: uuidv7(),
    version: 1,
    fullName: "藏书阁",
    shortName: "书阁",
    purpose: "保管旧案卷宗",
    powerStructure: [{ roleTitle: "阁主", characterId: null, responsibility: "裁定卷宗出入" }],
    coreMemberIds: [uuidv7()],
    resources: ["孤本藏书"],
    weaknesses: ["人手不足"],
    relations: [
      {
        targetFactionId: uuidv7(),
        stance: "hostile",
        publicStance: "互不往来",
        trueStance: "争夺卷宗",
        startSceneId: null,
      },
    ],
    internalFactions: [{ name: "校书派", orientation: "主张公开", leaderCharacterId: null }],
    regions: ["旧城东巷"],
    ...overrides,
  };
}

describe("世界设定卡界面辅助函数", () => {
  it("支持 2 字中文地点名「旧宅」「茶馆」按规范名与别名检索", () => {
    const oldHouse = createOldHouseCard();
    const teahouse = createTeahouseCard();

    expect(filterLocationCards([oldHouse, teahouse], { query: "旧宅" })).toEqual([oldHouse]);
    expect(filterLocationCards([oldHouse, teahouse], { query: "茶馆" })).toEqual([teahouse]);
    expect(filterLocationCards([oldHouse, teahouse], { query: "沈家老宅" })).toEqual([oldHouse]);
    expect(filterLocationCards([oldHouse, teahouse], { query: "悦来" })).toEqual([teahouse]);
    expect(filterLocationCards([oldHouse, teahouse], { locationType: "commercial" })).toEqual([teahouse]);
    expect(LOCATION_TYPE_LABELS[oldHouse.locationType]).toBe("居所");
    expect(ACCESSIBILITY_LABELS[oldHouse.accessibility.level]).toBe("附条件可达");
  });

  it("地点卡草稿解析保留稳定 ID 并拦截重复别名", () => {
    const oldHouse = createOldHouseCard();
    const draft = createLocationDraft(oldHouse);
    const updated = parseLocationDraft(oldHouse, {
      ...draft,
      aliases: "沈家老宅、东巷旧屋",
      moodWords: "沉寂、压抑",
      socialRules: "入内须卸剑、禁提旧案",
    });

    expect(updated?.locationId).toBe(oldHouse.locationId);
    expect(updated?.version).toBe(oldHouse.version + 1);
    expect(updated?.aliases).toEqual(["沈家老宅", "东巷旧屋"]);
    expect(updated?.moodWords).toEqual(["沉寂", "压抑"]);
    expect(updated?.socialRules).toEqual(["入内须卸剑", "禁提旧案"]);
    expect(parseLocationDraft(oldHouse, { ...draft, aliases: "旧宅" })).toBeNull();
    expect(findLocationAliasConflicts({
      ...oldHouse,
      aliases: ["沈家老宅", "旧宅", "沈家老宅"],
    })).toEqual(["旧宅", "沈家老宅"]);
    expect(collectLocationSensoryDetails(oldHouse)).toEqual(["视觉：窗纸泛黄", "听觉：院中滴水"]);
  });

  it("按势力简称检索并描述有向敌友关系", () => {
    const archive = createArchiveFaction();
    const patrol = createArchiveFaction({
      fullName: "巡夜司",
      shortName: "夜司",
      relations: [],
    });

    expect(filterFactionCards([archive, patrol], { query: "书阁" })).toEqual([archive]);
    expect(filterFactionCards([archive, patrol], { query: "夜司" })).toEqual([patrol]);
    expect(filterFactionCards([archive, patrol], { query: "藏书阁" })).toEqual([archive]);
    expect(FACTION_STANCE_LABELS[archive.relations[0]?.stance ?? "neutral"]).toBe("敌对");
    expect(describeFactionRelation(archive.relations[0] ?? patrol.relations[0] ?? {
      targetFactionId: uuidv7(),
      stance: "neutral",
    }, "夜司")).toBe("夜司 · 敌对（争夺卷宗）");
  });

  it("势力卡草稿解析与重复目标关系检测", () => {
    const archive = createArchiveFaction();
    const draft = createFactionDraft(archive);
    const updated = parseFactionDraft(archive, {
      ...draft,
      shortName: "藏书阁",
      resources: "孤本藏书、旧城人脉",
      weaknesses: "人手不足、依赖旧宅",
    });

    expect(updated?.factionId).toBe(archive.factionId);
    expect(updated?.shortName).toBe("藏书阁");
    expect(updated?.resources).toEqual(["孤本藏书", "旧城人脉"]);
    expect(parseFactionDraft(archive, { ...draft, shortName: "" })).toBeNull();
    expect(findFactionRelationConflicts({
      ...archive,
      relations: [
        archive.relations[0] as FactionCard["relations"][number],
        archive.relations[0] as FactionCard["relations"][number],
      ],
    })).toHaveLength(1);
    expect(FactionCardSchema.safeParse(archive).success).toBe(true);
    expect(LocationCardSchema.safeParse(createOldHouseCard()).success).toBe(true);
  });

  it("列表分隔与知悉层级文案保持一致", () => {
    expect(parseCommaSeparatedList("旧宅，茶馆、东巷\n藏书阁")).toEqual([
      "旧宅",
      "茶馆",
      "东巷",
      "藏书阁",
    ]);
    expect(joinStringList(["旧宅", "茶馆"])).toBe("旧宅、茶馆");
    expect(RULE_VISIBILITY_LABELS.author_only).toBe("作者知");
    expect(describeWorldRule({
      ruleId: uuidv7(),
      version: 1,
      title: "旧宅禁语",
      category: "taboo",
      ruleText: "不得提及旧案",
      costAndLimits: "失忆",
      visibility: "few_known",
      relatedLocationIds: [],
      relatedFactionIds: [],
    })).toBe("禁忌 · 少数人知：不得提及旧案");
  });
});
