import { describe, expect, it } from "vitest";
import { computeStructureHealth, countStructureWords } from "./structure-health";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const LIN_WAN = "01900000-0000-7000-8000-000000000102";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";
const SCENE_THREE = "01900000-0000-7000-8000-000000000203";

describe("F10.3 结构健康度", () => {
  it("统计中文 2 字人名「沈砚」篇幅分布、视角占比、角色出场均衡与情节线覆盖率", () => {
    const report = computeStructureHealth({
      nodes: [
        { nodeId: SCENE_ONE, levelKind: "scene", narrativeOrder: 1, displayTitle: "茶馆" },
        { nodeId: SCENE_TWO, levelKind: "scene", narrativeOrder: 2, displayTitle: "旧宅" },
        { nodeId: SCENE_THREE, levelKind: "scene", narrativeOrder: 3, displayTitle: "密库" },
      ],
      sceneTextByNode: {
        [SCENE_ONE]: "沈砚端起茶杯，茶杯放在茶馆桌上。",
        [SCENE_TWO]: "林晚推开旧宅的门。",
        [SCENE_THREE]: "沈砚与林晚在密库里找到那只白玉茶杯，茶杯里还留着热茶。",
      },
      sceneCards: [
        { nodeId: SCENE_ONE, viewpointCharacterId: SHEN_YAN, presentCharacterIds: [SHEN_YAN] },
        { nodeId: SCENE_TWO, viewpointCharacterId: LIN_WAN, presentCharacterIds: [LIN_WAN] },
        { nodeId: SCENE_THREE, viewpointCharacterId: SHEN_YAN, presentCharacterIds: [SHEN_YAN, LIN_WAN] },
      ],
      plotLines: [
        { plotLineId: "plot-main", sceneNodeIds: [SCENE_ONE, SCENE_THREE] },
      ],
    });

    expect(countStructureWords("沈砚端起茶杯")).toBe(6);
    expect(report.sceneCount).toBe(3);
    expect(report.totalWords).toBeGreaterThan(0);
    expect(report.lengthDistribution.longestSceneId).toBe(SCENE_THREE);
    expect(report.lengthDistribution.shortestSceneId).toBe(SCENE_TWO);
    expect(report.lengthDistribution.medianWords).toBeGreaterThan(0);
    expect(report.viewpointShares).toEqual([
      { characterId: SHEN_YAN, sceneCount: 2, ratio: 2 / 3 },
      { characterId: LIN_WAN, sceneCount: 1, ratio: 1 / 3 },
    ]);
    expect(report.characterAppearanceShares).toEqual([
      { characterId: SHEN_YAN, sceneCount: 2, ratio: 2 / 3 },
      { characterId: LIN_WAN, sceneCount: 2, ratio: 2 / 3 },
    ]);
    expect(report.appearanceGini).toBeCloseTo(0);
    expect(report.coveredSceneCount).toBe(2);
    expect(report.plotLineCoverage).toBeCloseTo(2 / 3);
  });

  it("零场景边界返回全零报告且不出现除零", () => {
    const report = computeStructureHealth({
      nodes: [
        { nodeId: "act-1", levelKind: "act", narrativeOrder: 0, displayTitle: "第一卷" },
      ],
      sceneTextByNode: {},
      sceneCards: [],
      plotLines: [{ plotLineId: "plot-empty", sceneNodeIds: ["not-a-scene"] }],
    });
    expect(report.sceneCount).toBe(0);
    expect(report.totalWords).toBe(0);
    expect(report.lengthDistribution).toEqual({
      shortestSceneId: null,
      shortestWords: 0,
      longestSceneId: null,
      longestWords: 0,
      averageWords: 0,
      medianWords: 0,
      deviationRatio: 0,
    });
    expect(report.viewpointShares).toEqual([]);
    expect(report.characterAppearanceShares).toEqual([]);
    expect(report.appearanceGini).toBe(0);
    expect(report.plotLineCoverage).toBe(0);
    expect(report.coveredSceneCount).toBe(0);
  });

  it("缺视点场景计入未分配视角，出场极不均衡时基尼系数上升", () => {
    const report = computeStructureHealth({
      nodes: [
        { nodeId: SCENE_ONE, levelKind: "scene", narrativeOrder: 1, displayTitle: "茶馆" },
        { nodeId: SCENE_TWO, levelKind: "scene", narrativeOrder: 2, displayTitle: "旧宅" },
      ],
      sceneCards: [
        { nodeId: SCENE_ONE, viewpointCharacterId: null, presentCharacterIds: [SHEN_YAN] },
        { nodeId: SCENE_TWO, viewpointCharacterId: null, presentCharacterIds: [SHEN_YAN] },
      ],
    });
    expect(report.viewpointShares).toEqual([
      { characterId: null, sceneCount: 2, ratio: 1 },
    ]);
    expect(report.appearanceGini).toBeCloseTo(0);
    expect(report.plotLineCoverage).toBe(0);
  });
});
