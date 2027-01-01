import { describe, expect, it } from "vitest";
import type { StoryTimeKey } from "../../core/storytime/story-time-key";
import { adaptDualAxisTimeline, type TimelineEventInput } from "./graph-data-adapter";
import {
  detectStoryTimeAnchorCycles,
  evaluateStoryTimeKey,
} from "./story-time-evaluation";

const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000911";
const RELATIVE_EVENT_ID = "01900000-0000-7000-8000-000000000912";

function absoluteKey(startTick: number): StoryTimeKey {
  return { precision: "day", startTick, endTick: startTick, anchor: null, narrativeOrderFallback: null };
}

describe("DualAxisTimeline 故事时间求值入口", () => {
  it("直接传入相对锚点事件时由同一求值入口解析故事时间刻度", () => {
    const keyById = new Map([
      [ANCHOR_EVENT_ID, absoluteKey(30)],
      [RELATIVE_EVENT_ID, {
        precision: "day" as const,
        startTick: 0,
        endTick: 0,
        anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -10 },
        narrativeOrderFallback: null,
      }],
    ]);
    const anchorTicksById = new Map([
      [ANCHOR_EVENT_ID, { startTick: 30, endTick: 30 }],
    ]);
    const evaluation = evaluateStoryTimeKey(keyById.get(RELATIVE_EVENT_ID), {
      storyTimeKeysById: keyById,
      anchorTicksById,
    });
    expect(evaluation.resolved).toEqual({ startTick: 20, endTick: 20 });

    const events: TimelineEventInput[] = [
      {
        eventId: "scene-1",
        title: "沈砚夜谈",
        narrativeOrder: 1,
        storyTimeKey: absoluteKey(5),
      },
      {
        eventId: "scene-2",
        title: "林舟独白",
        narrativeOrder: 2,
        storyTimeKey: {
          precision: "day",
          startTick: 20,
          endTick: 20,
          anchor: null,
          narrativeOrderFallback: null,
        },
      },
    ];
    const adapted = adaptDualAxisTimeline(events);
    expect(adapted.events[0].storyMillis).toBeLessThan(adapted.events[1].storyMillis!);
    expect(adapted.events[0].narrativeMillis).toBeLessThan(adapted.events[1].narrativeMillis);
  });

  it("锚点环不产生故事轴坐标", () => {
    const firstKey: StoryTimeKey = {
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: RELATIVE_EVENT_ID, signedOffset: 1 },
      narrativeOrderFallback: null,
    };
    const secondKey: StoryTimeKey = {
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -1 },
      narrativeOrderFallback: null,
    };
    const cycleReport = detectStoryTimeAnchorCycles({
      storyTimeKeysById: new Map([
        [ANCHOR_EVENT_ID, firstKey],
        [RELATIVE_EVENT_ID, secondKey],
      ]),
    });
    expect(cycleReport.cyclicEventIds.has(ANCHOR_EVENT_ID)).toBe(true);
    expect(evaluateStoryTimeKey(firstKey, { storyTimeKeysById: cycleReport.cycles[0] ? new Map([
      [ANCHOR_EVENT_ID, firstKey],
      [RELATIVE_EVENT_ID, secondKey],
    ]) : new Map() }).resolved).toBeNull();
  });
});
