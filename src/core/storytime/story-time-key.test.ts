import { describe, expect, it } from "vitest";
import {
  compareStoryTimeKeys,
  detectAnchorCycles,
  StoryTimeKeySchema,
} from "./story-time-key";
import type { ResolvedTick, StoryTimeAnchorNode, StoryTimeKey } from "./story-time-key";

const EVENT_ALPHA = "01900000-0000-7000-8000-000000000001";
const EVENT_BETA = "01900000-0000-7000-8000-000000000002";
const EVENT_GAMMA = "01900000-0000-7000-8000-000000000003";
const EVENT_DELTA = "01900000-0000-7000-8000-000000000004";

function createAbsoluteKey(startTick: number, endTick: number): StoryTimeKey {
  return StoryTimeKeySchema.parse({
    precision: "day",
    startTick,
    endTick,
  });
}

describe("compareStoryTimeKeys", () => {
  it("区间分离时给出 before / after，区间相交时标 overlap 而非伪造全序", () => {
    const early = createAbsoluteKey(10, 20);
    const overlapping = createAbsoluteKey(18, 30);
    const late = createAbsoluteKey(31, 40);

    expect(compareStoryTimeKeys(early, overlapping)).toBe("overlap");
    expect(compareStoryTimeKeys(early, late)).toBe("before");
    expect(compareStoryTimeKeys(late, early)).toBe("after");
  });

  it("相对锚点按目标区间与有符号偏移解析，缺失锚点时退回叙事顺序", () => {
    const anchoredKey = StoryTimeKeySchema.parse({
      precision: "month",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: EVENT_ALPHA, signedOffset: 5 },
    });
    const laterKey = createAbsoluteKey(25, 26);
    const anchorTicks = new Map<string, ResolvedTick>([
      [EVENT_ALPHA, { startTick: 10, endTick: 12 }],
    ]);

    expect(compareStoryTimeKeys(anchoredKey, laterKey, anchorTicks)).toBe("before");
    expect(compareStoryTimeKeys(anchoredKey, laterKey)).toBe("unknown");

    const fallbackLeft = StoryTimeKeySchema.parse({
      precision: "season",
      startTick: 0,
      endTick: 0,
      narrativeOrderFallback: 3,
    });
    const fallbackRight = StoryTimeKeySchema.parse({
      precision: "season",
      startTick: 0,
      endTick: 0,
      narrativeOrderFallback: 7,
    });
    expect(compareStoryTimeKeys(fallbackLeft, fallbackRight)).toBe("before");
    expect(compareStoryTimeKeys(fallbackRight, fallbackLeft)).toBe("after");
  });

  it("按精度表示模糊区间，年精度覆盖整年仍正确判为 overlap", () => {
    const wholeYear = StoryTimeKeySchema.parse({
      precision: "year",
      startTick: 0,
      endTick: 365,
    });
    const oneDay = createAbsoluteKey(120, 120);
    expect(compareStoryTimeKeys(wholeYear, oneDay)).toBe("overlap");
  });
});

describe("detectAnchorCycles", () => {
  it("检测锚点成环并给出环上事件 ID", () => {
    const nodes: StoryTimeAnchorNode[] = [
      {
        eventId: EVENT_ALPHA,
        anchor: { anchorEventId: EVENT_BETA, signedOffset: 1 },
      },
      {
        eventId: EVENT_BETA,
        anchor: { anchorEventId: EVENT_GAMMA, signedOffset: -2 },
      },
      {
        eventId: EVENT_GAMMA,
        anchor: { anchorEventId: EVENT_ALPHA, signedOffset: 3 },
      },
    ];

    const cycles = detectAnchorCycles(nodes);
    expect(cycles).toHaveLength(1);
    expect(new Set(cycles[0].eventIds)).toEqual(
      new Set([EVENT_ALPHA, EVENT_BETA, EVENT_GAMMA]),
    );
  });

  it("无环锚点链与共享锚点不误报", () => {
    const nodes: StoryTimeAnchorNode[] = [
      { eventId: EVENT_DELTA, anchor: null },
      {
        eventId: EVENT_ALPHA,
        anchor: { anchorEventId: EVENT_DELTA, signedOffset: 2 },
      },
      {
        eventId: EVENT_BETA,
        anchor: { anchorEventId: EVENT_DELTA, signedOffset: -1 },
      },
    ];

    expect(detectAnchorCycles(nodes)).toEqual([]);
  });

  it("拒绝起止刻度倒置与锚点和叙事顺序回退并存", () => {
    expect(
      StoryTimeKeySchema.safeParse({ precision: "day", startTick: 10, endTick: 5 }).success,
    ).toBe(false);
    expect(
      StoryTimeKeySchema.safeParse({
        precision: "day",
        startTick: 0,
        endTick: 0,
        anchor: { anchorEventId: EVENT_ALPHA, signedOffset: 1 },
        narrativeOrderFallback: 2,
      }).success,
    ).toBe(false);
  });
});
