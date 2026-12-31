import { describe, expect, it } from "vitest";
import {
  describePossessionConflict,
  detectPossessionConflicts,
  evaluateItemPossession,
  listPossessionTimeline,
  renameHolderInEvents,
  type PossessionEvent,
} from "./possession-stream";

const ITEM_ID = "01900000-0000-7000-8000-000000000010" as const;
const SHEN_YAN_ID = "01900000-0000-7000-8000-000000000001" as const;
const LU_QING_ID = "01900000-0000-7000-8000-000000000002" as const;
const ARCHIVE_ID = "01900000-0000-7000-8000-000000000003" as const;

function createPossessionEvent(
  overrides: Partial<PossessionEvent> & { eventId: string; narrativeOrder: number },
): PossessionEvent {
  return {
    itemId: ITEM_ID,
    holderKind: "character",
    holderId: SHEN_YAN_ID,
    action: "acquired",
    sourceSceneId: null,
    note: "",
    ...overrides,
  };
}

describe("持有者流转事件流", () => {
  it("按叙事位置求值时回溯即时持有者，并支持 2 字中文物品与中文路径", () => {
    const events = [
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000101",
        narrativeOrder: 2,
        action: "acquired",
        holderId: SHEN_YAN_ID,
        note: "设定/物品/玉佩.md",
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000102",
        narrativeOrder: 7,
        action: "transferred",
        holderId: LU_QING_ID,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000103",
        narrativeOrder: 11,
        action: "lost",
        holderKind: "location",
        holderId: ARCHIVE_ID,
      }),
    ];

    expect(evaluateItemPossession(events, 1, ITEM_ID)).toBeNull();
    expect(evaluateItemPossession(events, 2, ITEM_ID)?.holderId).toBe(SHEN_YAN_ID);
    expect(evaluateItemPossession(events, 6, ITEM_ID)?.holderId).toBe(SHEN_YAN_ID);
    expect(evaluateItemPossession(events, 7, ITEM_ID)?.holderId).toBe(LU_QING_ID);
    expect(evaluateItemPossession(events, 11, ITEM_ID)).toMatchObject({
      holderKind: "unknown",
      holderId: null,
      isDestroyed: false,
    });
    expect(listPossessionTimeline(events, ITEM_ID).map((event) => event.narrativeOrder)).toEqual([
      2, 7, 11,
    ]);
  });

  it("检测同一叙事位置多个持有者、转移链断裂与销毁后仍持有", () => {
    const sameOrderConflicts = detectPossessionConflicts([
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000201",
        narrativeOrder: 3,
        holderId: SHEN_YAN_ID,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000202",
        narrativeOrder: 3,
        holderId: LU_QING_ID,
      }),
    ]);
    expect(sameOrderConflicts.map((conflict) => conflict.kind)).toEqual([
      "multiple_holders_at_same_order",
    ]);
    expect(describePossessionConflict(sameOrderConflicts[0])).toContain("叙事顺序 3");
    expect(describePossessionConflict(sameOrderConflicts[0])).toContain("人工裁决");

    const brokenChainConflicts = detectPossessionConflicts([
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000204",
        narrativeOrder: 4,
        action: "transferred",
        holderKind: "location",
        holderId: ARCHIVE_ID,
      }),
    ]);
    expect(brokenChainConflicts.map((conflict) => conflict.kind)).toEqual([
      "broken_transfer_chain",
    ]);
    expect(describePossessionConflict(brokenChainConflicts[0])).toContain("转移链断裂");

    const validChain = detectPossessionConflicts([
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000205",
        narrativeOrder: 1,
        holderId: SHEN_YAN_ID,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000206",
        narrativeOrder: 4,
        action: "transferred",
        holderId: LU_QING_ID,
      }),
    ]);
    expect(validChain).toEqual([]);

    const destroyedConflicts = detectPossessionConflicts([
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000207",
        narrativeOrder: 1,
        holderId: SHEN_YAN_ID,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000208",
        narrativeOrder: 5,
        action: "destroyed",
        holderKind: "unknown",
        holderId: null,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000209",
        narrativeOrder: 9,
        action: "acquired",
        holderId: LU_QING_ID,
      }),
    ]);
    expect(destroyedConflicts.map((conflict) => conflict.kind)).toEqual([
      "possession_after_destruction",
    ]);
    expect(describePossessionConflict(destroyedConflicts[0])).toContain("已销毁");
    expect(
      evaluateItemPossession(
        [
          createPossessionEvent({
            eventId: "01900000-0000-7000-8000-000000000210",
            narrativeOrder: 5,
            action: "destroyed",
            holderKind: "unknown",
            holderId: null,
          }),
        ],
        20,
        ITEM_ID,
      )?.isDestroyed,
    ).toBe(true);
  });

  it("角色改名同步持有者 ID 且保持原事件数组不可变", () => {
    const events = [
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000301",
        narrativeOrder: 1,
        holderId: SHEN_YAN_ID,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000302",
        narrativeOrder: 5,
        action: "transferred",
        holderId: SHEN_YAN_ID,
      }),
      createPossessionEvent({
        eventId: "01900000-0000-7000-8000-000000000303",
        narrativeOrder: 9,
        holderId: LU_QING_ID,
      }),
    ];

    const renamedEvents = renameHolderInEvents(events, SHEN_YAN_ID, LU_QING_ID);
    expect(renamedEvents[0]?.holderId).toBe(LU_QING_ID);
    expect(renamedEvents[1]?.holderId).toBe(LU_QING_ID);
    expect(renamedEvents[2]?.holderId).toBe(LU_QING_ID);
    expect(events[0]?.holderId).toBe(SHEN_YAN_ID);
    expect(evaluateItemPossession(renamedEvents, 9, ITEM_ID)?.holderId).toBe(LU_QING_ID);
  });
});
