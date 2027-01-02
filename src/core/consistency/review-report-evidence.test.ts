import { describe, expect, it } from "vitest";
import {
  buildReviewEvidenceReport,
  buildReviewSceneStats,
  classifyConsistencyIssueDimension,
} from "./review-report-evidence";
import { buildReviewIssueSummary, type ReviewBundleInput } from "./review-inputs";
import type { SceneTimelineEntry } from "./rule-engine";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";

function fixtureBundle(): ReviewBundleInput {
  return {
    nodes: [
      { sceneId: SCENE_ONE, levelKind: "scene", displayTitle: "第一场·茶馆", narrativeOrder: 1, sceneFileRelativePath: "scenes/0001-茶馆.md" },
      { sceneId: SCENE_TWO, levelKind: "scene", displayTitle: "第二场·旧宅", narrativeOrder: 2, sceneFileRelativePath: "scenes/0002-旧宅.md" },
    ],
    scenes: [
      { sceneId: SCENE_ONE, narrativeOrder: 1, viewpointCharacterId: SHEN_YAN, text: "沈研端起茶杯，放在茶馆桌上。林晚推门进来。" },
      { sceneId: SCENE_TWO, narrativeOrder: 2, viewpointCharacterId: SHEN_YAN, text: "沈砚推门走进旧宅。" },
    ],
    cards: {
      characters: [
        { characterId: SHEN_YAN, canonicalName: "沈砚", aliases: [] },
      ],
      stateEvents: [
        { eventId: "evt-death", characterId: SHEN_YAN, narrativeOrder: 1, kind: "death", summary: "沈砚身故", learnedSubjects: [] },
      ],
      possessionEvents: [],
      viewpointMentions: [],
      knowledgeMentions: [],
      foreshadows: [],
    },
    currentNarrativeOrder: 2,
    maxUnresolvedNarrativePositions: 3,
  };
}

describe("F7.5 六维审稿证据输入契约", () => {
  it("六维齐全，按本地一致性问题与真实正文统计生成可定位证据，不伪造 AI 结论", () => {
    const bundle = fixtureBundle();
    const summary = buildReviewIssueSummary(bundle);
    const sceneTexts: Record<string, string> = Object.fromEntries(
      bundle.scenes.map((scene) => [scene.sceneId, scene.text]),
    );
    const scenes: readonly SceneTimelineEntry[] = summary.scenes;
    const report = buildReviewEvidenceReport(
      {
        projectId: "project-xiopus",
        scenes: buildReviewSceneStats(sceneTexts, scenes),
        issues: [...summary.issues],
        generatedAt: "2027-01-02T09:00:00.000Z",
      },
      sceneTexts,
      scenes,
    );

    expect(report.dimensions).toEqual(["motivation", "logic", "setting", "pacing", "dialogue", "viewpoint"]);
    expect(report.sceneStats.map((stat) => stat.wordCount)).toEqual([18, 8]);
    expect(report.issues.some((entry) => entry.dimension === "dialogue" && entry.excerpt.includes("沈研"))).toBe(true);
    expect(report.issues.some((entry) => entry.dimension === "logic" && entry.issue.ruleId === "f7.1.deceased-appearance")).toBe(true);
    expect(report.issues.some((entry) => entry.canLocateOriginal)).toBe(true);
    expect(report.summary).toContain("未调用 AI");
    expect(report.issues.every((entry) => entry.suggestedRevision === "")).toBe(true);
  });

  it("按规则 ID 映射到六维，未知规则归逻辑维度", () => {
    expect(classifyConsistencyIssueDimension({
      ruleId: "f7.2.knowledge-boundary",
      severity: "error",
      title: "视点越界",
      message: "提及未知对象",
      narrativeOrder: 1,
      sceneId: SCENE_ONE,
      characterId: SHEN_YAN,
      suppressionKey: "knowledge-boundary:1",
      evidence: {},
    })).toBe("viewpoint");
    expect(classifyConsistencyIssueDimension({
      ruleId: "f7.9.custom",
      severity: "info",
      title: "自定义",
      message: "自定义问题",
      narrativeOrder: 1,
      sceneId: null,
      characterId: null,
      suppressionKey: "custom:1",
      evidence: {},
    })).toBe("logic");
  });
});
