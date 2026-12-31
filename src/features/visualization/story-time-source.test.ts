import { describe, expect, it } from "vitest";
import type { StateEvent } from "../../core/character/state-event-stream";
import type { SceneCard } from "../../core/outline/scene-card";
import type { StoryTimeKey } from "../../core/storytime/story-time-key";
import type { StructureNode } from "../../core/workspace/project-model";
import {
  buildStoryTimeTimeline,
  collectStoryTimeAnchorTicks,
  resolveStateEventStoryTime,
  resolveStoryTimeReference,
} from "./story-time-source";

const ACT_ID = "01900000-0000-7000-8000-000000000101";
const SEQUENCE_ID = "01900000-0000-7000-8000-000000000102";
const NODE_EARLY = "01900000-0000-7000-8000-000000000201";
const NODE_LATE = "01900000-0000-7000-8000-000000000202";
const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000301";
const RELATIVE_EVENT_ID = "01900000-0000-7000-8000-000000000302";
const CARD_ID = "01900000-0000-7000-8000-000000000401";

function absoluteKey(startTick: number, endTick = startTick): StoryTimeKey {
  return { precision: "day", startTick, endTick, anchor: null, narrativeOrderFallback: null };
}

function createNode(
  nodeId: string,
  narrativeOrder: number,
  parentNodeId: string | null,
  levelKind: StructureNode["levelKind"],
  storyTimeKey: StoryTimeKey | null,
): StructureNode {
  return {
    nodeId,
    parentNodeId,
    levelKind,
    displayTitle: `节点 ${narrativeOrder}`,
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
    targetCharacterId: "01900000-0000-7000-8000-000000000501",
    narrativeOrder,
    storyTimeKey,
    payload: {
      kind: "location",
      locationId: null,
      locationName: "旧码头",
    },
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

describe("story-time-source", () => {
  it("双轴对照故事时间与叙事顺序，并标记倒叙为 orderMismatch", () => {
    const nodes = [
      createNode(NODE_EARLY, 1, SEQUENCE_ID, "scene", absoluteKey(20)),
      createNode(NODE_LATE, 2, SEQUENCE_ID, "scene", absoluteKey(5)),
    ];
    const source = buildStoryTimeTimeline({ structureNodes: nodes });

    expect(source.timelineData.events).toHaveLength(2);
    expect(source.timelineData.events[0].eventId).toBe(NODE_EARLY);
    expect(source.timelineData.events[0].orderMismatch).toBe(true);
    expect(source.timelineData.events[1].eventId).toBe(NODE_LATE);
    expect(source.timelineData.events[1].orderMismatch).toBe(true);
    expect(source.timelineData.orderMismatchCount).toBe(2);
    expect(source.timelineData.events[0].storyTimeRange).toBe("刻度 20");
    expect(source.conflicts).toEqual([]);
  });

  it("场景卡与状态事件流与结构树共用故事时间源，冲突只报告不静默覆盖", () => {
    const structureNodes = [
      createNode(ACT_ID, 1, null, "act", null),
      createNode(SEQUENCE_ID, 1, ACT_ID, "sequence", null),
      createNode(NODE_EARLY, 1, SEQUENCE_ID, "scene", absoluteKey(10)),
    ];
    const sceneCards = [createSceneCard(NODE_EARLY, absoluteKey(12))];
    const stateEvents = [createStateEvent(RELATIVE_EVENT_ID, 1, absoluteKey(15))];
    const source = buildStoryTimeTimeline({ structureNodes, sceneCards, stateEvents });

    expect(source.events).toHaveLength(1);
    expect(source.events[0].storyTimeResolved).toEqual({ startTick: 10, endTick: 10 });
    expect(source.events[0].sourceIds).toEqual([NODE_EARLY, CARD_ID, RELATIVE_EVENT_ID]);
    expect(source.conflicts.map((conflict) => conflict.kind)).toEqual([
      "scene_card_story_time_conflict",
      "state_event_story_time_conflict",
    ]);
    expect(source.paginationEntries[0]).toMatchObject({ actId: ACT_ID, sequenceId: null });
  });

  it("状态事件流的相对锚点经 resolveStoryTimeKey 解析，与结构树共用锚点表", () => {
    const anchorEvent = createStateEvent(ANCHOR_EVENT_ID, 1, absoluteKey(30));
    const relativeEvent = createStateEvent(RELATIVE_EVENT_ID, 2, {
      precision: "day",
      startTick: -4,
      endTick: -2,
      anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -10 },
      narrativeOrderFallback: null,
    });
    const anchorTicksById = collectStoryTimeAnchorTicks([anchorEvent, relativeEvent]);

    expect(anchorTicksById.get(ANCHOR_EVENT_ID)).toEqual({ startTick: 30, endTick: 30 });
    expect(resolveStateEventStoryTime(relativeEvent, anchorTicksById)).toEqual({
      startTick: 20,
      endTick: 20,
    });

    const structureNodes = [
      createNode(ACT_ID, 1, null, "act", null),
      createNode(SEQUENCE_ID, 1, ACT_ID, "sequence", null),
      createNode(NODE_EARLY, 1, SEQUENCE_ID, "scene", null),
      createNode(NODE_LATE, 2, SEQUENCE_ID, "scene", {
        precision: "day",
        startTick: 0,
        endTick: 0,
        anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -10 },
        narrativeOrderFallback: null,
      }),
    ];
    const source = buildStoryTimeTimeline({
      structureNodes,
      stateEvents: [anchorEvent, relativeEvent],
      anchorTicksById,
    });

    const lateScene = source.events.find((event) => event.eventId === NODE_LATE);
    expect(lateScene?.storyTimeResolved).toEqual({ startTick: 20, endTick: 20 });
    expect(lateScene?.sourceIds).toContain(RELATIVE_EVENT_ID);
    expect(source.conflicts).toEqual([]);
  });

  it("故事时间引用缺失时记入 unresolvedReferences 且不伪造故事刻度", () => {
    const missingReferenceId = "01900000-0000-7000-8000-000000000999";
    const structureNodes = [
      createNode(SEQUENCE_ID, 1, null, "sequence", null),
      createNode(NODE_EARLY, 1, SEQUENCE_ID, "scene", missingReferenceId as unknown as StoryTimeKey),
    ];
    const source = buildStoryTimeTimeline({ structureNodes });

    expect(source.unresolvedReferences).toEqual([missingReferenceId]);
    expect(source.events[0].storyTimeResolved).toBeNull();
    expect(source.timelineData.events[0].storyMillis).toBeNull();
    expect(source.timelineData.events[0].orderMismatch).toBe(false);
  });

  it("按卷/幕与章/集/场次分页，并保护时间线事件上限", () => {
    const structureNodes = [
      createNode(ACT_ID, 1, null, "act", null),
      createNode(SEQUENCE_ID, 1, ACT_ID, "sequence", null),
      createNode(NODE_EARLY, 1, SEQUENCE_ID, "scene", absoluteKey(1)),
      createNode(NODE_LATE, 2, SEQUENCE_ID, "scene", absoluteKey(2)),
    ];
    const firstSequence = buildStoryTimeTimeline(
      { structureNodes },
      { actId: ACT_ID, sequenceId: SEQUENCE_ID, maxEvents: 1 },
    );
    expect(firstSequence.timelineData.events).toHaveLength(1);
    expect(firstSequence.timelineData.truncatedEvents).toBeGreaterThan(0);

    const actPage = buildStoryTimeTimeline({ structureNodes }, { actId: ACT_ID });
    expect(actPage.timelineData.events.length).toBeGreaterThanOrEqual(2);
    expect(actPage.timelineData.page.actId).toBe(ACT_ID);
  });

  it("resolveStoryTimeReference 对 inline 时间键与引用 ID 采用同一解析规则", () => {
    const anchorTicksById = new Map([[ANCHOR_EVENT_ID, { startTick: 40, endTick: 42 }]]);
    const storyTimeKeysById = new Map([
      [RELATIVE_EVENT_ID, {
        precision: "day" as const,
        startTick: 5,
        endTick: 7,
        anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -2 },
        narrativeOrderFallback: null,
      }],
    ]);

    expect(resolveStoryTimeReference(RELATIVE_EVENT_ID, storyTimeKeysById, anchorTicksById).resolved).toEqual({
      startTick: 38,
      endTick: 40,
    });
    expect(resolveStoryTimeReference(null, storyTimeKeysById, anchorTicksById).resolved).toBeNull();
  });
});
