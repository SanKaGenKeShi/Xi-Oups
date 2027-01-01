import { describe, expect, it } from "vitest";
import type { StateEvent } from "../../core/character/state-event-stream";
import type { SceneCard } from "../../core/outline/scene-card";
import type { StoryTimeKey } from "../../core/storytime/story-time-key";
import type { StructureNode } from "../../core/workspace/project-model";
import {
  buildDualAxisTimelineProps,
  toDualAxisTimelineProps,
} from "./story-time-adapter";
import {
  detectStoryTimeAnchorCycles,
  evaluateStoryTimeKey,
  evaluateStoryTimeReference,
} from "./story-time-evaluation";
import { buildStoryTimeTimeline } from "./story-time-source";

const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000811";
const RELATIVE_EVENT_ID = "01900000-0000-7000-8000-000000000812";
const CYCLE_NODE_ID = "01900000-0000-7000-8000-000000000821";
const FLASHBACK_NODE_ID = "01900000-0000-7000-8000-000000000822";
const CARD_ID = "01900000-0000-7000-8000-000000000831";

function absoluteKey(startTick: number, endTick = startTick): StoryTimeKey {
  return { precision: "day", startTick, endTick, anchor: null, narrativeOrderFallback: null };
}

function createNode(
  nodeId: string,
  narrativeOrder: number,
  displayTitle: string,
  storyTimeKey: StoryTimeKey,
): StructureNode {
  return {
    nodeId,
    parentNodeId: null,
    levelKind: "scene",
    displayTitle,
    summary: "",
    status: "draft",
    narrativeOrder,
    storyTimeKey,
    tags: [],
    sceneFileRelativePath: null,
    wordCount: 0,
  };
}

function createStateEvent(
  eventId: string,
  narrativeOrder: number,
  storyTimeKey: StoryTimeKey,
): StateEvent {
  return {
    id: eventId,
    type: "location",
    targetCharacterId: "01900000-0000-7000-8000-000000000841",
    narrativeOrder,
    storyTimeKey,
    payload: { kind: "location", locationId: null, locationName: "旧码头" },
  };
}

function createSceneCard(nodeId: string, storyTime: StoryTimeKey): SceneCard {
  return {
    cardId: CARD_ID,
    nodeId,
    viewpointCharacterId: null,
    storyTime,
    location: "",
    presentCharacterIds: [],
    goal: "",
    conflict: "",
    turningPoint: "",
    summary: "",
    tension: 3,
    emotionalTone: "",
    transition: "",
    hook: "",
    status: "draft",
  };
}

describe("story-time-evaluation 共用故事时间源", () => {
  it("状态事件流相对锚点、场景卡叙事顺序回退与双轴时间线共用 StoryTimeKey 求值", () => {
    const anchorEvent = createStateEvent(ANCHOR_EVENT_ID, 1, absoluteKey(30));
    const relativeEvent = createStateEvent(RELATIVE_EVENT_ID, 1, {
      precision: "day",
      startTick: -10,
      endTick: -10,
      anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -10 },
      narrativeOrderFallback: null,
    });
    const fallbackKey: StoryTimeKey = {
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: null,
      narrativeOrderFallback: 7,
    };
    const structureNodes = [
      createNode(CYCLE_NODE_ID, 1, "沈砚抵达旧码头", relativeEvent.storyTimeKey!),
      createNode(FLASHBACK_NODE_ID, 2, "林舟回忆十年前", absoluteKey(5)),
    ];
    const sceneCards = [createSceneCard(FLASHBACK_NODE_ID, fallbackKey)];

    const prepared = buildDualAxisTimelineProps({
      structureNodes,
      sceneCards,
      stateEvents: [anchorEvent, relativeEvent],
    });

    expect(prepared.source.events[0].storyTimeResolved).toEqual({ startTick: 20, endTick: 20 });
    expect(prepared.timelineData.events[0].storyTimeRange).toBe("刻度 20");
    expect(prepared.timelineData.events[1].orderMismatch).toBe(true);
    expect(prepared.conflictEvents.map((conflict) => conflict.kind)).toContain(
      "scene_card_story_time_conflict",
    );
    expect(prepared.storyTimeKeysById?.size ?? 0).toBe(0);
  });

  it("锚点环经 detectAnchorCycles 检出，成环的故事时间不伪造绝对刻度", () => {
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
    const keysById = new Map([
      [ANCHOR_EVENT_ID, firstKey],
      [RELATIVE_EVENT_ID, secondKey],
    ]);
    const cycleReport = detectStoryTimeAnchorCycles({ storyTimeKeysById: keysById });
    expect(cycleReport.cyclicEventIds).toEqual(new Set([ANCHOR_EVENT_ID, RELATIVE_EVENT_ID]));

    const evaluation = evaluateStoryTimeKey(firstKey, { storyTimeKeysById: keysById });
    expect(evaluation.resolved).toBeNull();
    expect(evaluation.anchorCycleEventIds).toEqual([ANCHOR_EVENT_ID, RELATIVE_EVENT_ID]);
    expect(evaluation.narrativeOrderFallback).toBeNull();

    const stateEvent = createStateEvent(RELATIVE_EVENT_ID, 2, secondKey);
    const source = buildStoryTimeTimeline({
      structureNodes: [createNode(CYCLE_NODE_ID, 1, "章节锚点环", firstKey)],
      stateEvents: [stateEvent],
      storyTimeKeysById: keysById,
    });
    const prepared = toDualAxisTimelineProps(source);

    expect(source.anchorCycles.length).toBeGreaterThan(0);
    expect(prepared.events.every((event) => event.storyTimeKey === null)).toBe(true);
    expect(prepared.timelineData.events.every((event) => event.storyMillis === null)).toBe(true);
  });

  it("叙事顺序回退保留在求值结果中而不换算为故事时间刻度", () => {
    const fallbackKey: StoryTimeKey = {
      precision: "month",
      startTick: 0,
      endTick: 0,
      anchor: null,
      narrativeOrderFallback: 3,
    };
    const keysById = new Map([[ANCHOR_EVENT_ID, fallbackKey]]);
    const evaluation = evaluateStoryTimeReference(ANCHOR_EVENT_ID, {
      storyTimeKeysById: keysById,
    });
    expect(evaluation.resolved).toBeNull();
    expect(evaluation.narrativeOrderFallback).toBe(3);
    expect(evaluation.precision).toBe("month");

    const source = buildStoryTimeTimeline({
      structureNodes: [createNode(CYCLE_NODE_ID, 1, "模糊时间", fallbackKey)],
      storyTimeKeysById: keysById,
    });
    expect(source.events[0].storyTimeResolved).toBeNull();
    expect(source.timelineData.events[0].storyMillis).toBeNull();
    expect(source.timelineData.events[0].orderMismatch).toBe(false);
  });
});
