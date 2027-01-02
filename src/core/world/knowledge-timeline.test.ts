import { describe, expect, it } from "vitest";
import { StoryTimeKeySchema, type ResolvedTick, type StoryTimeKey } from "../storytime";
import {
  evaluateKnowledgeTimeline,
  type KnowledgeAcquisitionEvent,
  type KnowledgeMentionEvent,
} from "./knowledge-timeline";

const SHEN_YAN_ID = "01900000-0000-7000-8000-000000000001";
const LIN_QING_ID = "01900000-0000-7000-8000-000000000002";
const TEA_HOUSE_ID = "01900000-0000-7000-8000-000000000003";
const ANCHOR_EVENT_ID = "01900000-0000-7000-8000-000000000004";
const CYCLE_A_ID = "01900000-0000-7000-8000-000000000005";
const CYCLE_B_ID = "01900000-0000-7000-8000-000000000006";

function absoluteKey(startTick: number, endTick = startTick): StoryTimeKey {
  return StoryTimeKeySchema.parse({ precision: "day", startTick, endTick });
}

function acquisition(overrides: Partial<KnowledgeAcquisitionEvent> & Pick<KnowledgeAcquisitionEvent, "eventId" | "narrativeOrder">): KnowledgeAcquisitionEvent {
  return {
    characterId: SHEN_YAN_ID,
    storyTimeKey: null,
    subjectKind: "location",
    subjectId: TEA_HOUSE_ID,
    stance: "learned",
    ...overrides,
  };
}

function mention(overrides: Partial<KnowledgeMentionEvent> & Pick<KnowledgeMentionEvent, "mentionId" | "sceneId" | "narrativeOrder">): KnowledgeMentionEvent {
  return {
    characterId: SHEN_YAN_ID,
    storyTimeKey: null,
    subjectKind: "location",
    subjectId: TEA_HOUSE_ID,
    surfaceForm: "茶寮",
    ...overrides,
  };
}

describe("知识边界与双轴时间线共用时间源", () => {
  it("按叙事顺序与相对故事时间判定得知先后，晚于得知的提及通过", () => {
    const anchorTicksById = new Map<string, ResolvedTick>([[ANCHOR_EVENT_ID, { startTick: 30, endTick: 30 }]]);
    const evaluation = evaluateKnowledgeTimeline({
      anchorTicksById,
      acquisitions: [
        acquisition({
          eventId: "01900000-0000-7000-8000-000000000101",
          narrativeOrder: 3,
          storyTimeKey: StoryTimeKeySchema.parse({
            precision: "day",
            startTick: 0,
            endTick: 0,
            anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: -10 },
          }),
        }),
      ],
      mentions: [
        mention({ mentionId: "m-early", sceneId: "scene-1", narrativeOrder: 2 }),
        mention({ mentionId: "m-late", sceneId: "scene-2", narrativeOrder: 4 }),
      ],
    });

    expect(evaluation.issues.map((issue) => issue.mentionId)).toEqual(["m-early"]);
    expect(evaluation.issues[0].kind).toBe("knowledge_before_acquisition");
    expect(evaluation.issues[0].relatedEventId).toBe("01900000-0000-7000-8000-000000000101");
    expect(evaluation.issues[0].reason).toContain("茶寮");
    expect(evaluation.knownSubjectsAt(SHEN_YAN_ID, 4).has(`location\u0000${TEA_HOUSE_ID}`)).toBe(true);
    expect(evaluation.knownSubjectsAt(LIN_QING_ID, 4).size).toBe(0);
  });

  it("锚点环与未解析锚点仅报待确认问题，不伪装绝对时间", () => {
    const cycleAKey = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: CYCLE_B_ID, signedOffset: 1 },
    });
    const cycleBKey = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 0,
      endTick: 0,
      anchor: { anchorEventId: CYCLE_A_ID, signedOffset: -1 },
    });
    const evaluation = evaluateKnowledgeTimeline({
      anchorNodes: [
        { eventId: CYCLE_A_ID, anchor: cycleAKey.anchor },
        { eventId: CYCLE_B_ID, anchor: cycleBKey.anchor },
      ],
      acquisitions: [
        acquisition({
          eventId: "01900000-0000-7000-8000-000000000201",
          narrativeOrder: 1,
          storyTimeKey: absoluteKey(20),
        }),
      ],
      mentions: [
        mention({
          mentionId: "m-cycle",
          sceneId: "scene-cycle",
          narrativeOrder: 2,
          storyTimeKey: cycleAKey,
        }),
        mention({
          mentionId: "m-unresolved",
          sceneId: "scene-missing",
          narrativeOrder: 3,
          storyTimeKey: StoryTimeKeySchema.parse({
            precision: "day",
            startTick: 0,
            endTick: 0,
            anchor: { anchorEventId: ANCHOR_EVENT_ID, signedOffset: 2 },
          }),
        }),
      ],
    });

    expect(new Set(evaluation.cyclicEventIds)).toEqual(new Set([CYCLE_A_ID, CYCLE_B_ID]));
    expect(evaluation.issues.map((issue) => issue.kind)).toEqual([
      "anchor_cycle",
      "unresolved_anchor",
      "unresolved_anchor",
    ]);
    expect(evaluation.issues[0].relatedEventId).toBe(CYCLE_B_ID);
    expect(evaluation.issues.map((issue) => issue.relatedEventId)).toContain(ANCHOR_EVENT_ID);
  });
});
