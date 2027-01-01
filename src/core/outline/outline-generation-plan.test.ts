import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  buildOutlineGenerationPlan,
  OutlineConfirmedDraftsSchema,
  parseOutlineDraftHeadings,
} from "./outline-generation-plan";
import { listAncestors } from "../workspace/structure-tree";

const PLAN_ID = "01900000-0000-7000-8000-000000000131";
const ROOT_PARENT_ID = "01900000-0000-7000-8000-000000000132";

function createIdProvider(): (hint: string) => string {
  const idsByHint = new Map<string, string>();
  return (hint: string): string => {
    const existing = idsByHint.get(hint);
    if (existing !== undefined) {
      return existing;
    }
    const generated = uuidv7();
    idsByHint.set(hint, generated);
    return generated;
  };
}

describe("parseOutlineDraftHeadings", () => {
  it("解析中文标题、字段与正文，保留 2 字中文人名", () => {
    const headings = parseOutlineDraftHeadings(
      "第一幕·建置\n核心冲突：沈砚必须在天亮前找到卷宗\n字数目标：40000\n\n沈砚叩门\n地点：长安西市\n目标：找到旧宅钥匙\n张力：4\n",
    );
    expect(headings).toHaveLength(2);
    expect(headings[0].title).toBe("第一幕·建置");
    expect(headings[0].fields.coreConflict).toContain("沈砚");
    expect(headings[1].fields.location).toBe("长安西市");
  });
});

describe("buildOutlineGenerationPlan", () => {
  it("四步确认文本生成可预览计划，保持稳定 ID、父子关系与叙事顺序且不写真源", () => {
    const drafts = OutlineConfirmedDraftsSchema.parse({
      synopsis: "沈砚追查三年前旧案，在雨夜叩开旧宅大门。",
      acts: "第一幕·建置\n核心冲突：沈砚必须决定是否交出卷宗\n字数目标：40000\n\n第二幕·对抗\n核心冲突：掌柜反咬一口\n",
      "scene-cards": "沈砚叩门\n卷幕：第一幕·建置\n故事时间：12\n地点：长安西市\n目标：拿到卷宗\n冲突：掌柜拒不开门\n张力：4\n状态：draft\n\n灯下对质\n卷幕：第二幕·对抗\n故事时间：20\n地点：旧宅正厅\n目标：核对旧案\n",
      "detail-outline": "沈砚敲门三声，门内传来脚步声。",
    });
    const result = buildOutlineGenerationPlan({
      planId: PLAN_ID,
      confirmedDrafts: drafts,
      provideId: createIdProvider(),
      parentNodeId: ROOT_PARENT_ID,
      sceneFileExtension: ".md",
    });
    expect(result.ok).toBe(true);
    const plan = result.plan;
    expect(plan.appliedToSourceOfTruth).toBe(false);
    expect(plan.canCommit).toBe(true);
    expect(plan.confirmedStepIds).toEqual(["synopsis", "acts", "scene-cards", "detail-outline"]);
    expect(plan.actBlueprints).toHaveLength(2);
    expect(plan.structureNodes).toHaveLength(4);
    expect(plan.sceneCards).toHaveLength(2);

    expect(plan.structureNodes.map((node) => node.narrativeOrder)).toEqual([1, 2, 3, 4]);
    expect(plan.structureNodes.every((node) => node.parentNodeId !== null)).toBe(true);
    const firstScene = plan.structureNodes.find((node) => node.displayTitle === "沈砚叩门");
    expect(firstScene?.sceneFileRelativePath).toBe("scenes/沈砚叩门.md");
    expect(firstScene !== undefined && listAncestors(plan.structureNodes, firstScene.nodeId).map((ancestor) => ancestor.nodeId)).toEqual([
      plan.actBlueprints[0].nodeId,
    ]);
    expect(plan.structureNodes[0].parentNodeId).toBe(ROOT_PARENT_ID);

    const firstCard = plan.sceneCards.find((card) => card.nodeId === firstScene?.nodeId);
    expect(firstCard?.goal).toBe("拿到卷宗");
    expect(firstCard?.tension).toBe(4);
    expect(firstCard?.status).toBe("draft");
    expect(firstCard?.storyTime).toEqual({
      precision: "day",
      startTick: 12,
      endTick: 12,
      anchor: null,
      narrativeOrderFallback: null,
    });
  });

  it("仅确认部分步骤时给出警告且仍不写真源", () => {
    const result = buildOutlineGenerationPlan({
      planId: PLAN_ID,
      confirmedDrafts: { synopsis: "沈砚夜探旧宅" },
      provideId: createIdProvider(),
    });
    expect(result.plan.canCommit).toBe(false);
    expect(result.plan.warnings).toContain("梗概草稿已确认，但缺少卷幕草稿，未生成结构节点");
    expect(result.plan.structureNodes).toEqual([]);
  });

  it("场景引用未确认卷幕与无法解析故事时间时记录警告", () => {
    const result = buildOutlineGenerationPlan({
      planId: PLAN_ID,
      confirmedDrafts: {
        "scene-cards": "沈砚叩门\n卷幕：未确认卷幕\n故事时间：雨后三日\n地点：旧宅",
      },
      provideId: createIdProvider(),
    });
    expect(result.plan.warnings.some((warning) => warning.includes("未在卷幕草稿中确认"))).toBe(true);
    expect(result.plan.warnings.some((warning) => warning.includes("故事时间无法解析"))).toBe(true);
  });
});
