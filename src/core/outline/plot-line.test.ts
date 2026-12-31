import { describe, expect, it } from "vitest";
import {
  attachSceneToPlotLine,
  detachSceneFromPlotLine,
  listPlotLinesBySceneNode,
  listSceneNodeIdsByPlotLine,
  PlotLineSchema,
} from "./plot-line";

const MAIN_ID = "01900000-0000-7000-8000-000000000030";
const SUB_ID = "01900000-0000-7000-8000-000000000031";
const SCENE_ONE = "01900000-0000-7000-8000-000000000032";
const SCENE_TWO = "01900000-0000-7000-8000-000000000033";

describe("PlotLineSchema", () => {
  it("接受中文主线与按叙事顺序排列的关键节点", () => {
    const mainLine = PlotLineSchema.parse({
      plotLineId: MAIN_ID,
      kind: "main",
      title: "沈砚追查旧案",
      status: "active",
      keyNodes: [
        { nodeId: SCENE_ONE, narrativeOrder: 1, label: "发现卷宗" },
        { nodeId: SCENE_TWO, narrativeOrder: 5, label: "对质掌柜" },
      ],
      sceneNodeIds: [SCENE_ONE, SCENE_TWO],
    });
    expect(mainLine.keyNodes).toHaveLength(2);
    expect(
      PlotLineSchema.safeParse({
        ...mainLine,
        keyNodes: [...mainLine.keyNodes].reverse(),
      }).success,
    ).toBe(false);
  });
});

describe("plot-line operations", () => {
  it("挂载、反查与移除场景节点", () => {
    const mainLine = PlotLineSchema.parse({
      plotLineId: MAIN_ID,
      kind: "main",
      title: "旧案真相",
      keyNodes: [],
      sceneNodeIds: [SCENE_ONE],
    });
    const subLine = PlotLineSchema.parse({
      plotLineId: SUB_ID,
      kind: "sub",
      title: "茶肆人情",
      keyNodes: [],
      sceneNodeIds: [SCENE_ONE, SCENE_TWO],
    });

    const attached = attachSceneToPlotLine(mainLine, SCENE_TWO);
    expect(attached.ok).toBe(true);
    if (!attached.ok) {
      return;
    }
    expect(attachSceneToPlotLine(attached.plotLine, SCENE_TWO)).toEqual({
      ok: false,
      reason: "node_already_attached",
    });

    const byScene = listPlotLinesBySceneNode([subLine, attached.plotLine], SCENE_TWO);
    expect(byScene.map((line) => line.plotLineId)).toEqual([MAIN_ID, SUB_ID]);
    expect(listSceneNodeIdsByPlotLine([subLine, attached.plotLine], "sub")).toEqual([
      SCENE_ONE,
      SCENE_TWO,
    ]);

    const detached = detachSceneFromPlotLine(attached.plotLine, SCENE_ONE);
    expect(detached.ok).toBe(true);
    if (detached.ok) {
      expect(detached.plotLine.sceneNodeIds).toEqual([SCENE_TWO]);
    }
    expect(detachSceneFromPlotLine(mainLine, SCENE_TWO)).toEqual({
      ok: false,
      reason: "node_not_attached",
    });
  });
});
