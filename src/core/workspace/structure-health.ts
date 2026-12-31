import { z } from "zod";

export const StructureHealthNodeSchema = z.object({
  nodeId: z.string().min(1),
  levelKind: z.enum(["act", "sequence", "scene", "branch"]),
  narrativeOrder: z.number().int().nonnegative(),
  displayTitle: z.string().default(""),
});
export type StructureHealthNode = z.infer<typeof StructureHealthNodeSchema>;

export const StructureHealthSceneCardSchema = z.object({
  nodeId: z.string().min(1),
  viewpointCharacterId: z.string().nullable().default(null),
  presentCharacterIds: z.array(z.string().min(1)).default([]),
});
export type StructureHealthSceneCard = z.infer<typeof StructureHealthSceneCardSchema>;

export const StructureHealthPlotLineSchema = z.object({
  plotLineId: z.string().min(1),
  sceneNodeIds: z.array(z.string().min(1)).default([]),
});
export type StructureHealthPlotLine = z.infer<typeof StructureHealthPlotLineSchema>;

export const StructureHealthInputSchema = z.object({
  nodes: z.array(StructureHealthNodeSchema).default([]),
  sceneTextByNode: z.record(z.string(), z.string()).default({}),
  sceneCards: z.array(StructureHealthSceneCardSchema).default([]),
  plotLines: z.array(StructureHealthPlotLineSchema).default([]),
});
export type StructureHealthInput = z.input<typeof StructureHealthInputSchema>;

export const LengthDistributionSchema = z.object({
  shortestSceneId: z.string().nullable(),
  shortestWords: z.number().int().nonnegative(),
  longestSceneId: z.string().nullable(),
  longestWords: z.number().int().nonnegative(),
  averageWords: z.number().nonnegative(),
  medianWords: z.number().nonnegative(),
  deviationRatio: z.number().nonnegative(),
});
export type LengthDistribution = z.infer<typeof LengthDistributionSchema>;

export const ViewpointShareSchema = z.object({
  characterId: z.string().nullable(),
  sceneCount: z.number().int().nonnegative(),
  ratio: z.number().min(0).max(1),
});
export type ViewpointShare = z.infer<typeof ViewpointShareSchema>;

export const CharacterAppearanceShareSchema = z.object({
  characterId: z.string(),
  sceneCount: z.number().int().nonnegative(),
  ratio: z.number().min(0).max(1),
});
export type CharacterAppearanceShare = z.infer<typeof CharacterAppearanceShareSchema>;

export const StructureHealthReportSchema = z.object({
  sceneCount: z.number().int().nonnegative(),
  totalWords: z.number().int().nonnegative(),
  lengthDistribution: LengthDistributionSchema,
  viewpointShares: z.array(ViewpointShareSchema),
  characterAppearanceShares: z.array(CharacterAppearanceShareSchema),
  appearanceGini: z.number().min(0).max(1),
  plotLineCoverage: z.number().min(0).max(1),
  coveredSceneCount: z.number().int().nonnegative(),
});
export type StructureHealthReport = z.infer<typeof StructureHealthReportSchema>;

const CJK_CHARACTER = /[\u3400-\u9fff]/;
const LATIN_WORD = /[A-Za-z0-9]+/g;

/** 中文按字、英文按词计入篇幅，与 F10.1/F7.4 的字数口径相同。 */
export function countStructureWords(text: string): number {
  let count = 0;
  for (const character of text) {
    if (CJK_CHARACTER.test(character)) {
      count += 1;
    }
  }
  const withoutCjk = text.replace(/[\u3400-\u9fff]/g, " ");
  count += withoutCjk.match(LATIN_WORD)?.length ?? 0;
  return count;
}

function giniCoefficient(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  let weightedSum = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    weightedSum += (index + 1) * sorted[index];
  }
  return (2 * weightedSum) / (sorted.length * total) - (sorted.length + 1) / sorted.length;
}

function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

/** 零场景输入返回全零报告，避免除零并把「尚无正文」与「结构失衡」区分开。 */
export function computeStructureHealth(input: StructureHealthInput): StructureHealthReport {
  const parsed = StructureHealthInputSchema.parse(input);
  const sceneNodes = parsed.nodes
    .filter((node) => node.levelKind === "scene" || node.levelKind === "branch")
    .sort((left, right) => left.narrativeOrder - right.narrativeOrder);

  const sceneIds = sceneNodes.map((node) => node.nodeId);
  const sceneIdSet = new Set(sceneIds);
  const wordCounts = sceneNodes.map((node) =>
    countStructureWords(parsed.sceneTextByNode[node.nodeId] ?? ""),
  );
  const totalWords = wordCounts.reduce((sum, count) => sum + count, 0);
  const averageWords = wordCounts.length === 0 ? 0 : totalWords / wordCounts.length;
  const medianWords = median(wordCounts);
  const longestWords = wordCounts.length === 0 ? 0 : Math.max(...wordCounts);
  const shortestWords = wordCounts.length === 0 ? 0 : Math.min(...wordCounts);
  const deviationRatio =
    averageWords === 0 ? 0 : (longestWords - shortestWords) / averageWords;

  const longestSceneId =
    wordCounts.length === 0 ? null : sceneIds[wordCounts.indexOf(longestWords)];
  const shortestSceneId =
    wordCounts.length === 0 ? null : sceneIds[wordCounts.indexOf(shortestWords)];

  const viewpointCounts = new Map<string, number>();
  const appearanceCounts = new Map<string, number>();
  for (const card of parsed.sceneCards) {
    if (!sceneIdSet.has(card.nodeId)) {
      continue;
    }
    const viewpointKey = card.viewpointCharacterId ?? "\u0000unassigned";
    viewpointCounts.set(viewpointKey, (viewpointCounts.get(viewpointKey) ?? 0) + 1);
    for (const characterId of new Set(card.presentCharacterIds)) {
      appearanceCounts.set(characterId, (appearanceCounts.get(characterId) ?? 0) + 1);
    }
  }

  const sceneCount = sceneNodes.length;
  const viewpointShares: ViewpointShare[] = [...viewpointCounts.entries()]
    .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
    .map(([key, count]) => ({
      characterId: key === "\u0000unassigned" ? null : key,
      sceneCount: count,
      ratio: sceneCount === 0 ? 0 : count / sceneCount,
    }));

  const characterAppearanceShares: CharacterAppearanceShare[] = [...appearanceCounts.entries()]
    .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
    .map(([characterId, count]) => ({
      characterId,
      sceneCount: count,
      ratio: sceneCount === 0 ? 0 : count / sceneCount,
    }));

  const coveredSceneIds = new Set(
    parsed.plotLines.flatMap((plotLine) =>
      plotLine.sceneNodeIds.filter((nodeId) => sceneIdSet.has(nodeId)),
    ),
  );

  return StructureHealthReportSchema.parse({
    sceneCount,
    totalWords,
    lengthDistribution: {
      shortestSceneId,
      shortestWords,
      longestSceneId,
      longestWords,
      averageWords,
      medianWords,
      deviationRatio,
    },
    viewpointShares,
    characterAppearanceShares,
    appearanceGini: giniCoefficient(characterAppearanceShares.map((share) => share.sceneCount)),
    plotLineCoverage: sceneCount === 0 ? 0 : coveredSceneIds.size / sceneCount,
    coveredSceneCount: coveredSceneIds.size,
  });
}
