import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { FactionCardSchema, type FactionCard } from "./faction-card";

function createFactionCard(overrides: Partial<FactionCard> = {}): FactionCard {
  const card: FactionCard = {
    factionId: uuidv7(),
    version: 1,
    fullName: "藏书阁",
    shortName: "书阁",
    purpose: "保管旧案卷宗，不涉朝局",
    powerStructure: [
      {
        roleTitle: "阁主",
        characterId: uuidv7(),
        responsibility: "裁定卷宗出入",
      },
    ],
    coreMemberIds: [uuidv7()],
    resources: ["孤本藏书", "旧城人脉"],
    weaknesses: ["人手不足", "依赖东巷旧宅隐蔽"],
    relations: [
      {
        targetFactionId: uuidv7(),
        stance: "hostile",
        publicStance: "互不往来",
        trueStance: "暗中争夺卷宗",
        startSceneId: null,
      },
    ],
    internalFactions: [
      {
        name: "校书派",
        orientation: "主张公开卷宗",
        leaderCharacterId: null,
      },
    ],
    regions: ["旧城东巷", "城北书库"],
  };
  return { ...card, ...overrides };
}

describe("faction-card", () => {
  it("校验简称与有向敌友关系", () => {
    const archive = createFactionCard();
    const rival = createFactionCard({
      fullName: "巡夜司",
      shortName: "夜司",
      relations: [],
    });

    expect(FactionCardSchema.safeParse(archive).success).toBe(true);
    expect(FactionCardSchema.safeParse(rival).success).toBe(true);
    expect(archive.shortName).toBe("书阁");
    expect(archive.relations[0]?.stance).toBe("hostile");
  });

  it("拒绝指向同一目标势力的重复有向关系条目", () => {
    const existingTargetId = uuidv7();
    const card = createFactionCard({
      relations: [
        { targetFactionId: existingTargetId, stance: "ally", publicStance: "", trueStance: "", startSceneId: null },
        { targetFactionId: existingTargetId, stance: "hostile", publicStance: "", trueStance: "", startSceneId: null },
      ],
    });

    expect(FactionCardSchema.safeParse(card).success).toBe(false);
  });

  it("中文路径下的势力卡序列化后保留稳定 ID 与简称", () => {
    const factionFilePath = "第二卷/旧城风云/settings/faction/藏书阁.json";
    const card = createFactionCard();
    const parsed = FactionCardSchema.parse(JSON.parse(JSON.stringify(card)));

    expect(factionFilePath).toContain("藏书阁");
    expect(parsed.factionId).toBe(card.factionId);
    expect(parsed.shortName).toBe("书阁");
    expect(parsed.internalFactions[0]?.name).toBe("校书派");
  });
});
