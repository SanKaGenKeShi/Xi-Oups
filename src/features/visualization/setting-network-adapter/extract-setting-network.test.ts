import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import type { CharacterCard } from "../../../core/character/character-card";
import type { FactionCard } from "../../../core/world/faction-card";
import type { ItemCard } from "../../../core/item/item-card";
import type { LocationCard } from "../../../core/world/location-card";
import type { TermCard } from "../../../core/world/term-card";
import type { WorldRule } from "../../../core/world/world-rules";
import { buildSettingNetworkLayout } from "../setting-network-graph";
import { extractSettingNetwork } from "./extract-setting-network";

const SCENE_PATH = "第一卷/第三章·夜雨/茶寮.md";
const SHEN_YAN_ID = "01900000-0000-7000-8000-000000000001";
const LIN_QING_ID = "01900000-0000-7000-8000-000000000002";

function createCharacterCard(id: string, canonicalName: string): CharacterCard {
  return {
    id,
    version: 1,
    canonicalName,
    displayName: canonicalName,
    reading: "",
    aliasTable: [],
    identityLayer: {
      gender: "",
      age: "",
      appearance: "",
      voice: "",
      occupation: "",
      affiliation: "",
      firstAppearanceSceneId: null,
      importance: "protagonist",
    },
    psychologyLayer: {
      coreDesire: "",
      surfaceGoal: "",
      fear: "",
      valuePriorities: [],
      personalityDimensions: [],
      characterArc: "",
      innerConflict: "",
      trauma: "",
    },
    behaviorLayer: {
      verbalTics: [],
      dictionLevel: "",
      sentencePreferences: "",
      forbiddenWords: [],
      habitualActions: [],
      reactionUnderPressure: "",
      decisionPattern: "",
      knowledgeBoundary: { knows: [], doesNotKnow: [], mistakenlyBelieves: [] },
      abilityBoundary: { strengths: [], limitations: [] },
    },
    voiceSampleLibrary: { positiveSamples: [], negativeSamples: [] },
    relationLayer: [],
    freeNotes: { text: "", referenceImages: [], colorPalette: [], moodWords: [] },
    addressDictionary: { selfAddresses: [], addresseeAddresses: [] },
  };
}

function createLocationCard(characterIds: readonly string[]): LocationCard {
  return {
    locationId: uuidv7(),
    version: 1,
    canonicalName: "茶寮",
    aliases: ["旧茶寮"],
    locationType: "commercial",
    geography: SCENE_PATH,
    appearance: "",
    sensoryDetails: { sight: "", sound: "", smell: "", touch: "", taste: "" },
    moodWords: [],
    socialRules: [],
    accessibility: { level: "open", conditions: "", routes: [] },
    relatedCharacterIds: [...characterIds],
    appearanceSceneIds: [],
    freeNotes: "",
  };
}

function createFactionCard(memberId: string): FactionCard {
  return {
    factionId: uuidv7(),
    version: 1,
    fullName: "沈门",
    shortName: "沈门",
    purpose: "",
    powerStructure: [],
    coreMemberIds: [memberId],
    resources: [],
    weaknesses: [],
    relations: [],
    internalFactions: [],
    regions: [],
  };
}

function createItemCard(characterId: string, locationId: string): ItemCard {
  return {
    id: uuidv7(),
    version: 1,
    name: "旧灯",
    aliasTable: [],
    appearance: "",
    properties: { category: "", material: "", physicalDescription: "", ruleText: "", restrictions: [] },
    origin: { summary: "", creationContext: "", acquisitionContext: "" },
    maker: "",
    firstAppearanceSceneId: null,
    importance: "key",
    references: { characterIds: [characterId], locationIds: [locationId] },
    notes: { text: "", referenceImages: [], moodWords: [] },
  };
}

function createTermCard(): TermCard {
  return {
    termId: uuidv7(),
    version: 1,
    canonicalName: "沈门",
    category: "properNoun",
    definition: "旧城中的门第",
    aliases: [{ aliasId: uuidv7(), text: "沈家", note: "" }],
    firstAppearanceSceneId: null,
    firstAppearanceLabel: "第一卷·第三章",
    forbiddenMisspellings: [],
  };
}

function createWorldRule(locationId: string, factionId: string, visibility: WorldRule["visibility"]): WorldRule {
  return {
    ruleId: uuidv7(),
    version: 1,
    title: "旧宅禁语",
    category: "taboo",
    ruleText: "不得提及旧案",
    costAndLimits: "",
    visibility,
    relatedLocationIds: [locationId],
    relatedFactionIds: [factionId],
  };
}

describe("设定网络卡片提取", () => {
  it("纳入术语卡与世界观规则，并补全地点/势力/物品关联", () => {
    const shenYan = createCharacterCard(SHEN_YAN_ID, "沈砚");
    const linQing = createCharacterCard(LIN_QING_ID, "林清");
    const location = createLocationCard([SHEN_YAN_ID]);
    const faction = createFactionCard(LIN_QING_ID);
    const item = createItemCard(SHEN_YAN_ID, location.locationId);
    const term = createTermCard();
    const rule = createWorldRule(location.locationId, faction.factionId, "few_known");

    const extracted = extractSettingNetwork({
      characterCards: [shenYan, linQing],
      locationCards: [location],
      factionCards: [faction],
      itemCards: [item],
      termCards: [term],
      worldRules: [rule],
    });

    expect(extracted.entities.filter((entity) => entity.kind === "term").map((entity) => entity.displayName)).toEqual(["沈门"]);
    expect(extracted.entities.filter((entity) => entity.kind === "worldRule").map((entity) => entity.displayName)).toEqual(["旧宅禁语"]);
    expect(extracted.references.some((reference) => reference.sourceEntityId === item.id && reference.targetEntityId === location.locationId && reference.relationLabel === "关联地点")).toBe(true);
    expect(extracted.references.some((reference) => reference.sourceEntityId === location.locationId && reference.targetEntityId === SHEN_YAN_ID)).toBe(true);
    expect(extracted.references.some((reference) => reference.sourceEntityId === rule.ruleId && reference.targetEntityId === location.locationId && reference.relationLabel === "适用地点（少数人知）")).toBe(true);
    expect(extracted.references.some((reference) => reference.sourceEntityId === rule.ruleId && reference.targetEntityId === faction.factionId && reference.relationLabel === "约束势力（少数人知）")).toBe(true);

    const layout = buildSettingNetworkLayout(extracted.entities, extracted.references);
    expect(layout.nodes.find((node) => node.data.kind === "term")?.data.label).toBe("沈门");
    expect(layout.nodes.find((node) => node.data.kind === "worldRule")?.data.label).toBe("旧宅禁语");
    expect(layout.edges.every((edge) => edge.source !== SCENE_PATH && edge.target !== SCENE_PATH)).toBe(true);
    expect(layout.truncatedEdges).toBe(0);
  });

  it("按知悉层级过滤规则节点与边，且不把术语别名 ID 当悬空引用", () => {
    const location = createLocationCard([]);
    const faction = createFactionCard(SHEN_YAN_ID);
    const term = createTermCard();
    const authorOnlyRule = createWorldRule(location.locationId, faction.factionId, "author_only");
    const allKnownRule = createWorldRule(location.locationId, faction.factionId, "all_known");

    const extracted = extractSettingNetwork(
      {
        locationCards: [location],
        factionCards: [faction],
        termCards: [term],
        worldRules: [authorOnlyRule, allKnownRule],
      },
      { maxVisibility: "few_known" },
    );

    expect(extracted.entities.filter((entity) => entity.kind === "worldRule").map((entity) => entity.entityId)).toEqual([allKnownRule.ruleId]);
    expect(extracted.references.some((reference) => reference.sourceEntityId === authorOnlyRule.ruleId)).toBe(false);
    expect(extracted.references.some((reference) => reference.relationLabel === "别名")).toBe(false);

    const withAliases = extractSettingNetwork({ termCards: [term] }, { includeTermAliases: true });
    expect(withAliases.references.some((reference) => reference.relationLabel === "别名")).toBe(true);
    const layout = buildSettingNetworkLayout(withAliases.entities, withAliases.references);
    expect(layout.edges).toHaveLength(0);
  });

  it("重复卡片 ID 去重且保留中文 2 字人名与中文路径", () => {
    const shenYan = createCharacterCard(SHEN_YAN_ID, "沈砚");
    const extracted = extractSettingNetwork({
      characterCards: [shenYan, shenYan],
      locationCards: [createLocationCard([SHEN_YAN_ID])],
    });

    expect(extracted.entities.filter((entity) => entity.entityId === SHEN_YAN_ID)).toHaveLength(1);
    expect(extracted.entities.map((entity) => entity.displayName)).toContain("沈砚");
    expect(extracted.entities.map((entity) => entity.displayName)).toContain("茶寮");
    expect(SCENE_PATH).toContain("茶寮");
  });

  it("地点卡经共同出场角色参与连线，保留 2 字中文人名与不同关系标签", () => {
    const firstLocation = createLocationCard([SHEN_YAN_ID, LIN_QING_ID]);
    const secondLocation = createLocationCard([SHEN_YAN_ID]);
    const shenYan = createCharacterCard(SHEN_YAN_ID, "沈砚");
    const linQing = createCharacterCard(LIN_QING_ID, "林清");

    const extracted = extractSettingNetwork({
      characterCards: [shenYan, linQing],
      locationCards: [firstLocation, secondLocation],
    });
    const coLocationReferences = extracted.references.filter((reference) =>
      reference.relationLabel.startsWith("共现角色"),
    );

    expect(coLocationReferences).toHaveLength(1);
    expect(coLocationReferences[0].relationLabel).toBe(`共现角色 ${SHEN_YAN_ID}`);
    expect(coLocationReferences[0].sourceEntityId).toBe(firstLocation.locationId);
    expect(coLocationReferences[0].targetEntityId).toBe(secondLocation.locationId);

    const layout = buildSettingNetworkLayout(extracted.entities, extracted.references);
    expect(layout.nodes.find((node) => node.data.label === "沈砚")?.data.label).toBe("沈砚");
    expect(layout.edges.some((edge) => edge.id === coLocationReferences[0].referenceId)).toBe(true);
    expect(layout.edges.some((edge) => edge.label === "关联角色" && edge.target === SHEN_YAN_ID)).toBe(true);
    expect(layout.truncatedEdges).toBe(0);
  });
});
