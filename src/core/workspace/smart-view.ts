import { z } from "zod";
import { NodeStatusSchema } from "./project-model";
import type { NodeStatus, StructureNode } from "./project-model";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const TagMatchModeSchema = z.enum(["any", "all"]);
export type TagMatchMode = z.infer<typeof TagMatchModeSchema>;

export const WordCountRangeSchema = z
  .object({
    min: z.number().int().nonnegative().nullable().prefault(null),
    max: z.number().int().nonnegative().nullable().prefault(null),
  })
  .refine((range) => range.min === null || range.max === null || range.min <= range.max, {
    message: "字数下限不能大于上限",
    path: ["max"],
  });
export type WordCountRange = z.infer<typeof WordCountRangeSchema>;

export const SmartViewFilterSchema = z.object({
  statuses: z.array(NodeStatusSchema).prefault([]),
  tags: z.array(NonEmptyTextSchema).prefault([]),
  tagMatchMode: TagMatchModeSchema.prefault("any"),
  characterIds: z.array(StableIdSchema).prefault([]),
  wordCountRange: WordCountRangeSchema.nullable().prefault(null),
});
export type SmartViewFilter = z.infer<typeof SmartViewFilterSchema>;

export const SmartViewSchema = z.object({
  viewId: StableIdSchema,
  name: NonEmptyTextSchema,
  filter: SmartViewFilterSchema,
});
export type SmartView = z.infer<typeof SmartViewSchema>;

export interface SmartViewEvaluationInput {
  node: StructureNode;
  sceneCharacterIds?: readonly string[];
  wordCount?: number;
}

function matchesTags(nodeTags: readonly string[], filter: SmartViewFilter): boolean {
  if (filter.tags.length === 0) {
    return true;
  }
  const nodeTagSet = new Set(nodeTags);
  return filter.tagMatchMode === "all"
    ? filter.tags.every((requiredTag) => nodeTagSet.has(requiredTag))
    : filter.tags.some((requiredTag) => nodeTagSet.has(requiredTag));
}

function matchesWordCount(wordCount: number, range: WordCountRange | null): boolean {
  if (range === null) {
    return true;
  }
  if (range.min !== null && wordCount < range.min) {
    return false;
  }
  return range.max === null || wordCount <= range.max;
}

export function matchesSmartViewFilter(
  input: SmartViewEvaluationInput,
  filter: SmartViewFilter,
): boolean {
  const { node, sceneCharacterIds = [], wordCount } = input;
  if (filter.statuses.length > 0 && !filter.statuses.includes(node.status)) {
    return false;
  }
  if (!matchesTags(node.tags, filter)) {
    return false;
  }
  if (filter.characterIds.length > 0) {
    const characterSet = new Set(sceneCharacterIds);
    if (!filter.characterIds.some((requiredId) => characterSet.has(requiredId))) {
      return false;
    }
  }
  return matchesWordCount(wordCount ?? node.wordCount ?? 0, filter.wordCountRange);
}

export function evaluateSmartView(
  inputs: readonly SmartViewEvaluationInput[],
  filter: SmartViewFilter,
): StructureNode[] {
  return inputs
    .filter((input) => matchesSmartViewFilter(input, filter))
    .map((input) => input.node)
    .sort((left, right) =>
      left.narrativeOrder === right.narrativeOrder
        ? left.nodeId.localeCompare(right.nodeId)
        : left.narrativeOrder - right.narrativeOrder,
    );
}

export function countSmartViewMatches(
  inputs: readonly SmartViewEvaluationInput[],
  filter: SmartViewFilter,
): Record<NodeStatus, number> {
  const counts = Object.fromEntries(
    Object.keys(NodeStatusSchema.enum).map((status) => [status, 0]),
  ) as Record<NodeStatus, number>;
  for (const input of inputs) {
    if (matchesSmartViewFilter(input, filter)) {
      counts[input.node.status] += 1;
    }
  }
  return counts;
}
