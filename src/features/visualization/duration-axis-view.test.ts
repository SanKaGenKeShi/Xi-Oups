import { describe, expect, it } from "vitest";
import { assertValidFormatPreset, type FormatPreset } from "../../core/manuscript/format-preset";
import {
  calculateEpisodeDuration,
  calculateFullScriptDuration,
  calculateScriptDuration,
} from "../../core/manuscript/screenplay-duration";
import { StoryTimeKeySchema, type ResolvedTick } from "../../core/storytime/story-time-key";
import { TimelineEventSchema, type TimelineAxisContext, type TimelineEvent } from "../../core/outline/timeline";
import { buildDurationAxisView } from "./duration-axis-view";

const filmPreset = assertValidFormatPreset(
  await import("../../../presets/formats/film-screenplay.json"),
) as FormatPreset;

const SCENE_ONE = "01900000-0000-7000-8000-000000000a01";
const SCENE_TWO = "01900000-0000-7000-8000-000000000a02";
const SCENE_THREE = "01900000-0000-7000-8000-000000000a03";
const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000a04";

function lineClassifier(line: string): string {
  if (line.startsWith("内景") || line.startsWith("外景")) {
    return "sceneHeading";
  }
  return "dialogue";
}

function createTimelineEvent(
  eventId: string,
  nodeId: string,
  narrativeOrder: number,
  startTick: number,
  endTick = startTick,
): TimelineEvent {
  return TimelineEventSchema.parse({
    eventId,
    title: `叙事序 ${narrativeOrder}`,
    kind: "scene",
    narrativeOrder,
    nodeId,
    storyTimeKey: StoryTimeKeySchema.parse({ precision: "day", startTick, endTick }),
  });
}

describe("buildDurationAxisView", () => {
  it("汇总全片时长并与叙事/故事时间双轴对照，标出倒叙场次", () => {
    const duration = calculateScriptDuration(
      [
        { sceneId: SCENE_ONE, text: "内景 · 茶馆 · 夜\n沈砚放下茶杯。" },
        { sceneId: SCENE_TWO, text: "内景 · 旧码头 · 晨\n林舟站在雨里。" },
        { sceneId: SCENE_THREE, text: "" },
      ],
      filmPreset,
      { classifyLine: lineClassifier },
    );
    const context: TimelineAxisContext = {
      anchorTicksById: new Map<string, ResolvedTick>(),
    };
    const view = buildDurationAxisView({
      duration,
      timelineEvents: [
        createTimelineEvent(SCENE_ONE, SCENE_ONE, 1, 10),
        createTimelineEvent(SCENE_TWO, SCENE_TWO, 2, 2),
      ],
      axisContext: context,
    });

    expect(view.totalSeconds).toBe(duration.seconds);
    expect(view.totalMinutes).toBeCloseTo(duration.seconds / 60, 6);
    expect(view.rows).toHaveLength(3);
    expect(view.rows[0].narrativeRank).toBe(1);
    expect(view.rows[1].isFlashback).toBe(true);
    expect(view.flashbackSeconds).toBe(duration.sceneResults[1].seconds);
    expect(view.undatedSceneIds).toEqual([SCENE_THREE]);
    expect(view.unmatchedSceneIds).toEqual([SCENE_THREE]);
    expect(view.comparison.flashbackEventIds).toContain(SCENE_TWO);
  });

  it("汇总单集与全片时长，按集顺序排列场次并保留叙事/故事时间排名", () => {
    const episodes = [
      {
        episodeId: "01900000-0000-7000-8000-000000000b01",
        scenes: [{ sceneId: SCENE_ONE, lines: ["沈砚放下茶杯。", "沈砚抬头。"] }],
      },
      {
        episodeId: "01900000-0000-7000-8000-000000000b02",
        scenes: [{ sceneId: SCENE_TWO, lines: ["林清推门进来。"] }],
      },
    ];
    const fullDuration = calculateFullScriptDuration(episodes, filmPreset, {
      classifyLine: lineClassifier,
    });
    const episodeDuration = calculateEpisodeDuration(episodes[0], filmPreset, {
      classifyLine: lineClassifier,
    });
    expect(episodeDuration.seconds).toBeGreaterThan(0);

    const context: TimelineAxisContext = {
      anchorTicksById: new Map([[ANCHOR_EVENT_ID, { startTick: 30, endTick: 32 }]]),
    };
    const relativeEvent = TimelineEventSchema.parse({
      eventId: SCENE_TWO,
      title: "案发后第三日对质",
      kind: "scene",
      narrativeOrder: 2,
      nodeId: SCENE_TWO,
      storyTimeKey: StoryTimeKeySchema.parse({
        precision: "day",
        startTick: 0,
        endTick: 0,
        anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: 3 },
      }),
    });
    const view = buildDurationAxisView({
      duration: fullDuration,
      timelineEvents: [createTimelineEvent(SCENE_ONE, SCENE_ONE, 1, 10), relativeEvent],
      axisContext: context,
      episodeOrderById: new Map([
        [episodes[0].episodeId, 1],
        [episodes[1].episodeId, 2],
      ]),
    });

    expect(view.rows.map((row) => row.episodeId)).toEqual([
      episodes[0].episodeId,
      episodes[1].episodeId,
    ]);
    expect(view.rows[1].storyTimeRank).toBe(2);
    expect(view.totalPages).toBeCloseTo(fullDuration.seconds / 60, 6);
    expect(view.matchedSceneIds).toEqual([SCENE_ONE, SCENE_TWO]);
    expect(view.anchorCycles).toEqual([]);
  });
});
