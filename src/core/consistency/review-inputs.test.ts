import { describe, expect, it } from "vitest";
import {
  buildConsistencyCheckInput,
  buildReviewIssueSummary,
  reviewIssueCounts,
  type ReviewBundleInput,
} from "./review-inputs";
import { RulePolicySchema } from "./rule-engine";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const LIN_WAN = "01900000-0000-7000-8000-000000000102";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";
const SCENE_THREE = "01900000-0000-7000-8000-000000000203";
const FORESHADOW_ONE = "01900000-0000-7000-8000-000000000301";
const INTEL_SCENE = "01900000-0000-7000-8000-000000000401";

function fixtureBundle(): ReviewBundleInput {
  return {
    nodes: [
      {
        sceneId: SCENE_ONE,
        levelKind: "scene",
        displayTitle: "第一场·茶馆",
        narrativeOrder: 1,
        sceneFileRelativePath: "scenes/0001-茶馆.md",
      },
      {
        sceneId: SCENE_TWO,
        levelKind: "scene",
        displayTitle: "第二场·密库",
        narrativeOrder: 2,
        sceneFileRelativePath: "scenes/0002-密库.md",
      },
      {
        sceneId: SCENE_THREE,
        levelKind: "scene",
        displayTitle: "第三场·旧宅",
        narrativeOrder: 3,
        sceneFileRelativePath: "scenes/0003-旧宅.md",
      },
    ],
    scenes: [
      {
        sceneId: SCENE_ONE,
        narrativeOrder: 1,
        viewpointCharacterId: SHEN_YAN,
        text: "沈砚端起茶杯，放在茶馆桌上。林晚推门进来。",
      },
      {
        sceneId: SCENE_TWO,
        narrativeOrder: 2,
        viewpointCharacterId: SHEN_YAN,
        text: "沈砚把茶杯交给林晚，密库门缓缓打开。",
      },
      {
        sceneId: SCENE_THREE,
        narrativeOrder: 3,
        viewpointCharacterId: LIN_WAN,
        text: "林晚握着茶杯，沈砚却坐在椅上一动不动。",
      },
    ],
    cards: {
      characters: [
        { characterId: SHEN_YAN, canonicalName: "沈砚", aliases: ["沈先生"] },
        { characterId: LIN_WAN, canonicalName: "林晚", aliases: [] },
      ],
      stateEvents: [
        {
          eventId: "01900000-0000-7000-8000-000000000501",
          characterId: SHEN_YAN,
          narrativeOrder: 2,
          kind: "death",
          summary: "沈砚身故",
          learnedSubjects: [],
        },
      ],
      possessionEvents: [
        {
          eventId: "01900000-0000-7000-8000-000000000601",
          itemId: "01900000-0000-7000-8000-000000000701",
          holderId: LIN_WAN,
          narrativeOrder: 1,
        },
      ],
      viewpointMentions: [],
      knowledgeMentions: [
        {
          mentionId: "m-knowledge-1",
          sceneId: INTEL_SCENE,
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
          recoverySubjectIds: [],
          contradictionSubjectIds: [],
          status: "planted",
        },
      ],
    },
    currentNarrativeOrder: 8,
    maxUnresolvedNarrativePositions: 3,
  };
}

describe("buildConsistencyCheckInput", () => {
  it("从结构节点、场景正文与卡片汇总出规则输入并保留 2 字中文人名与茶杯锚点", () => {
    const input = buildConsistencyCheckInput(fixtureBundle());
    expect(input.scenes.map((scene) => scene.narrativeOrder)).toEqual([1, 2, 3]);
    expect(input.characters.map((character) => character.canonicalName)).toEqual(["沈砚", "林晚"]);
    expect(
      input.appearances.some(
        (appearance) => appearance.characterId === SHEN_YAN && appearance.sceneId === SCENE_THREE,
      ),
    ).toBe(true);
    expect(
      input.nameMentions.some((mention) => mention.surfaceForm === "茶杯"),
    ).toBe(false);
    expect(input.foreshadows[0].plantedAt.sceneId).toBe(SCENE_ONE);
    expect(input.possessionEvents).toHaveLength(1);
    expect(input.viewpointMentions).toHaveLength(1);
  });
});

describe("buildReviewIssueSummary", () => {
  it("汇总多规则问题并按 severity 分组，给出抑制键集合", () => {
    const summary = buildReviewIssueSummary(fixtureBundle());
    const ruleIds = new Set(summary.issues.map((issue) => issue.ruleId));
    expect(ruleIds.has("f7.1.deceased-appearance")).toBe(true);
    expect(ruleIds.has("f7.2.knowledge-boundary")).toBe(true);
    expect(ruleIds.has("f7.3.overdue-foreshadow")).toBe(true);
    expect(summary.issuesBySeverity.error.length + summary.issuesBySeverity.warning.length + summary.issuesBySeverity.info.length).toBe(summary.issues.length);
    expect(reviewIssueCounts(summary).error).toBe(summary.issuesBySeverity.error.length);
    expect(summary.suppressionKeys.length).toBeGreaterThanOrEqual(summary.issues.length);
    expect(new Set(summary.suppressionKeys).size).toBe(summary.suppressionKeys.length);
    expect(summary.scenes).toHaveLength(3);
  });

  it("支持规则开关、严重级别覆盖与「有意如此」抑制键过滤", () => {
    const base = buildReviewIssueSummary(fixtureBundle());
    const deceased = base.issues.find((issue) => issue.ruleId === "f7.1.deceased-appearance");
    expect(deceased).toBeDefined();

    const policy = RulePolicySchema.parse({
      enabled: { "f7.1.item-possession-conflict": false },
      severityOverrides: { "f7.1.deceased-appearance": "info" },
      suppressedKeys: [deceased!.suppressionKey],
    });
    const filtered = buildReviewIssueSummary(fixtureBundle(), policy);
    expect(
      filtered.issues.some((issue) => issue.ruleId === "f7.1.deceased-appearance"),
    ).toBe(false);
    expect(
      filtered.issues.some((issue) => issue.ruleId === "f7.1.item-possession-conflict"),
    ).toBe(false);
    expect(filtered.suppressionKeys).toContain(deceased!.suppressionKey);
  });

  it("识别 2 字中文人名形近误写并产出统一 ReviewIssue", () => {
    const bundle = fixtureBundle();
    bundle.scenes = [
      {
        sceneId: SCENE_ONE,
        narrativeOrder: 1,
        viewpointCharacterId: SHEN_YAN,
        text: "沈研端起茶杯，放在茶馆桌上。",
      },
    ];
    const summary = buildReviewIssueSummary(bundle);
    const spelling = summary.issues.filter((issue) => issue.ruleId === "f7.1.name-alias-spelling");
    expect(spelling.length).toBeGreaterThan(0);
    expect(spelling.some((issue) => issue.message.includes("沈研") || issue.message.includes("沈砚"))).toBe(true);
  });
});
