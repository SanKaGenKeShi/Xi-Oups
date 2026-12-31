import { describe, expect, it } from "vitest";
import { scanBookConsistency } from "./book-scan";
import type { ReviewBundleInput } from "./review-inputs";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const LIN_WAN = "01900000-0000-7000-8000-000000000102";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";
const SCENE_THREE = "01900000-0000-7000-8000-000000000203";
const FORESHADOW_ONE = "01900000-0000-7000-8000-000000000301";
const DEATH_EVENT = "01900000-0000-7000-8000-000000000501";
const HOLD_EVENT = "01900000-0000-7000-8000-000000000601";
const CUP_ITEM = "01900000-0000-7000-8000-000000000701";

function fixtureBundle(): ReviewBundleInput {
  return {
    nodes: [
      { sceneId: SCENE_ONE, levelKind: "scene", displayTitle: "第一场·茶馆", narrativeOrder: 1, sceneFileRelativePath: "scenes/0001-茶馆.md" },
      { sceneId: SCENE_TWO, levelKind: "scene", displayTitle: "第二场·旧宅", narrativeOrder: 2, sceneFileRelativePath: "scenes/0002-旧宅.md" },
      { sceneId: SCENE_THREE, levelKind: "scene", displayTitle: "第三场·密库", narrativeOrder: 3, sceneFileRelativePath: "scenes/0003-密库.md" },
    ],
    scenes: [
      { sceneId: SCENE_ONE, narrativeOrder: 1, viewpointCharacterId: SHEN_YAN, text: "沈砚端起茶杯，林晚推门进来。" },
      { sceneId: SCENE_TWO, narrativeOrder: 2, viewpointCharacterId: SHEN_YAN, text: "沈砚把茶杯交给林晚。" },
      { sceneId: SCENE_THREE, narrativeOrder: 3, viewpointCharacterId: LIN_WAN, text: "林晚握住茶杯，沈砚坐在椅上一动不动。" },
    ],
    cards: {
      characters: [
        { characterId: SHEN_YAN, canonicalName: "沈砚", aliases: ["沈先生"] },
        { characterId: LIN_WAN, canonicalName: "林晚", aliases: [] },
      ],
      stateEvents: [
        {
          eventId: DEATH_EVENT,
          characterId: SHEN_YAN,
          narrativeOrder: 2,
          kind: "death",
          summary: "沈砚身故",
          learnedSubjects: [],
        },
      ],
      possessionEvents: [
        { eventId: HOLD_EVENT, itemId: CUP_ITEM, holderId: SHEN_YAN, narrativeOrder: 1 },
      ],
      viewpointMentions: [],
      knowledgeMentions: [
        {
          mentionId: "m-knowledge-1",
          sceneId: SCENE_ONE,
          narrativeOrder: 1,
          viewpointCharacterId: SHEN_YAN,
          subjectKind: "location",
          subjectId: "密库",
          surfaceForm: "密库",
        },
      ],
      foreshadows: [
        {
          foreshadowId: FORESHADOW_ONE,
          description: "沈砚留下的茶杯",
          plantedAt: { sceneId: SCENE_ONE, nodeId: SCENE_ONE, narrativeOrder: 1, description: "茶杯" },
          expectedRecoveryAt: null,
          actualRecoveryAt: null,
          recoveryDescription: "",
          status: "planted",
          recoverySubjectIds: [],
          contradictionSubjectIds: [],
        },
      ],
    },
    currentNarrativeOrder: 8,
    maxUnresolvedNarrativePositions: 3,
  };
}

describe("F7.6 全书批量扫描", () => {
  it("全书批量模式跨场景识别沈砚已故后出场、物品持有冲突并输出定位信息", () => {
    const bundle = fixtureBundle();
    bundle.cards.possessionEvents = [
      { eventId: HOLD_EVENT, itemId: CUP_ITEM, holderId: SHEN_YAN, narrativeOrder: 1 },
      { eventId: "01900000-0000-7000-8000-000000000602", itemId: CUP_ITEM, holderId: LIN_WAN, narrativeOrder: 1 },
    ];
    const report = scanBookConsistency(bundle, {
      mode: "full",
      batchSize: 2,
    });
    const ruleIds = new Set(report.issues.map((issue) => issue.ruleId));
    expect(ruleIds.has("f7.1.deceased-appearance")).toBe(true);
    expect(ruleIds.has("f7.1.item-possession-conflict")).toBe(true);
    expect(ruleIds.has("f7.2.knowledge-boundary")).toBe(true);
    expect(ruleIds.has("f7.3.overdue-foreshadow")).toBe(true);
    expect(report.progress.totalBatches).toBe(2);
    expect(report.progress.processedBatches).toBe(2);
    const deceased = report.locatableIssues.find(
      (entry) => entry.issue.ruleId === "f7.1.deceased-appearance",
    );
    expect(deceased?.sceneId).toBe(SCENE_THREE);
    expect(deceased?.sceneTitle).toBe("第三场·密库");
    expect(deceased?.narrativeOrder).toBe(3);
  });

  it("实时轻量模式只跑高频硬规则，支持分页与进度", () => {
    const report = scanBookConsistency(fixtureBundle(), {
      mode: "light",
      batchSize: 1,
      page: 0,
      pageSize: 1,
    });
    expect(report.progress.mode).toBe("light");
    expect(report.progress.totalBatches).toBe(3);
    expect(report.progress.totalIssueCount).toBeGreaterThan(0);
    expect(report.issues.length).toBeLessThanOrEqual(1);
    expect(report.progress.hasMorePages).toBe(report.progress.totalIssueCount > 1);
    expect(report.issues.every((issue) => issue.ruleId.startsWith("f7.1."))).toBe(true);
  });

  it("规则开关、严重级别覆盖与「有意如此」抑制键均生效", () => {
    const base = scanBookConsistency(fixtureBundle(), { mode: "full" });
    const deceased = base.issues.find((issue) => issue.ruleId === "f7.1.deceased-appearance");
    expect(deceased).toBeDefined();

    const filtered = scanBookConsistency(fixtureBundle(), {
      mode: "full",
      policy: {
        enabled: { "f7.3.overdue-foreshadow": false },
        severityOverrides: { "f7.1.deceased-appearance": "info" },
        suppressedKeys: [deceased!.suppressionKey],
      },
    });
    expect(filtered.issues.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(false);
    expect(filtered.issues.some((issue) => issue.ruleId === "f7.3.overdue-foreshadow")).toBe(false);
    expect(filtered.suppressionKeys).toContain(deceased!.suppressionKey);
  });
});
