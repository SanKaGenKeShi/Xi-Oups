import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  detectStateEventContradictions,
  evaluateEffectiveState,
  StateEventSchema,
} from "./state-event-stream";
import type { StateEvent, StateEventStream } from "./state-event-stream";
import { StoryTimeKeySchema } from "../storytime/story-time-key";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const OTHER_CHARACTER = "01900000-0000-7000-8000-000000000002";

function createEvent(
  narrativeOrder: number,
  payload: StateEvent["payload"],
  overrides: Partial<StateEvent> = {},
): StateEvent {
  return StateEventSchema.parse({
    id: v7(),
    type: payload.kind,
    targetCharacterId: SHEN_YAN,
    narrativeOrder,
    payload,
    ...overrides,
  });
}

describe("evaluateEffectiveState", () => {
  it("按第 20 个场景求值「沈砚」的伤情，只应用叙事顺序不晚于 20 的事件", () => {
    const stream: StateEventStream = [
      createEvent(7, {
        kind: "injury",
        state: { severity: "moderate", description: "左肩中刃", bodyParts: ["左肩"] },
      }),
      createEvent(12, {
        kind: "injury",
        state: { severity: "minor", description: "右臂擦伤", bodyParts: ["右臂"] },
      }),
      createEvent(20, {
        kind: "injury",
        state: { severity: "severe", description: "旧伤撕裂", bodyParts: ["左肩"] },
      }),
      createEvent(21, {
        kind: "injury",
        state: { severity: "critical", description: "胸口贯穿伤", bodyParts: ["胸口"] },
      }),
      createEvent(15, {
        kind: "location",
        locationId: "loc-archive",
        locationName: "藏书阁",
      }),
      createEvent(18, {
        kind: "possession",
        itemId: "item-ledger",
        itemName: "失窃簿册",
        acquired: true,
      }),
      createEvent(19, {
        kind: "intel",
        fact: "陆青并未死",
        stance: "learned",
      }),
      createEvent(18, {
        kind: "relation",
        state: {
          targetCharacterId: OTHER_CHARACTER,
          publicAttitude: "客气",
          trueAttitude: "信任",
          trustLevel: 3,
          powerDifference: 0,
          stance: "friendly",
        },
      }),
    ];

    const stateAtScene20 = evaluateEffectiveState(stream, 20, null, undefined, SHEN_YAN);
    expect(stateAtScene20.targetCharacterId).toBe(SHEN_YAN);
    expect(stateAtScene20.injurySeverity).toBe("severe");
    expect(stateAtScene20.injuries).toHaveLength(3);
    expect(stateAtScene20.location?.locationName).toBe("藏书阁");
    expect(stateAtScene20.possessions.has("item-ledger")).toBe(true);
    expect(stateAtScene20.knownFacts.has("陆青并未死")).toBe(true);
    expect(stateAtScene20.relations.get(OTHER_CHARACTER)?.trustLevel).toBe(3);
    expect(stateAtScene20.appliedEventIds).not.toContain(stream[3].id);
  });

  it("受伤痊愈事件移除对应伤情，并按故事时间区间过滤事件", () => {
    const woundEvent = createEvent(5, {
      kind: "injury",
      state: { severity: "moderate", description: "肋伤", bodyParts: ["右肋"] },
    });
    const recoveryEvent = createEvent(9, {
      kind: "injury",
      state: { severity: "unharmed", description: "痊愈", bodyParts: [] },
    });
    const storyTimeKey = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 100,
      endTick: 105,
    });

    expect(evaluateEffectiveState([woundEvent], 20).injurySeverity).toBe("moderate");
    expect(evaluateEffectiveState([woundEvent, recoveryEvent], 20).injurySeverity).toBe(
      "unharmed",
    );
    const earlierEventKey = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 10,
      endTick: 15,
    });
    const laterEventKey = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 120,
      endTick: 125,
    });
    const earlierWoundEvent = createEvent(
      5,
      {
        kind: "injury",
        state: { severity: "moderate", description: "肋伤", bodyParts: ["右肋"] },
      },
      { storyTimeKey: earlierEventKey },
    );
    const laterWoundEvent = createEvent(
      6,
      {
        kind: "injury",
        state: { severity: "critical", description: "刀伤", bodyParts: ["胸口"] },
      },
      { storyTimeKey: laterEventKey },
    );
    const timeRelationResolver = (
      eventKey: typeof earlierEventKey,
      queryKey: typeof storyTimeKey,
    ) => {
      if (eventKey.endTick < queryKey.startTick) {
        return "before" as const;
      }
      if (eventKey.startTick > queryKey.endTick) {
        return "after" as const;
      }
      return "overlap" as const;
    };
    const timedState = evaluateEffectiveState(
      [earlierWoundEvent, laterWoundEvent],
      20,
      storyTimeKey,
      timeRelationResolver,
    );
    expect(timedState.appliedEventIds).toEqual([earlierWoundEvent.id]);
    expect(timedState.injurySeverity).toBe("moderate");
  });

  it("死亡事件将即时状态置为已故并清空遗留伤情", () => {
    const woundEvent = createEvent(5, {
      kind: "injury",
      state: { severity: "critical", description: "重伤", bodyParts: ["胸口"] },
    });
    const deathEvent = createEvent(10, {
      kind: "death",
      state: "dead",
      cause: "刀伤",
    });

    const state = evaluateEffectiveState([woundEvent, deathEvent], 10);
    expect(state.lifeState).toBe("dead");
    expect(state.injuries.size).toBe(0);
    expect(state.injurySeverity).toBe("unharmed");
  });
});

describe("detectStateEventContradictions", () => {
  it("检测已故角色后续事件、复生与多次死亡等矛盾", () => {
    const deathEvent = createEvent(10, {
      kind: "death",
      state: "dead",
      cause: "毒杀",
    });
    const actionAfterDeath = createEvent(14, {
      kind: "location",
      locationId: "loc-market",
      locationName: "集市",
    });
    const resurrectionEvent = createEvent(16, {
      kind: "death",
      state: "alive",
      cause: "",
    });
    const secondDeathEvent = createEvent(18, {
      kind: "death",
      state: "dead",
      cause: "坠楼",
    });

    const contradictions = detectStateEventContradictions([
      deathEvent,
      actionAfterDeath,
      resurrectionEvent,
      secondDeathEvent,
    ]);
    const kinds = contradictions.map((item) => item.kind);
    expect(kinds).toContain("death_after_action");
    expect(kinds).toContain("resurrection");
    expect(kinds).toContain("conflicting_death");
    expect(contradictions.find((item) => item.kind === "death_after_action")?.eventId).toBe(
      actionAfterDeath.id,
    );
  });

  it("事件流自洽时返回空列表", () => {
    const stream: StateEventStream = [
      createEvent(2, {
        kind: "injury",
        state: { severity: "minor", description: "擦伤", bodyParts: ["手背"] },
      }),
      createEvent(6, {
        kind: "injury",
        state: { severity: "unharmed", description: "包扎完毕", bodyParts: [] },
      }),
      createEvent(9, {
        kind: "intel",
        fact: "密信在阁楼",
        stance: "learned",
      }),
    ];
    expect(detectStateEventContradictions(stream)).toEqual([]);
  });
});
