import { describe, expect, it } from "vitest";
import type { StateEvent } from "../../core/character/state-event-stream";
import type { SceneCard } from "../../core/outline/scene-card";
import type { StoryTimeKey } from "../../core/storytime/story-time-key";
import type { StructureNode } from "../../core/workspace/project-model";
import { buildStoryTimeTimeline } from "./story-time-source";
import {
  buildDualAxisTimelineProps,
  createStoryTimeSourceInput,
  toDualAxisTimelineProps,
} from "./story-time-adapter";

const ACT_ID = "01900000-0000-7000-8000-000000000701";
const SEQUENCE_ID = "01900000-0000-7000-8000-000000000702";
const SHEN_YAN_ID = "01900000-0000-7000-8000-000000000711";
const LIN_ZHOU_ID = "01900000-0000-7000-8000-000000000712";
const SCENE_ONE_ID = "01900000-0000-7000-8000-000000000721";
const SCENE_TWO_ID = "01900000-0000-7000-8000-000000000722";
const CARD_ONE_ID = "01900000-0000-7000-8000-000000000731";
const STATE_EVENT_ID = "01900000-0000-7000-8000-000000000741";

function absoluteKey(startTick: number, endTick = startTick): StoryTimeKey {
  return { precision: "day", startTick, endTick, anchor: null, narrativeOrderFallback: null };
}

function createStructureNode(
  nodeId: string,
  narrativeOrder: number,
  parentNodeId: string | null,
  levelKind: StructureNode["levelKind"],
  displayTitle: string,
  storyTimeKey: StoryTimeKey | null,
): StructureNode {
  return {
    nodeId,
    parentNodeId,
    levelKind,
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

function createSceneCard(
  cardId: string,
  nodeId: string,
  storyTime: StoryTimeKey,
  viewpointCharacterId: string,
): SceneCard {
  return {
    cardId,
    nodeId,
    viewpointCharacterId,
    storyTime,
    location: "",
    presentCharacterIds: [viewpointCharacterId],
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

function createRelationStateEvent(
  eventId: string,
  narrativeOrder: number,
  storyTimeKey: StoryTimeKey,
): StateEvent {
  return {
    id: eventId,
    type: "relation",
    targetCharacterId: SHEN_YAN_ID,
    narrativeOrder,
    storyTimeKey,
    payload: {
      kind: "relation",
      state: {
        targetCharacterId: LIN_ZHOU_ID,
        publicAttitude: "客套",
        trueAttitude: "戒备",
        trustLevel: -2,
        powerDifference: 0,
        stance: "wary",
      },
    },
  };
}

describe("story-time-adapter", () => {
  it("把 2 字中文人名场景与关系状态事件一键映射为 DualAxisTimeline props", () => {
    const structureNodes = [
      createStructureNode(ACT_ID, 1, null, "act", "第一幕", null),
      createStructureNode(SEQUENCE_ID, 1, ACT_ID, "sequence", "第一场", null),
      createStructureNode(SCENE_ONE_ID, 1, SEQUENCE_ID, "scene", "沈砚见林舟", absoluteKey(12)),
      createStructureNode(SCENE_TWO_ID, 2, SEQUENCE_ID, "scene", "林舟回望", absoluteKey(4)),
    ];
    const sceneCards = [
      createSceneCard(CARD_ONE_ID, SCENE_ONE_ID, absoluteKey(12), SHEN_YAN_ID),
    ];
    const stateEvents = [createRelationStateEvent(STATE_EVENT_ID, 1, absoluteKey(12))];

    const prepared = buildDualAxisTimelineProps({
      structureNodes,
      sceneCards,
      stateEvents,
    });

    expect(prepared.events).toHaveLength(2);
    expect(prepared.events.map((event) => event.title)).toEqual(["沈砚见林舟", "林舟回望"]);
    expect(prepared.events[0].storyTimeKey).toMatchObject({ startTick: 12, endTick: 12 });
    expect(prepared.timelineData.events[0].storyTimeRange).toBe("刻度 12");
    expect(prepared.events[0].viewpointCharacterId).toBe(SHEN_YAN_ID);
    expect(prepared.source.events[0].sourceIds).toEqual([SCENE_ONE_ID, CARD_ONE_ID, STATE_EVENT_ID]);
    expect(prepared.timelineData.orderMismatchCount).toBe(2);
    expect(prepared.conflictEvents).toEqual([]);
    expect(prepared.paginationEntries?.[0]).toMatchObject({ actId: ACT_ID, sequenceId: null });
  });

  it("冲突事件在 props 中随 source 透传，供调用方裁决", () => {
    const structureNodes = [
      createStructureNode(SCENE_ONE_ID, 1, null, "scene", "沈砚叩门", absoluteKey(10)),
    ];
    const sceneCards = [createSceneCard(CARD_ONE_ID, SCENE_ONE_ID, absoluteKey(14), SHEN_YAN_ID)];
    const stateEvents = [createRelationStateEvent(STATE_EVENT_ID, 1, absoluteKey(18))];

    const sourceInput = createStoryTimeSourceInput({ structureNodes, sceneCards, stateEvents });
    const source = buildStoryTimeTimeline(sourceInput);
    const prepared = toDualAxisTimelineProps(source, { actId: null, sidebarWidth: 140 });

    expect(prepared.conflictEvents.map((conflict) => conflict.kind)).toEqual([
      "scene_card_story_time_conflict",
      "state_event_story_time_conflict",
    ]);
    expect(prepared.events[0].storyTimeKey).toMatchObject({ startTick: 10, endTick: 10 });
    expect(prepared.sidebarWidth).toBe(140);
    expect(prepared.actId).toBeNull();
  });

  it("分页筛选与标题映射通过 props 直达 DualAxisTimeline", () => {
    const structureNodes = [
      createStructureNode(ACT_ID, 1, null, "act", "第一幕", null),
      createStructureNode(SEQUENCE_ID, 1, ACT_ID, "sequence", "第一场", null),
      createStructureNode(SCENE_ONE_ID, 1, SEQUENCE_ID, "scene", "沈砚独白", absoluteKey(3)),
    ];
    const prepared = buildDualAxisTimelineProps(
      { structureNodes, actLabels: new Map([[ACT_ID, "序幕"]]) },
      { actId: ACT_ID, maxEvents: 1 },
    );

    expect(prepared.actId).toBe(ACT_ID);
    expect(prepared.paginationEntries?.some((entry) => entry.actLabel === "序幕")).toBe(true);
    expect(prepared.events).toHaveLength(1);
  });
});
