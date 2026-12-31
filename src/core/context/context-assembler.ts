import { z } from "zod";
import { assembleContextSnapshot, type AssembleContextInput } from "./context-assembler-base";
import {
  ContextSegmentSchema,
  ContextSnapshotSchema,
  estimateChineseTokens,
  type ContextSegment,
  type ContextSnapshot,
} from "./context-snapshot";
import { evaluateEffectiveState, type EffectiveState, type StateEventStream } from "../character/state-event-stream";
import {
  compileAddressContext,
  type AddressConstraintInput,
} from "../character/address-context";
import type { StoryTimeKey, StoryTimeRelation } from "../storytime/story-time-key";

export { assembleContextSnapshot, type AssembleContextInput };
export type { ContextSegment, ContextSnapshot };

export const ContextLayerSchema = z.enum([
  "project-setting",
  "blueprint",
  "scene-card",
  "viewpoint-full-card",
  "present-compact-card",
  "relation-state",
  "surrounding-context",
  "task-instruction",
]);
export type ContextLayer = z.infer<typeof ContextLayerSchema>;

export const ContextLayerConfigSchema = z.strictObject({
  layer: ContextLayerSchema,
  sourceLabel: z.string().min(1),
  priority: z.number().int().min(0).max(100),
  indivisible: z.boolean(),
  fixed: z.boolean(),
});
export type ContextLayerConfig = z.infer<typeof ContextLayerConfigSchema>;

export const DEFAULT_CONTEXT_LAYERS: readonly ContextLayerConfig[] = [
  { layer: "project-setting", sourceLabel: "项目设定与知识边界", priority: 98, indivisible: true, fixed: true },
  { layer: "blueprint", sourceLabel: "卷幕蓝图", priority: 85, indivisible: true, fixed: false },
  { layer: "scene-card", sourceLabel: "场景卡", priority: 82, indivisible: true, fixed: false },
  { layer: "viewpoint-full-card", sourceLabel: "视点人物全卡", priority: 100, indivisible: true, fixed: true },
  { layer: "present-compact-card", sourceLabel: "出场人物精简卡", priority: 78, indivisible: true, fixed: false },
  { layer: "relation-state", sourceLabel: "关系状态与称呼约束", priority: 95, indivisible: true, fixed: true },
  { layer: "surrounding-context", sourceLabel: "前后文正文", priority: 60, indivisible: false, fixed: false },
  { layer: "task-instruction", sourceLabel: "任务指令", priority: 90, indivisible: true, fixed: false },
];

export const LayeredContextSegmentSchema = ContextSegmentSchema.extend({
  layer: ContextLayerSchema,
  fixed: z.boolean(),
});
export type LayeredContextSegment = z.infer<typeof LayeredContextSegmentSchema>;

export const LayeredContextSnapshotSchema = ContextSnapshotSchema.extend({
  layers: z.array(ContextLayerSchema).length(8),
  layeredSegments: z.array(LayeredContextSegmentSchema),
  layeredExcludedSegments: z.array(LayeredContextSegmentSchema),
});
export type LayeredContextSnapshot = z.infer<typeof LayeredContextSnapshotSchema>;

export interface LayerTextInput {
  readonly layer: ContextLayer;
  readonly text: string;
  readonly priority?: number;
  readonly indivisible?: boolean;
  readonly fixed?: boolean;
}

export interface AssembleSevenLayerContextInput {
  snapshotId: string;
  modelId: string;
  tokenBudget: number;
  reservedOutputTokens?: number;
  layerTexts: readonly LayerTextInput[];
  viewpointStateEvents: StateEventStream;
  narrativeOrder: number;
  storyTimeKey?: StoryTimeKey | null;
  resolveTimeRelation?: (eventKey: StoryTimeKey, queryKey: StoryTimeKey) => StoryTimeRelation;
  addressConstraint?: AddressConstraintInput | null;
}

function formatEffectiveState(state: EffectiveState): string {
  const injuries = [...state.injuries.values()]
    .map((injury) => `${injury.description || injury.severity}（${injury.severity}）`)
    .join("、");
  const possessions = [...state.possessions.values()].map((item) => item.itemName).join("、");
  const relations = [...state.relations.values()]
    .map((relation) => `对${relation.targetCharacterId}：${relation.stance} / 信任${relation.trustLevel}`)
    .join("；");
  const knownFacts = [...state.knownFacts].join("、");
  return [
    `生命状态：${state.lifeState}`,
    `伤情：${injuries || "无"}`,
    `位置：${state.location?.locationName ?? "未记录"}`,
    `持有物：${possessions || "无"}`,
    `关系：${relations || "无"}`,
    `已知情报：${knownFacts || "无"}`,
  ].join("\n");
}

function buildLayeredSegments(input: AssembleSevenLayerContextInput): LayeredContextSegment[] {
  const layerConfigMap = new Map(DEFAULT_CONTEXT_LAYERS.map((config) => [config.layer, config]));
  const segments: LayeredContextSegment[] = [];

  for (const layerText of input.layerTexts) {
    if (layerText.text.length === 0) {
      continue;
    }
    const config = layerConfigMap.get(layerText.layer);
    if (config === undefined) {
      throw new Error(`未知上下文层：${layerText.layer}`);
    }
    const text = layerText.text;
    segments.push(
      LayeredContextSegmentSchema.parse({
        segmentId: `layer-${layerText.layer}`,
        layer: layerText.layer,
        sourceLabel: config.sourceLabel,
        priority: layerText.priority ?? config.priority,
        indivisible: layerText.indivisible ?? config.indivisible,
        fixed: layerText.fixed ?? config.fixed,
        text,
        estimatedTokens: estimateChineseTokens(text),
      }),
    );
  }

  const effectiveState = evaluateEffectiveState(
    input.viewpointStateEvents,
    input.narrativeOrder,
    input.storyTimeKey ?? null,
    input.resolveTimeRelation,
  );
  const stateText = `视点人物即时状态（叙事位置 ${input.narrativeOrder}）：\n${formatEffectiveState(effectiveState)}`;
  segments.push(
    LayeredContextSegmentSchema.parse({
      segmentId: "layer-relation-state",
      layer: "relation-state",
      sourceLabel: "关系状态与称呼约束",
      priority: 95,
      indivisible: true,
      fixed: true,
      text: stateText,
      estimatedTokens: estimateChineseTokens(stateText),
    }),
  );

  if (input.addressConstraint !== undefined && input.addressConstraint !== null) {
    const addressResult = compileAddressContext(input.addressConstraint, "layer-address-constraints");
    segments.push(
      LayeredContextSegmentSchema.parse({
        ...addressResult.segment,
        layer: "relation-state",
        fixed: true,
      }),
    );
  }

  return segments;
}

/**
 * 七层装配先按固定段不可裁与预算原子剔除，再把纳入顺序交给 assembleContextSnapshot，
 * 使预览与真实发送段顺序完全一致；固定段包括角色卡、知识边界与关系状态。
 */
export function assembleSevenLayerContext(
  input: AssembleSevenLayerContextInput,
): LayeredContextSnapshot {
  const layeredSegments = buildLayeredSegments(input);
  const assembleInput: AssembleContextInput = {
    snapshotId: input.snapshotId,
    modelId: input.modelId,
    tokenBudget: input.tokenBudget,
    reservedOutputTokens: input.reservedOutputTokens,
    segments: layeredSegments.map((segment) => ({
      ...segment,
      indivisible: segment.indivisible || segment.fixed,
    })),
  };
  const snapshot = assembleContextSnapshot(assembleInput);
  const includedIds = new Set(snapshot.includedSegments.map((segment) => segment.segmentId));
  const included: LayeredContextSegment[] = [];
  const excluded: LayeredContextSegment[] = [];
  for (const segment of layeredSegments) {
    (includedIds.has(segment.segmentId) ? included : excluded).push(segment);
  }
  const includedOrder = new Map(
    snapshot.includedSegments.map((segment, index) => [segment.segmentId, index]),
  );
  const excludedOrder = new Map(
    snapshot.excludedSegmentIds.map((segmentId, index) => [segmentId, index]),
  );
  included.sort(
    (first, second) => (includedOrder.get(first.segmentId) ?? 0) - (includedOrder.get(second.segmentId) ?? 0),
  );
  excluded.sort(
    (first, second) => (excludedOrder.get(first.segmentId) ?? 0) - (excludedOrder.get(second.segmentId) ?? 0),
  );

  return LayeredContextSnapshotSchema.parse({
    ...snapshot,
    layers: DEFAULT_CONTEXT_LAYERS.map((config) => config.layer),
    layeredSegments: included,
    layeredExcludedSegments: excluded,
  });
}
