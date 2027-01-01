import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import { CharacterCardSchema } from "./character-card";
import {
  detectRelationConflicts,
  findRelationAnchorOffsets,
  type RelationConflictInput,
} from "./relation-conflicts";
import { StateEventSchema } from "./state-event-stream";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_WAN = "01900000-0000-7000-8000-000000000002";
const RELATION_ID = "01900000-0000-7000-8000-000000000011";
const REVERSE_RELATION_ID = "01900000-0000-7000-8000-000000000012";
const START_SCENE = "01900000-0000-7000-8000-000000000021";
const LATER_SCENE = "01900000-0000-7000-8000-000000000022";

function makeCard(
  id: string,
  name: string,
  relations: {
    id: string;
    targetCharacterId: string;
    publicAttitude: string;
    trueAttitude: string;
    trustLevel: number;
    powerDifference: number;
    startSceneId: string | null;
  }[],
) {
  return CharacterCardSchema.parse({
    id,
    version: 1,
    canonicalName: name,
    displayName: name,
    identityLayer: { importance: "major" },
    voiceSampleLibrary: {
      positiveSamples: [1, 2, 3].map((index) => ({
        id: v7(),
        text: `${name}台词样本${index}`,
        isPositiveExample: true,
      })),
      negativeSamples: [],
    },
    relationLayer: relations,
  });
}

describe("F2.5 独立关系冲突提示", () => {
  it("识别卡面公开态度与真实态度矛盾，不修改角色卡", () => {
    const input: RelationConflictInput = {
      cards: [
        makeCard(SHEN_YAN, "沈砚", [
          {
            id: RELATION_ID,
            targetCharacterId: LIN_WAN,
            publicAttitude: "表面上信任林晚",
            trueAttitude: "暗中敌视林晚",
            trustLevel: 2,
            powerDifference: 0,
            startSceneId: START_SCENE,
          },
        ]),
        makeCard(LIN_WAN, "林晚", []),
      ],
    };
    const originalCard = makeCard(SHEN_YAN, "沈砚", [
      {
        id: RELATION_ID,
        targetCharacterId: LIN_WAN,
        publicAttitude: "表面上信任林晚",
        trueAttitude: "暗中敌视林晚",
        trustLevel: 2,
        powerDifference: 0,
        startSceneId: START_SCENE,
      },
    ]);
    const conflicts = detectRelationConflicts(input);
    expect(conflicts.some((conflict) => conflict.code === "attitude-contradiction")).toBe(true);
    expect(conflicts[0].message).toContain("沈砚");
    expect(conflicts[0].message).toContain("林晚");
    expect(conflicts[0].evidence.ownerCharacterId).toBe(SHEN_YAN);
    expect(conflicts[0].evidence.targetCharacterId).toBe(LIN_WAN);
    expect(originalCard.relationLayer[0].publicAttitude).toBe("表面上信任林晚");
  });

  it("识别时间线冲突并给出中文场景的 UTF-16 偏移与实体引用", () => {
    const earlierEvent = StateEventSchema.parse({
      id: v7(),
      type: "relation",
      targetCharacterId: SHEN_YAN,
      narrativeOrder: 1,
      payload: {
        kind: "relation",
        state: {
          targetCharacterId: LIN_WAN,
          publicAttitude: "敌视林晚",
          trueAttitude: "敌视林晚",
          trustLevel: -3,
          powerDifference: 0,
          stance: "hostile",
        },
      },
    });
    const input: RelationConflictInput = {
      cards: [
        makeCard(SHEN_YAN, "沈砚", [
          {
            id: RELATION_ID,
            targetCharacterId: LIN_WAN,
            publicAttitude: "与林晚结盟",
            trueAttitude: "与林晚结盟",
            trustLevel: 3,
            powerDifference: 0,
            startSceneId: LATER_SCENE,
          },
        ]),
        makeCard(LIN_WAN, "林晚", []),
      ],
      stateEvents: [
        {
          ...earlierEvent,
          narrativeOrder: 1,
        },
        StateEventSchema.parse({
          id: LATER_SCENE,
          type: "location",
          targetCharacterId: SHEN_YAN,
          narrativeOrder: 4,
          payload: { kind: "location", locationId: null, locationName: "旧宅" },
        }),
      ],
      sceneTextByNode: {
        [START_SCENE]: "沈砚在茶馆遇见林晚，林晚递出茶杯。",
      },
    };
    const conflicts = detectRelationConflicts(input);
    expect(conflicts.some((conflict) => conflict.code === "timeline-conflict")).toBe(true);
    const timeline = conflicts.find((conflict) => conflict.code === "timeline-conflict");
    expect(timeline?.evidence.eventIds).toContain(earlierEvent.id);
    expect(timeline?.evidence.narrativeOrder).toBe(1);
    expect(findRelationAnchorOffsets("沈砚在茶馆遇见林晚", "沈砚")?.start).toBe(0);
  });

  it("识别双向关系信任度与态度方向不一致", () => {
    const input: RelationConflictInput = {
      cards: [
        makeCard(SHEN_YAN, "沈砚", [
          {
            id: RELATION_ID,
            targetCharacterId: LIN_WAN,
            publicAttitude: "信任林晚",
            trueAttitude: "信任林晚",
            trustLevel: 4,
            powerDifference: 1,
            startSceneId: START_SCENE,
          },
        ]),
        makeCard(LIN_WAN, "林晚", [
          {
            id: REVERSE_RELATION_ID,
            targetCharacterId: SHEN_YAN,
            publicAttitude: "敌视沈砚",
            trueAttitude: "敌视沈砚",
            trustLevel: -2,
            powerDifference: -1,
            startSceneId: START_SCENE,
          },
        ]),
      ],
    };
    const conflicts = detectRelationConflicts(input);
    const bidirectional = conflicts.filter((conflict) => conflict.code === "bidirectional-inconsistency");
    expect(bidirectional).toHaveLength(1);
    expect(bidirectional[0].message).toContain("信任度");
    expect(bidirectional[0].message).toContain("态度方向相反");
  });

  it("一致的关系与无场景输入不报冲突", () => {
    const input: RelationConflictInput = {
      cards: [
        makeCard(SHEN_YAN, "沈砚", [
          {
            id: RELATION_ID,
            targetCharacterId: LIN_WAN,
            publicAttitude: "敬重林晚",
            trueAttitude: "敬重林晚",
            trustLevel: 3,
            powerDifference: 1,
            startSceneId: null,
          },
        ]),
        makeCard(LIN_WAN, "林晚", [
          {
            id: REVERSE_RELATION_ID,
            targetCharacterId: SHEN_YAN,
            publicAttitude: "信赖沈砚",
            trueAttitude: "信赖沈砚",
            trustLevel: 2,
            powerDifference: 1,
            startSceneId: null,
          },
        ]),
      ],
    };
    expect(detectRelationConflicts(input)).toEqual([]);
  });
});
