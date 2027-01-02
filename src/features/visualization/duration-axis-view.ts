import { detectStoryTimeAnchorCycles } from './story-time-evaluation';
import { compareTimelineAxes } from '../../core/outline/timeline';
import type { DualAxisComparison, TimelineAxisContext, TimelineEvent } from '../../core/outline/timeline';
import type { ScriptDurationResult } from '../../core/manuscript/screenplay-duration';
import { createDerivationCache } from './derivation-cache';

export interface DurationAxisSceneRow {
  sceneId: string;
  episodeId: string | null;
  seconds: number;
  minutes: number;
  pages: number;
  narrativeRank: number | null;
  storyTimeRank: number | null;
  isFlashback: boolean | null;
  axisRelation: string | null;
  /** 时长数据与时间线事件按 sceneId 匹配；未匹配时只显示时长。 */
  eventId: string | null;
}

export interface DurationAxisView {
  comparison: DualAxisComparison;
  rows: DurationAxisSceneRow[];
  totalSeconds: number;
  totalMinutes: number;
  totalPages: number;
  matchedSceneIds: string[];
  unmatchedSceneIds: string[];
  undatedSceneIds: string[];
  flashbackSeconds: number;
  anchorCycles: ReturnType<typeof detectStoryTimeAnchorCycles>["cycles"];
}

export interface DurationAxisViewInput {
  duration: ScriptDurationResult;
  timelineEvents: readonly TimelineEvent[];
  axisContext: TimelineAxisContext;
  /** 集 ID 与叙事顺序的映射；缺省时按场景在 duration.sceneResults 中的顺序排列。 */
  episodeOrderById?: ReadonlyMap<string, number>;
}

function formatMinutes(totalSeconds: number): number {
  return totalSeconds / 60;
}

/** 只读组装时长汇总与叙事/故事时间双轴对照；不写回正文真源，也不修改传入的时长结果。 */
export const buildDurationAxisView = createDerivationCache(
  (input: DurationAxisViewInput): DurationAxisView => {
  const { duration, timelineEvents, axisContext, episodeOrderById } = input;
  const cycleReport = detectStoryTimeAnchorCycles({
    storyTimeKeysById: new Map(
      timelineEvents
        .filter((event) => event.storyTimeKey !== null)
        .map((event) => [event.eventId, event.storyTimeKey!]),
    ),
    anchorTicksById: axisContext.anchorTicksById,
  });
  const comparison = compareTimelineAxes(timelineEvents, axisContext);
  const entryBySceneId = new Map<string, (typeof comparison.entries)[number]>();
  for (const entry of comparison.entries) {
    if (entry.event.nodeId !== null) {
      entryBySceneId.set(entry.event.nodeId, entry);
    }
    entryBySceneId.set(entry.event.eventId, entry);
  }

  const episodeIdBySceneId = new Map<string, string>();
  for (const episode of duration.episodeResults) {
    for (const scene of episode.sceneResults) {
      episodeIdBySceneId.set(scene.sceneId, episode.episodeId);
    }
  }

  const orderedSceneResults = [...duration.sceneResults].sort((left, right) => {
    const leftEpisode = episodeIdBySceneId.get(left.sceneId) ?? null;
    const rightEpisode = episodeIdBySceneId.get(right.sceneId) ?? null;
    const leftOrder = leftEpisode === null ? -1 : (episodeOrderById?.get(leftEpisode) ?? 0);
    const rightOrder = rightEpisode === null ? -1 : (episodeOrderById?.get(rightEpisode) ?? 0);
    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }
    const leftEntry = entryBySceneId.get(left.sceneId);
    const rightEntry = entryBySceneId.get(right.sceneId);
    if (leftEntry && rightEntry && leftEntry.narrativeRank !== rightEntry.narrativeRank) {
      return leftEntry.narrativeRank - rightEntry.narrativeRank;
    }
    return left.sceneId.localeCompare(right.sceneId);
  });

  const rows: DurationAxisSceneRow[] = orderedSceneResults.map((scene) => {
    const entry = entryBySceneId.get(scene.sceneId) ?? null;
    return {
      sceneId: scene.sceneId,
      episodeId: episodeIdBySceneId.get(scene.sceneId) ?? null,
      seconds: scene.seconds,
      minutes: scene.minutes,
      pages: scene.pages,
      narrativeRank: entry?.narrativeRank ?? null,
      storyTimeRank: entry?.storyTimeRank ?? null,
      isFlashback: entry?.isFlashback ?? null,
      axisRelation: entry?.axisRelation ?? null,
      eventId: entry?.event.eventId ?? null,
    };
  });

  const matchedSceneIds = rows
    .filter((row) => row.narrativeRank !== null)
    .map((row) => row.sceneId);
  const unmatchedSceneIds = rows
    .filter((row) => row.narrativeRank === null)
    .map((row) => row.sceneId);
  const undatedSceneIds = rows
    .filter((row) => row.storyTimeRank === null)
    .map((row) => row.sceneId);
  const flashbackSeconds = rows.reduce(
    (sum, row) => sum + (row.isFlashback === true ? row.seconds : 0),
    0,
  );

  return {
    comparison,
    rows,
    totalSeconds: duration.seconds,
    totalMinutes: formatMinutes(duration.seconds),
    totalPages: duration.pages,
    matchedSceneIds,
    unmatchedSceneIds,
    undatedSceneIds,
    flashbackSeconds,
    anchorCycles: cycleReport.cycles,
  };
  },
);
