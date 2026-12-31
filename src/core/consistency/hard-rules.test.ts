import { describe, expect, it } from "vitest";
import { areNamesSuspiciouslySimilar, hardConsistencyRules } from "./hard-rules";
import { ConsistencyCheckInputSchema, runConsistencyRules } from "./rule-engine";

function fixtureInput() {
  return ConsistencyCheckInputSchema.parse({
    characters: [
      { characterId: "char-shen-yan", canonicalName: "沈砚", aliases: ["沈先生"] },
      { characterId: "char-shen-yan-2", canonicalName: "沈研", aliases: [] },
      { characterId: "char-lin-wan", canonicalName: "林晚", aliases: [] },
    ],
    scenes: [
      { sceneId: "scene-01", narrativeOrder: 1, timeWindow: { startTick: 100, endTick: 110 } },
      { sceneId: "scene-02", narrativeOrder: 2, timeWindow: { startTick: 105, endTick: 120 } },
      { sceneId: "scene-03", narrativeOrder: 3, timeWindow: { startTick: 115, endTick: 130 } },
    ],
    appearances: [
      { sceneId: "scene-01", narrativeOrder: 1, characterId: "char-shen-yan", speaks: true },
      { sceneId: "scene-03", narrativeOrder: 3, characterId: "char-shen-yan", speaks: true, heldItemIds: ["item-jade"] },
      { sceneId: "scene-03", narrativeOrder: 3, characterId: "char-lin-wan", speaks: false, heldItemIds: ["item-jade"] },
    ],
    stateEvents: [
      { eventId: "evt-death", characterId: "char-shen-yan", narrativeOrder: 2, kind: "death", summary: "沈砚身故" },
    ],
    possessionEvents: [
      { eventId: "evt-hold-1", itemId: "item-jade", holderId: "char-shen-yan", narrativeOrder: 1 },
      { eventId: "evt-hold-2", itemId: "item-jade", holderId: "char-lin-wan", narrativeOrder: 4 },
    ],
    nameMentions: [
      {
        mentionId: "mention-01",
        sceneId: "scene-01",
        narrativeOrder: 1,
        surfaceForm: "沈研",
        boundCharacterId: "char-shen-yan",
      },
    ],
  });
}

describe("F7.1 硬规则", () => {
  it("识别 2 字中文人名与常见形近字的拼写接近差异", () => {
    expect(areNamesSuspiciouslySimilar("沈砚", "沈研")).toBe(true);
    expect(areNamesSuspiciouslySimilar("林晚", "林挽")).toBe(true);
    expect(areNamesSuspiciouslySimilar("沈砚", "林晚")).toBe(false);
    expect(areNamesSuspiciouslySimilar("沈砚", "沈砚")).toBe(false);
  });

  it("已故角色在之后的叙事位置出场或说话时报错", () => {
    const issues = runConsistencyRules(hardConsistencyRules, fixtureInput());
    const deceased = issues.filter((entry) => entry.ruleId === "f7.1.deceased-appearance");
    expect(deceased).toHaveLength(1);
    expect(deceased[0].characterId).toBe("char-shen-yan");
    expect(deceased[0].sceneId).toBe("scene-03");
    expect(deceased[0].severity).toBe("error");
    expect(deceased[0].evidence.speaks).toBe("true");
  });

  it("已故之前或同一叙事位置的出场不判错", () => {
    const input = fixtureInput();
    input.appearances = input.appearances.filter((appearance) => appearance.sceneId === "scene-01");
    const issues = runConsistencyRules(hardConsistencyRules, input);
    expect(issues.filter((entry) => entry.ruleId === "f7.1.deceased-appearance")).toEqual([]);
  });

  it("正文姓名误写与卡面姓名相近时上报拼写不一致", () => {
    const issues = runConsistencyRules(hardConsistencyRules, fixtureInput());
    const spelling = issues.filter((entry) => entry.ruleId === "f7.1.name-alias-spelling");
    expect(spelling.some((entry) => entry.evidence.surfaceForm === "沈研" && entry.evidence.knownName === "沈砚")).toBe(true);
  });

  it("模糊时间区间相交时不判时间倒错，严格分离且顺序反置时才报错", () => {
    const overlapInput = fixtureInput();
    const overlapIssues = runConsistencyRules(hardConsistencyRules, overlapInput);
    expect(overlapIssues.filter((entry) => entry.ruleId === "f7.1.time-inversion")).toEqual([]);

    const invertedInput = ConsistencyCheckInputSchema.parse({
      scenes: [
        { sceneId: "scene-late", narrativeOrder: 1, timeWindow: { startTick: 200, endTick: 210 } },
        { sceneId: "scene-early", narrativeOrder: 2, timeWindow: { startTick: 100, endTick: 110 } },
      ],
    });
    const invertedIssues = runConsistencyRules(hardConsistencyRules, invertedInput);
    expect(invertedIssues.filter((entry) => entry.ruleId === "f7.1.time-inversion")).toHaveLength(1);
  });

  it("检测同一场景多人持有同一物品以及持有者与事件流冲突", () => {
    const issues = runConsistencyRules(hardConsistencyRules, fixtureInput());
    const possession = issues.filter((entry) => entry.ruleId === "f7.1.item-possession-conflict");
    expect(possession.some((entry) => entry.evidence.claimants === "char-lin-wan,char-shen-yan")).toBe(true);
    expect(possession.some((entry) => entry.evidence.expectedHolderId === "char-shen-yan" && entry.characterId === "char-lin-wan")).toBe(true);
  });

  it("抑制键可用「有意如此」过滤具体硬规则问题", () => {
    const input = fixtureInput();
    const target = runConsistencyRules(hardConsistencyRules, input).find(
      (entry) => entry.ruleId === "f7.1.deceased-appearance",
    );
    expect(target).toBeDefined();
    const suppressed = runConsistencyRules(hardConsistencyRules, input, {
      enabled: {},
      severityOverrides: {},
      suppressedKeys: [target!.suppressionKey],
    });
    expect(suppressed.some((entry) => entry.ruleId === "f7.1.deceased-appearance")).toBe(false);
  });
});
