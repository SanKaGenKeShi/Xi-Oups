import type { StateEventStream } from '../../core/character/state-event-stream';
import type { SceneCard } from '../../core/outline/scene-card';
import type { StoryTimeKey } from '../../core/storytime/story-time-key';
import type { ResolvedTick } from '../../core/storytime/story-time-key';
import type { StructureNode } from '../../core/workspace/project-model';
import type { DualAxisTimelineProps } from './dual-axis-timeline';
import {
  buildStoryTimeTimeline,
  type StoryTimeConflict,
  type StoryTimeSourceInput,
  type StoryTimeSourceOptions,
  type StoryTimeTimelineSource,
} from './story-time-source';

export interface StoryTimeAdapterInput {
  structureNodes: readonly StructureNode[];
  sceneCards?: readonly SceneCard[];
  stateEvents?: StateEventStream;
  storyTimeKeysById?: ReadonlyMap<string, StoryTimeKey>;
  anchorTicksById?: ReadonlyMap<string, ResolvedTick>;
  actLabels?: ReadonlyMap<string, string>;
  sequenceLabels?: ReadonlyMap<string, string>;
}

export interface StoryTimeAdapterOptions extends StoryTimeSourceOptions {
  sidebarWidth?: number;
  onPageChange?: (page: { actId: string | null; sequenceId: string | null }) => void;
  onEventSelect?: (eventId: string) => void;
}

export interface DualAxisTimelinePreparedProps extends DualAxisTimelineProps {
  timelineData: StoryTimeTimelineSource["timelineData"];
  source: StoryTimeTimelineSource;
  conflictEvents: StoryTimeConflict[];
}

export function createStoryTimeSourceInput(input: StoryTimeAdapterInput): StoryTimeSourceInput {
  return {
    structureNodes: input.structureNodes,
    sceneCards: input.sceneCards,
    stateEvents: input.stateEvents,
    storyTimeKeysById: input.storyTimeKeysById,
    anchorTicksById: input.anchorTicksById,
    actLabels: input.actLabels,
    sequenceLabels: input.sequenceLabels,
  };
}

/** DualAxisTimeline 只读事件与分页目录；冲突仍随 source 返回，由调用方决定如何呈现。 */
export function toDualAxisTimelineProps(
  source: StoryTimeTimelineSource,
  options: StoryTimeAdapterOptions = {},
): DualAxisTimelinePreparedProps {
  return {
    events: source.events,
    storyTimeKeysById: source.storyTimeEvaluationInput.storyTimeKeysById,
    anchorTicksById: source.anchorTicksById,
    paginationEntries: source.paginationEntries,
    timelineData: source.timelineData,
    actId: options.actId ?? null,
    sequenceId: options.sequenceId ?? null,
    sidebarWidth: options.sidebarWidth,
    onPageChange: options.onPageChange,
    onEventSelect: options.onEventSelect,
    source,
    conflictEvents: source.conflicts,
  };
}

export function buildDualAxisTimelineProps(
  input: StoryTimeAdapterInput,
  options: StoryTimeAdapterOptions = {},
): DualAxisTimelinePreparedProps {
  const source = buildStoryTimeTimeline(createStoryTimeSourceInput(input), {
    actId: options.actId,
    sequenceId: options.sequenceId,
    maxEvents: options.maxEvents,
  });
  return toDualAxisTimelineProps(source, options);
}
