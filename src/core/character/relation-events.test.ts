import { describe, expect, it } from "vitest";
import {
  detectRelationshipConflicts,
  evaluateRelationshipState,
  RelationshipBaselineSchema,
  RelationshipChangeEventSchema,
} from "./relation-events";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_QING = "01900000-0000-7000-8000-000000000002";
const RELATION_ID = "01900000-0000-7000-8000-000000000011";
const SCENE_TWO = "01900000-0000-7000-8000-000000000021";
const SCENE_TWENTY = "01900000-0000-7000-8000-000000000022";

const BASELINE = RelationshipBaselineSchema.parse({
  relationEntryId: RELATION_ID,
  ownerCharacterId: SHEN_YAN,
  targetCharacterId: LIN_QING,
  publicAttitude: "客气",
  trueAttitude: "戒备",
  trustLevel: -2,
  powerDifference: 0,
});

function createEvent(overrides: Record<string, unknown> = {}) {
  return RelationshipChangeEventSchema.parse({
    eventId: "01900000-0000-7000-8000-000000000031",
    relationEntryId: RELATION_ID,
    ownerCharacterId: SHEN_YAN,
    targetCharacterId: LIN_QING,
    startSceneId: SCENE_TWO,
    narrativeOrder: 2,
    publicAttitude: "",
    trueAttitude: "",
    trustDelta: 1,
    powerDifferenceDelta: 0,
    ...overrides,
  });
}

describe("F2.5 关系变化事件", () => {
  it("按叙事顺序累加 2 字中文人名「沈砚」对「林清」的关系状态", () => {
    const events = [
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000031",
        narrativeOrder: 2,
        startSceneId: SCENE_TWO,
        publicAttitude: "同行",
        trueAttitude: "试探",
        trustDelta: 2,
        powerDifferenceDelta: -1,
      }),
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000032",
        narrativeOrder: 20,
        startSceneId: SCENE_TWENTY,
        trueAttitude: "托付",
        trustDelta: 3,
        powerDifferenceDelta: 1,
      }),
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000033",
        narrativeOrder: 21,
        startSceneId: SCENE_TWENTY,
        trustDelta: 5,
      }),
    ];

    const atSceneTwo = evaluateRelationshipState(BASELINE, events, 2);
    expect(atSceneTwo.publicAttitude).toBe("同行");
    expect(atSceneTwo.trueAttitude).toBe("试探");
    expect(atSceneTwo.trustLevel).toBe(0);
    expect(atSceneTwo.powerDifference).toBe(-1);
    expect(atSceneTwo.appliedEventIds).toEqual([events[0].eventId]);

    const atSceneTwenty = evaluateRelationshipState(BASELINE, events, 20);
    expect(atSceneTwenty.trueAttitude).toBe("托付");
    expect(atSceneTwenty.trustLevel).toBe(3);
    expect(atSceneTwenty.powerDifference).toBe(0);
    expect(atSceneTwenty.appliedEventIds).toEqual([events[0].eventId, events[1].eventId]);

    const atSceneTwentyOne = evaluateRelationshipState(BASELINE, events, 21);
    expect(atSceneTwentyOne.trustLevel).toBe(5);
  });

  it("检测冲突事件、信任度越界与同一叙事位置重复事件", () => {
    const events = [
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000041",
        narrativeOrder: 5,
        trustDelta: 6,
      }),
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000042",
        narrativeOrder: 5,
        trustDelta: 1,
        powerDifferenceDelta: 6,
      }),
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000043",
        narrativeOrder: 7,
        ownerCharacterId: LIN_QING,
      }),
    ];
    const conflicts = detectRelationshipConflicts(BASELINE, events);
    const kinds = conflicts.map((conflict) => conflict.kind);
    expect(kinds).toContain("trust-out-of-range");
    expect(kinds).toContain("power-difference-out-of-range");
    expect(kinds).toContain("duplicate-event-order");
    expect(kinds).toContain("mismatched-relation-entry");
  });

  it("事件流自洽时无冲突", () => {
    const events = [
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000051",
        narrativeOrder: 3,
        trustDelta: 1,
      }),
      createEvent({
        eventId: "01900000-0000-7000-8000-000000000052",
        narrativeOrder: 8,
        trustDelta: -1,
        powerDifferenceDelta: 2,
      }),
    ];
    expect(detectRelationshipConflicts(BASELINE, events)).toEqual([]);
  });
});
