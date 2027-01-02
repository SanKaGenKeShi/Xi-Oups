import { describe, expect, it } from "vitest";
import { StoryTimeKeySchema, type ResolvedTick, type StoryTimeKey } from "./story-time-key";
import { compareDualAxisEvents, evaluateDualAxisTimeline } from "./dual-axis-timeline";

const ANCHOR_ID = "01900000-0000-7000-8000-000000000901";
const RELATIVE_ID = "01900000-0000-7000-8000-000000000902";
const CYCLE_A_ID = "01900000-0000-7000-8000-000000000903";
const CYCLE_B_ID = "01900000-0000-7000-8000-000000000904";

function absoluteKey(startTick: number, endTick = startTick): StoryTimeKey {
  return StoryTimeKeySchema.parse({ precision: "day", startTick, endTick });
}

describe("双轴时间线共用故事时间源", () => {
  it("相对锚点、绝对刻度与叙事顺序双轴共用同一锚点表，倒叙标 orderMismatch", () => {
    const anchorTicksById = new Map<string, ResolvedTick>([[ANCHOR_ID, { startTick: 30, endTick: 30 }]]);
    const evaluation = evaluateDualAxisTimeline({
      events: [
        { eventId: "scene-1", title: "沈砚抵达", narrativeOrder: 1, storyTimeKey: absoluteKey(25) },
        {
          eventId: "scene-2",
          title: "林清回望",
          narrativeOrder: 2,
          storyTimeKey: StoryTimeKeySchema.parse({
            precision: "day",
            startTick: 0,
            endTick: 0,
            anchor: { anchorEventId: ANCHOR_ID, signedOffset: -10 },
          }),
        },
      ],
      anchorTicksById,
      storyTimeKeysById: new Map([[ANCHOR_ID, absoluteKey(30)]]),
    });

    expect(evaluation.events.map((event) => event.storyTick)).toEqual([25, 20]);
    expect(evaluation.events.map((event) => event.narrativeRank)).toEqual([0, 1]);
    expect(evaluation.events.map((event) => event.storyRank)).toEqual([1, 0]);
    expect(evaluation.orderMismatchCount).toBe(2);
    expect(evaluation.comparableCount).toBe(2);
    expect(evaluation.cyclicEventIds).toEqual([]);
    expect(compareDualAxisEvents(
      { eventId: "scene-1", title: "", narrativeOrder: 1, storyTimeKey: absoluteKey(20) },
      { eventId: "scene-2", title: "", narrativeOrder: 2, storyTimeKey: absoluteKey(5) },
    )).toBe("after");
  });

  it("锚点成环与缺失锚点不伪造绝对刻度，仅输出待确认问题字段", () => {
    const cycleKeyA = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: CYCLE_B_ID, signedOffset: 1 },
    });
    const cycleKeyB = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: CYCLE_A_ID, signedOffset: -1 },
    });
    const evaluation = evaluateDualAxisTimeline({
      events: [
        { eventId: CYCLE_A_ID, title: "沈砚", narrativeOrder: 1, storyTimeKey: cycleKeyA },
        { eventId: CYCLE_B_ID, title: "林清", narrativeOrder: 2, storyTimeKey: cycleKeyB },
        {
          eventId: RELATIVE_ID,
          title: "旧码头",
          narrativeOrder: 3,
          storyTimeKey: StoryTimeKeySchema.parse({
            precision: "day",
            startTick: 0,
            endTick: 0,
            anchor: { anchorEventId: ANCHOR_ID, signedOffset: 2 },
          }),
        },
      ],
    });

    expect(new Set(evaluation.cyclicEventIds)).toEqual(new Set([CYCLE_A_ID, CYCLE_B_ID]));
    expect(evaluation.events[0].storyTick).toBeNull();
    expect(evaluation.events[0].anchorCycleEventIds).toEqual([CYCLE_A_ID, CYCLE_B_ID]);
    expect(evaluation.events[2].unresolvedAnchorId).toBe(ANCHOR_ID);
    expect(evaluation.comparableCount).toBe(0);
  });

  it("叙事顺序回退保留在排序中，不换算为故事刻度", () => {
    const evaluation = evaluateDualAxisTimeline({
      events: [{
        eventId: "fallback",
        title: "模糊时间",
        narrativeOrder: 4,
        storyTimeKey: StoryTimeKeySchema.parse({
          precision: "month",
          startTick: 0,
          endTick: 0,
          narrativeOrderFallback: 3,
        }),
      }],
    });

    expect(evaluation.events[0].storyTick).toBeNull();
    expect(evaluation.events[0].narrativeRank).toBe(0);
    expect(evaluation.orderMismatchCount).toBe(0);
  });
});
