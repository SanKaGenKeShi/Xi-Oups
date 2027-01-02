import {
  detectAnchorCycles,
  resolveStoryTimeKey,
  type AnchorCycle,
  type ResolvedTick,
  type StoryTimeAnchorNode,
  type StoryTimeKey,
} from '../../core/storytime/story-time-key';
import type { StateEventStream } from '../../core/character/state-event-stream';
import type { SceneCard } from '../../core/outline/scene-card';
import type { StoryTimeReference, StructureNode } from '../../core/workspace/project-model';
import { isInlineStoryTimeKey } from '../../core/workspace/project-model';
import { createDerivationCache } from './derivation-cache';

export interface StoryTimeEvaluationInput {
  structureNodes?: readonly StructureNode[];
  sceneCards?: readonly SceneCard[];
  stateEvents?: StateEventStream;
  storyTimeKeysById?: ReadonlyMap<string, StoryTimeKey>;
  anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
}

export interface StoryTimeEvaluation {
  resolved: ResolvedTick | null;
  precision: StoryTimeKey["precision"] | null;
  narrativeOrderFallback: number | null;
  anchorCycleEventIds: string[];
  unresolvedAnchorEventId: string | null;
}

export interface StoryTimeCycleReport {
  cycles: AnchorCycle[];
  cyclicEventIds: Set<string>;
}

/** 故事时间统一求值入口：结构树、场景卡与状态事件流共用锚点环检测与叙事顺序回退语义。 */
export function evaluateStoryTimeKey(
  key: StoryTimeKey | null | undefined,
  evaluationInput: StoryTimeEvaluationInput = {},
): StoryTimeEvaluation {
  const empty: StoryTimeEvaluation = {
    resolved: null,
    precision: null,
    narrativeOrderFallback: null,
    anchorCycleEventIds: [],
    unresolvedAnchorEventId: null,
  };
  if (!key) {
    return empty;
  }
  const anchorTicksById = evaluationInput.anchorTicksById ?? new Map();
  if (key.anchor === null) {
    return {
      ...empty,
      resolved: resolveStoryTimeKey(key, anchorTicksById),
      precision: key.precision,
      narrativeOrderFallback: key.narrativeOrderFallback,
    };
  }
  const cycleEventIds = detectStoryTimeAnchorCycles({ ...evaluationInput, structureNodes: [] }).cyclicEventIds;
  if (cycleEventIds.has(key.anchor.anchorEventId)) {
    return {
      ...empty,
      precision: key.precision,
      anchorCycleEventIds: [...cycleEventIds].sort(),
    };
  }
  const resolved = resolveStoryTimeKey(key, anchorTicksById);
  return {
    ...empty,
    resolved,
    precision: key.precision,
    unresolvedAnchorEventId: resolved === null ? key.anchor.anchorEventId : null,
  };
}

export function evaluateStoryTimeReference(
  reference: StoryTimeReference | null | undefined,
  evaluationInput: StoryTimeEvaluationInput = {},
): StoryTimeEvaluation {
  if (reference === null || reference === undefined) {
    return {
      resolved: null,
      precision: null,
      narrativeOrderFallback: null,
      anchorCycleEventIds: [],
      unresolvedAnchorEventId: null,
    };
  }
  const key = isInlineStoryTimeKey(reference)
    ? reference
    : (evaluationInput.storyTimeKeysById?.get(reference) ?? null);
  return evaluateStoryTimeKey(key, evaluationInput);
}

/** 锚点环只标记参与环的事件，不篡改任何故事时间键；叙事顺序回退不伪造绝对刻度。 */
export const detectStoryTimeAnchorCycles = createDerivationCache(
  (evaluationInput: StoryTimeEvaluationInput = {}): StoryTimeCycleReport => {
    const cycles = detectAnchorCycles(collectAnchorNodes(evaluationInput));
    const cyclicEventIds = new Set<string>();
    for (const cycle of cycles) {
      for (const eventId of cycle.eventIds) {
        cyclicEventIds.add(eventId);
      }
    }
    return { cycles, cyclicEventIds };
  },
);

function collectAnchorNodes(
  evaluationInput: StoryTimeEvaluationInput,
): StoryTimeAnchorNode[] {
  const nodes = new Map<string, StoryTimeAnchorNode>();
  for (const [eventId, key] of evaluationInput.storyTimeKeysById ?? []) {
    nodes.set(eventId, { eventId, anchor: key.anchor });
  }
  for (const event of evaluationInput.stateEvents ?? []) {
    if (event.storyTimeKey?.anchor) {
      nodes.set(event.id, { eventId: event.id, anchor: event.storyTimeKey.anchor });
    }
  }
  for (const card of evaluationInput.sceneCards ?? []) {
    if (isInlineStoryTimeKey(card.storyTime) && card.storyTime.anchor !== null) {
      nodes.set(card.nodeId, { eventId: card.nodeId, anchor: card.storyTime.anchor });
    }
  }
  for (const node of evaluationInput.structureNodes ?? []) {
    if (isInlineStoryTimeKey(node.storyTimeKey) && node.storyTimeKey.anchor !== null) {
      nodes.set(node.nodeId, { eventId: node.nodeId, anchor: node.storyTimeKey.anchor });
    }
  }
  return [...nodes.values()];
}
