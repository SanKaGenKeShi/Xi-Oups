import { describe, expect, it } from "vitest";
import { ActBlueprintSchema, SceneCardConsistencySchema, SceneCardSchema } from "./scene-card";
import { StoryTimeKeySchema } from "../storytime/story-time-key";

const CARD_ID = "01900000-0000-7000-8000-000000000010";
const NODE_ID = "01900000-0000-7000-8000-000000000011";
const TWO_CHAR_NAME_ID = "01900000-0000-7000-8000-000000000012";
const OTHER_CHARACTER_ID = "01900000-0000-7000-8000-000000000013";

describe("SceneCardSchema", () => {
  it("接受 2 字中文人名视点、中文地点与内联故事时间键", () => {
    const sceneCard = SceneCardConsistencySchema.parse({
      cardId: CARD_ID,
      nodeId: NODE_ID,
      viewpointCharacterId: TWO_CHAR_NAME_ID,
      storyTime: StoryTimeKeySchema.parse({ precision: "day", startTick: 30, endTick: 30 }),
      location: "长安西市·旧茶肆",
      presentCharacterIds: [TWO_CHAR_NAME_ID, OTHER_CHARACTER_ID],
      goal: "拿到旧案卷宗",
      conflict: "茶肆掌柜不肯交出钥匙",
      turningPoint: "沈砚认出掌柜袖口的暗记",
      summary: "沈砚在西市茶肆逼问掌柜",
      tension: 4,
      emotionalTone: "压抑",
      transition: "切至雨夜",
      hook: "卷宗里夹着一张画押",
      status: "draft",
    });
    expect(sceneCard.viewpointCharacterId).toBe(TWO_CHAR_NAME_ID);
    expect(sceneCard.location).toBe("长安西市·旧茶肆");
    expect(sceneCard.tension).toBe(4);
  });

  it("视点人物不在场时拒绝通过一致性校验，张力超界时拒绝基础校验", () => {
    const base = {
      cardId: CARD_ID,
      nodeId: NODE_ID,
      viewpointCharacterId: TWO_CHAR_NAME_ID,
      presentCharacterIds: [OTHER_CHARACTER_ID],
    };
    expect(SceneCardConsistencySchema.safeParse(base).success).toBe(false);
    expect(SceneCardSchema.safeParse(base).success).toBe(true);

    expect(
      SceneCardSchema.safeParse({ ...base, presentCharacterIds: [TWO_CHAR_NAME_ID], tension: 6 })
        .success,
    ).toBe(false);
  });
});

describe("ActBlueprintSchema", () => {
  it("接受中文核心冲突、起止节点与高潮节点", () => {
    const blueprint = ActBlueprintSchema.parse({
      blueprintId: "01900000-0000-7000-8000-000000000014",
      nodeId: NODE_ID,
      coreConflict: "沈砚必须在天亮前决定是否交出卷宗",
      startNodeId: "01900000-0000-7000-8000-000000000015",
      endNodeId: "01900000-0000-7000-8000-000000000016",
      climaxNodeId: "01900000-0000-7000-8000-000000000017",
      targetWordCount: 40000,
      segmentSummary: "入城、查案、对质三段推进",
    });
    expect(blueprint.coreConflict).toContain("沈砚");
    expect(blueprint.targetWordCount).toBe(40000);
  });
});
