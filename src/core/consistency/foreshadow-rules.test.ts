import { describe, expect, it } from "vitest";
import { foreshadowConsistencyRules } from "./foreshadow-rules";
import { ConsistencyCheckInputSchema, runConsistencyRules } from "./rule-engine";

describe("F7.3 伏笔与线索检查", () => {
  it("未回收伏笔超过阈值或预期回收位置时上报超期", () => {
    const input = ConsistencyCheckInputSchema.parse({
      currentNarrativeOrder: 8,
      maxUnresolvedNarrativePositions: 5,
      foreshadows: [
        {
          foreshadowId: "f-overdue",
          description: "沈砚袖中的旧信",
          plantedAt: { sceneId: "scene-01", narrativeOrder: 1, description: "沈砚藏起旧信" },
          status: "planted",
        },
        {
          foreshadowId: "f-fresh",
          description: "林晚的铜钥匙",
          plantedAt: { sceneId: "scene-06", narrativeOrder: 6, description: "林晚拾得铜钥匙" },
          status: "planted",
        },
        {
          foreshadowId: "f-abandoned",
          description: "作废的纸条",
          plantedAt: { sceneId: "scene-01", narrativeOrder: 1, description: "纸条" },
          status: "abandoned",
        },
      ],
    });

    const issues = runConsistencyRules(foreshadowConsistencyRules, input);
    const overdue = issues.filter((entry) => entry.ruleId === "f7.3.overdue-foreshadow");
    expect(overdue).toHaveLength(1);
    expect(overdue[0].evidence.foreshadowId).toBe("f-overdue");
    expect(overdue[0].severity).toBe("warning");
  });

  it("回收内容与埋设矛盾时报错，并接入抑制键与规则开关", () => {
    const input = ConsistencyCheckInputSchema.parse({
      currentNarrativeOrder: 6,
      maxUnresolvedNarrativePositions: 10,
      foreshadows: [
        {
          foreshadowId: "f-contradiction",
          description: "沈砚将密信交给林晚",
          plantedAt: {
            sceneId: "scene-01",
            narrativeOrder: 1,
            description: "沈砚将密信交给林晚",
          },
          actualRecoveryAt: {
            sceneId: "scene-05",
            narrativeOrder: 5,
            description: "林晚烧毁密信并否认收过沈砚的信",
          },
          recoveryDescription: "林晚烧毁密信并否认收过沈砚的信",
          recoverySubjectIds: ["密信"],
          contradictionSubjectIds: ["密信"],
          status: "recovered",
        },
      ],
    });

    const issues = runConsistencyRules(foreshadowConsistencyRules, input);
    const contradictions = issues.filter((entry) => entry.ruleId === "f7.3.recovery-contradiction");
    expect(contradictions).toHaveLength(1);
    expect(contradictions[0].evidence.kind).toBe("recovery-content-contradiction");
    expect(contradictions[0].message).toContain("沈砚");
    expect(contradictions[0].message).toContain("林晚");

    const suppressed = runConsistencyRules(foreshadowConsistencyRules, input, {
      enabled: {},
      severityOverrides: {},
      suppressedKeys: [contradictions[0].suppressionKey],
    });
    expect(suppressed.filter((entry) => entry.ruleId === "f7.3.recovery-contradiction")).toEqual([]);

    const disabled = runConsistencyRules(foreshadowConsistencyRules, input, {
      enabled: { "f7.3.recovery-contradiction": false },
      severityOverrides: {},
      suppressedKeys: [],
    });
    expect(disabled.filter((entry) => entry.ruleId === "f7.3.recovery-contradiction")).toEqual([]);
  });

  it("回收点早于埋设点也按矛盾上报", () => {
    const input = ConsistencyCheckInputSchema.parse({
      foreshadows: [
        {
          foreshadowId: "f-order",
          description: "沈砚失落的玉佩",
          plantedAt: { sceneId: "scene-04", narrativeOrder: 4, description: "玉佩" },
          actualRecoveryAt: { sceneId: "scene-02", narrativeOrder: 2, description: "找回玉佩" },
          recoveryDescription: "找回玉佩",
          status: "recovered",
        },
      ],
    });
    const issues = runConsistencyRules(foreshadowConsistencyRules, input);
    expect(issues.some((entry) => entry.evidence.kind === "before-planting")).toBe(true);
  });
});
