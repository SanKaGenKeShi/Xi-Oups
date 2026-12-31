import {
  compareStoryTimeKeys,
  resolveStoryTimeKey,
} from "../storytime/story-time-key";
import type { ResolvedTick, StoryTimeKey } from "../storytime/story-time-key";
import { isInlineStoryTimeKey } from "./project-model";
import type { StructureNode, StoryTimeReference } from "./project-model";

export type DualViewSortMode = "narrative" | "story-time";

export interface StoryTimeResolutionContext {
  keyById: ReadonlyMap<string, StoryTimeKey>;
  anchorTicksById: ReadonlyMap<string, ResolvedTick>;
}

export interface DualViewRow {
  node: StructureNode;
  narrativeOrder: number;
  storyTimeOrder: number | null;
  resolvedTick: ResolvedTick | null;
  isFlashback: boolean | null;
}

export function compareNodesByStoryTime(
  left: StructureNode,
  right: StructureNode,
  context: StoryTimeResolutionContext,
): number {
  const leftKey = resolveNodeStoryTime(left.storyTimeKey, context);
  const rightKey = resolveNodeStoryTime(right.storyTimeKey, context);
  if (leftKey && rightKey) {
    const relation = compareStoryTimeKeys(leftKey, rightKey, context.anchorTicksById);
    if (relation === "before") {
      return -1;
    }
    if (relation === "after") {
      return 1;
    }
  }
  return compareNodesByNarrativeOrder(left, right);
}

export function sortStructureNodesForDualView(
  nodes: readonly StructureNode[],
  mode: DualViewSortMode,
  context: StoryTimeResolutionContext,
): DualViewRow[] {
  const narrativeRows = [...nodes]
    .sort(compareNodesByNarrativeOrder)
    .map((node, index) => ({
      node,
      narrativeOrder: index + 1,
      storyTimeOrder: null as number | null,
      resolvedTick: null as ResolvedTick | null,
      isFlashback: null as boolean | null,
    }));

  let previousResolvedTick: ResolvedTick | null = null;
  for (const row of narrativeRows) {
    const storyTimeKey = resolveNodeStoryTime(row.node.storyTimeKey, context);
    const resolvedTick =
      storyTimeKey === null
        ? null
        : resolveStoryTimeKey(storyTimeKey, context.anchorTicksById);
    row.resolvedTick = resolvedTick;
    if (previousResolvedTick && resolvedTick) {
      row.isFlashback =
        resolvedTick.endTick < previousResolvedTick.startTick
          ? true
          : resolvedTick.startTick > previousResolvedTick.endTick
            ? false
            : null;
    }
    if (resolvedTick) {
      previousResolvedTick = resolvedTick;
    }
  }

  const uniqueTicks = [...new Set(
    narrativeRows
      .filter((row) => row.resolvedTick !== null)
      .map((row) => `${row.resolvedTick!.startTick}\u0000${row.resolvedTick!.endTick}`),
  )].sort((leftKey, rightKey) => {
    const [leftStart, leftEnd] = leftKey.split("\u0000").map(Number);
    const [rightStart, rightEnd] = rightKey.split("\u0000").map(Number);
    return leftStart === rightStart ? leftEnd - rightEnd : leftStart - rightStart;
  });
  const orderByTickKey = new Map(uniqueTicks.map((tickKey, index) => [tickKey, index + 1]));
  for (const row of narrativeRows) {
    if (row.resolvedTick) {
      row.storyTimeOrder =
        // 只以严格分离判断倒叙；模糊区间相交时不伪造先后。
        orderByTickKey.get(`${row.resolvedTick.startTick}\u0000${row.resolvedTick.endTick}`) ?? null;
    }
  }

  if (mode === "narrative") {
    return narrativeRows;
  }
  return [...narrativeRows].sort(
    (left, right) =>
      compareNodesByStoryTime(left.node, right.node, context) ||
      left.narrativeOrder - right.narrativeOrder,
  );
// 故事时间列按已解析区间起点分组编号，同一模糊区间共享同一序号。
}

export interface DualViewDisplacement {
  nodeId: string;
  narrativeOrder: number;
  storyTimeOrder: number | null;
  orderDelta: number | null;
}

export function compareDualViewOrders(rows: readonly DualViewRow[]): DualViewDisplacement[] {
  return rows.map((row) => ({
    nodeId: row.node.nodeId,
    narrativeOrder: row.narrativeOrder,
    storyTimeOrder: row.storyTimeOrder,
    orderDelta:
      row.storyTimeOrder === null ? null : row.storyTimeOrder - row.narrativeOrder,
  }));
}

export function compareNodesByNarrativeOrder(
  left: StructureNode,
  right: StructureNode,
): number {
  return left.narrativeOrder - right.narrativeOrder;
}

function resolveNodeStoryTime(
  reference: StoryTimeReference | null,
  context: StoryTimeResolutionContext,
): StoryTimeKey | null {
  if (reference === null) return null;
  return isInlineStoryTimeKey(reference) ? reference : (context.keyById.get(reference) ?? null);
}
