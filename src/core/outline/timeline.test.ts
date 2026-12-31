import { describe, expect, it } from "vitest";
import { StoryTimeKeySchema } from "../storytime/story-time-key";
import type { ResolvedTick } from "../storytime/story-time-key";
import { compareTimelineAxes, TimelineEventSchema } from "./timeline";
import type { TimelineAxisContext } from "./timeline";

const EVENT_ONE = "01900000-0000-7000-8000-000000000061";
const EVENT_TWO = "01900000-0000-7000-8000-000000000062";
const EVENT_THREE = "01900000-0000-7000-8000-000000000063";
const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000064";
const VIEWPOINT_SHEN = "01900000-0000-7000-8000-000000000065";

const CONTEXT: TimelineAxisContext = {
  anchorTicksById: new Map<string, ResolvedTick>([
    [ANCHOR_EVENT_ID, { startTick: 30, endTick: 32 }],
  ]),
};

const EVENTS = [
  TimelineEventSchema.parse({
    eventId: EVENT_ONE,
    title: "沈砚在长安西市拿到卷宗",
    kind: "scene",
    narrativeOrder: 1,
    storyTimeKey: StoryTimeKeySchema.parse({ precision: "day", startTick: 10, endTick: 10 }),
    characterId: VIEWPOINT_SHEN,
    summary: "视点人物：沈砚",
  }),
  TimelineEventSchema.parse({
    eventId: EVENT_TWO,
    title: "回忆·三年前雨夜",
    kind: "scene",
    narrativeOrder: 2,
    storyTimeKey: StoryTimeKeySchema.parse({ precision: "day", startTick: 2, endTick: 3 }),
    characterId: VIEWPOINT_SHEN,
  }),
  TimelineEventSchema.parse({
    eventId: EVENT_THREE,
    title: "案发后第三日对质",
    kind: "state_change",
    narrativeOrder: 3,
    storyTimeKey: StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: 3 },
    }),
    characterId: VIEWPOINT_SHEN,
  }),
];

describe("TimelineEventSchema", () => {
  it("接受与状态事件流共用的故事时间键及中文事件标题", () => {
    expect(EVENTS[0].title).toBe("沈砚在长安西市拿到卷宗");
    expect(EVENTS[2].storyTimeKey?.anchor?.anchorEventId).toBe(ANCHOR_EVENT_ID);
    expect(
      TimelineEventSchema.safeParse({
        ...EVENTS[0],
        storyTimeKey: {
          precision: "day",
          startTick: 20,
          endTick: 10,
        },
      }).success,
    ).toBe(false);
  });
});

describe("compareTimelineAxes", () => {
  it("给出叙事轴、故事时间轴与倒叙标记", () => {
    const comparison = compareTimelineAxes(EVENTS, CONTEXT);
    expect(comparison.narrativeOrderIds).toEqual([EVENT_ONE, EVENT_TWO, EVENT_THREE]);
    expect(comparison.storyTimeOrderIds).toEqual([EVENT_TWO, EVENT_ONE, EVENT_THREE]);
    expect(comparison.flashbackEventIds).toEqual([EVENT_TWO]);
    expect(comparison.entries[1].isFlashback).toBe(true);
    expect(comparison.entries[2].storyTimeRank).toBe(3);
  });

  it("模糊区间相交时不伪造倒叙，无故事时间的事件只留在叙事轴", () => {
    const undated = TimelineEventSchema.parse({
      eventId: "01900000-0000-7000-8000-000000000066",
      title: "未定时的插叙",
      kind: "foreshadow_plant",
      narrativeOrder: 4,
    });
    const comparison = compareTimelineAxes([...EVENTS, undated], CONTEXT);
    expect(comparison.storyTimeOrderIds).not.toContain(undated.eventId);
    expect(comparison.entries[3].storyTimeRank).toBeNull();
    expect(comparison.entries[3].isFlashback).toBeNull();
  });
});
