import { z } from "zod";
import { ForeshadowAnchorSchema } from "./scene-card";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const PlotLineKindSchema = z.enum(["main", "sub"]);
export type PlotLineKind = z.infer<typeof PlotLineKindSchema>;

export const PlotLineStatusSchema = z.enum(["active", "suspended", "resolved"]);
export type PlotLineStatus = z.infer<typeof PlotLineStatusSchema>;

export const PlotLineNodeSchema = ForeshadowAnchorSchema.extend({
  label: NonEmptyTextSchema,
});
export type PlotLineNode = z.infer<typeof PlotLineNodeSchema>;

export const PlotLineSchema = z
  .object({
    plotLineId: StableIdSchema,
    kind: PlotLineKindSchema,
    title: NonEmptyTextSchema,
    status: PlotLineStatusSchema.prefault("active"),
    keyNodes: z.array(PlotLineNodeSchema).prefault([]),
    sceneNodeIds: z.array(StableIdSchema).prefault([]),
  })
  .refine(
    (plotLine) =>
      plotLine.keyNodes.every(
        (keyNode, index) =>
          index === 0 ||
          plotLine.keyNodes[index - 1].narrativeOrder <= keyNode.narrativeOrder,
      ),
    { message: "关键节点必须按叙事顺序排列", path: ["keyNodes"] },
  );
export type PlotLine = z.infer<typeof PlotLineSchema>;

export type PlotLineOperationResult =
  | { ok: true; plotLine: PlotLine }
  | { ok: false; reason: "plot_line_not_found" | "node_already_attached" | "node_not_attached" };

export function attachSceneToPlotLine(
  plotLine: PlotLine,
  nodeId: string,
): PlotLineOperationResult {
  if (plotLine.sceneNodeIds.includes(nodeId)) {
    return { ok: false, reason: "node_already_attached" };
  }
  return {
    ok: true,
    plotLine: { ...plotLine, sceneNodeIds: [...plotLine.sceneNodeIds, nodeId] },
  };
}

export function detachSceneFromPlotLine(
  plotLine: PlotLine,
  nodeId: string,
): PlotLineOperationResult {
  if (!plotLine.sceneNodeIds.includes(nodeId)) {
    return { ok: false, reason: "node_not_attached" };
  }
  return {
    ok: true,
    plotLine: {
      ...plotLine,
      sceneNodeIds: plotLine.sceneNodeIds.filter((attachedId) => attachedId !== nodeId),
    },
  };
}

export function listPlotLinesBySceneNode(
  plotLines: readonly PlotLine[],
  nodeId: string,
): PlotLine[] {
  return plotLines
    .filter((plotLine) => plotLine.sceneNodeIds.includes(nodeId))
    .sort((left, right) =>
      left.kind === right.kind
        ? left.title.localeCompare(right.title)
        : left.kind === "main"
          ? -1
          : 1,
    );
}

export function listSceneNodeIdsByPlotLine(
  plotLines: readonly PlotLine[],
  kind: PlotLineKind,
): string[] {
  return [
    ...new Set(
      plotLines
        .filter((plotLine) => plotLine.kind === kind)
        .flatMap((plotLine) => plotLine.sceneNodeIds),
    ),
  ];
}
