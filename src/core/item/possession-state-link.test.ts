import { describe, expect, it } from "vitest";
import { StoryTimeKeySchema, type ResolvedTick } from "../storytime";
import type { StateEvent } from "../character/state-event-stream";
import type { PossessionEvent } from "./possession-stream";
import { evaluatePossessionStateLink } from "./possession-state-link";

const ITEM_ID = "01900000-0000-7000-8000-000000000010";
const SHEN_YAN_ID = "01900000-0000-7000-8000-000000000001";
const LIN_QING_ID = "01900000-0000-7000-8000-000000000002";
const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000003";

function possessionEvent(overrides: Partial<PossessionEvent> & Pick<PossessionEvent, "eventId" | "narrativeOrder">): PossessionEvent {
  return {
    itemId: ITEM_ID,
    holderKind: "character",
    holderId: SHEN_YAN_ID,
    action: "acquired",
    sourceSceneId: null,
    note: "",
    storyTimeKey: null,
    ...overrides,
  };
}

function statePossessionEvent(
  eventId: string,
  characterId: string,
  narrativeOrder: number,
  acquired: boolean,
  storyTimeKey: ReturnType<typeof StoryTimeKeySchema.parse> | null = null,
): StateEvent {
  return {
    id: eventId,
    type: "possession",
    targetCharacterId: characterId,
    narrativeOrder,
    storyTimeKey,
    payload: { kind: "possession", itemId: ITEM_ID, itemName: "旧灯", acquired },
  };
}

describe("物品持有者流转与角色状态事件流双向一致性", () => {
  it("获得与转交一致时只产时间线、不产待确认问题", () => {
    const evaluation = evaluatePossessionStateLink({
      possessionEvents: [
        possessionEvent({ eventId: "01900000-0000-7000-8000-000000000101", narrativeOrder: 2 }),
        possessionEvent({
          eventId: "01900000-0000-7000-8000-000000000102",
          narrativeOrder: 6,
          action: "transferred",
          holderId: LIN_QING_ID,
        }),
      ],
      stateEvents: [
        statePossessionEvent("01900000-0000-7000-8000-000000000201", SHEN_YAN_ID, 2, true),
        statePossessionEvent("01900000-0000-7000-8000-000000000202", SHEN_YAN_ID, 6, false),
        statePossessionEvent("01900000-0000-7000-8000-000000000203", LIN_QING_ID, 6, true),
      ],
    });

    expect(evaluation.conflicts).toEqual([]);
    expect(evaluation.acquisitionTimeline.map((entry) => [entry.itemId, entry.characterId, entry.narrativeOrder])).toEqual([
      [ITEM_ID, SHEN_YAN_ID, 2],
      [ITEM_ID, LIN_QING_ID, 6],
    ]);
  });

  it("角色状态事件缺失获得或遗失时输出带叙事锚点的待确认冲突", () => {
    const evaluation = evaluatePossessionStateLink({
      possessionEvents: [
        possessionEvent({ eventId: "01900000-0000-7000-8000-000000000111", narrativeOrder: 4 }),
        possessionEvent({
          eventId: "01900000-0000-7000-8000-000000000112",
          narrativeOrder: 8,
          action: "lost",
        }),
      ],
      stateEvents: [
        statePossessionEvent("01900000-0000-7000-8000-000000000211", SHEN_YAN_ID, 5, true),
      ],
    });

    expect(evaluation.conflicts.map((conflict) => conflict.kind)).toEqual([
      "missing_character_acquisition",
      "missing_character_loss",
    ]);
    expect(evaluation.conflicts[0].narrativeOrder).toBe(4);
    expect(evaluation.conflicts[1].narrativeOrder).toBe(8);
    expect(evaluation.conflicts[0].suppressionKey).toContain("01900000-0000-7000-8000-000000000111");
  });

  it("角色状态事件多出获得记录时反向报告冲突，并共用故事时间锚点求值", () => {
    const anchorTicksById = new Map<string, ResolvedTick>([[ANCHOR_EVENT_ID, { startTick: 30, endTick: 30 }]]);
    const evaluation = evaluatePossessionStateLink({
      anchorTicksById,
      possessionEvents: [],
      stateEvents: [
        statePossessionEvent(
          "01900000-0000-7000-8000-000000000301",
          SHEN_YAN_ID,
          3,
          true,
          StoryTimeKeySchema.parse({
            precision: "day",
            startTick: 0,
            endTick: 0,
            anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -10 },
          }),
        ),
      ],
    });

    expect(evaluation.conflicts.map((conflict) => conflict.kind)).toEqual([
      "unexpected_character_acquisition",
    ]);
    expect(evaluation.conflicts[0].stateEventId).toBe("01900000-0000-7000-8000-000000000301");
    expect(evaluation.acquisitionTimeline).toEqual([]);
  });
});
