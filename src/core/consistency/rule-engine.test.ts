import { describe, expect, it } from "vitest";
import {
  type ConsistencyRule,
  ConsistencyCheckInputSchema,
  RulePolicySchema,
  runConsistencyRules,
} from "./rule-engine";

function fixtureInput(): ReturnType<typeof ConsistencyCheckInputSchema.parse> {
  return ConsistencyCheckInputSchema.parse({
    characters: [
      { characterId: "char-shen-yan", canonicalName: "沈砚", aliases: ["沈先生"] },
      { characterId: "char-lin-wan", canonicalName: "林晚", aliases: [] },
    ],
    scenes: [
      { sceneId: "scene-01", narrativeOrder: 1, timeWindow: { startTick: 100, endTick: 100 } },
      { sceneId: "scene-02", narrativeOrder: 2, timeWindow: { startTick: 200, endTick: 200 } },
    ],
    appearances: [
      { sceneId: "scene-01", narrativeOrder: 1, characterId: "char-shen-yan", speaks: true },
      { sceneId: "scene-02", narrativeOrder: 2, characterId: "char-shen-yan", speaks: true },
      { sceneId: "scene-02", narrativeOrder: 2, characterId: "char-lin-wan", speaks: false },
    ],
    stateEvents: [
      { eventId: "evt-death", characterId: "char-shen-yan", narrativeOrder: 1, kind: "death" },
    ],
  });
}

const duplicateAppearanceRule: ConsistencyRule = {
  id: "test.deceased-appearance",
  title: "已故角色出场",
  defaultSeverity: "error",
  evaluate: (input) =>
    input.appearances
      .filter((appearance) => appearance.characterId === "char-shen-yan" && appearance.narrativeOrder > 1)
      .map((appearance) => ({
        ruleId: "test.deceased-appearance",
        severity: "error",
        title: "已故角色出场",
        message: `沈砚在场景 ${appearance.sceneId} 已故后再次出场`,
        narrativeOrder: appearance.narrativeOrder,
        sceneId: appearance.sceneId,
        characterId: appearance.characterId,
        suppressionKey: `deceased:char-shen-yan:${appearance.sceneId}`,
        evidence: {},
      })),
};

describe("runConsistencyRules", () => {
  it("按项目规则开关禁用指定规则，并支持严重级别覆盖", () => {
    const input = fixtureInput();
    const issues = runConsistencyRules([duplicateAppearanceRule], input);
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe("error");

    const downgraded = runConsistencyRules(
      [duplicateAppearanceRule],
      input,
      RulePolicySchema.parse({ severityOverrides: { "test.deceased-appearance": "info" } }),
    );
    expect(downgraded[0].severity).toBe("info");

    const disabled = runConsistencyRules(
      [duplicateAppearanceRule],
      input,
      RulePolicySchema.parse({ enabled: { "test.deceased-appearance": false } }),
    );
    expect(disabled).toEqual([]);
  });

  it("按抑制键过滤「有意如此」的具体实例，其余实例仍然上报", () => {
    const input = fixtureInput();
    const policy = RulePolicySchema.parse({
      suppressedKeys: ["deceased:char-shen-yan:scene-02"],
    });
    expect(runConsistencyRules([duplicateAppearanceRule], input, policy)).toEqual([]);
    expect(runConsistencyRules([duplicateAppearanceRule], input)).toHaveLength(1);
  });

  it("按叙事顺序稳定排序并保持规则默认严重级别", () => {
    const input = fixtureInput();
    const anotherRule: ConsistencyRule = {
      id: "test.order-check",
      title: "叙事顺序检查",
      defaultSeverity: "warning",
      evaluate: () => [
        {
          ruleId: "test.order-check",
          severity: "warning",
          title: "叙事顺序检查",
          message: "林晚在场景一被提及",
          narrativeOrder: 1,
          sceneId: "scene-01",
          characterId: "char-lin-wan",
          suppressionKey: "order:scene-01",
          evidence: {},
        },
      ],
    };

    const issues = runConsistencyRules([duplicateAppearanceRule, anotherRule], input);
    expect(issues.map((entry) => [entry.narrativeOrder, entry.ruleId])).toEqual([
      [1, "test.order-check"],
      [2, "test.deceased-appearance"],
    ]);
    expect(issues[1].severity).toBe("error");
  });
});
