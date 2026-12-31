import type { FormatPreset } from "./format-preset";

export interface SceneDurationInput {
  sceneId: string;
  lines: string[];
}

export interface EpisodeDurationInput {
  episodeId: string;
  scenes: SceneDurationInput[];
}

export interface LineDurationBreakdown {
  lineIndex: number;
  elementId: string;
  seconds: number;
}

export interface SceneDurationResult {
  sceneId: string;
  seconds: number;
  minutes: number;
  pages: number;
  classifiedLines: number;
  lineBreakdowns: LineDurationBreakdown[];
}

export interface EpisodeDurationResult {
  episodeId: string;
  seconds: number;
  minutes: number;
  pages: number;
  sceneResults: SceneDurationResult[];
}

export interface ScriptDurationResult {
  seconds: number;
  minutes: number;
  pages: number;
  sceneResults: SceneDurationResult[];
  episodeResults: EpisodeDurationResult[];
}

export interface DurationConversionOptions {
  /** 一页剧本对应的秒数；影视惯用 60 秒/页，可由调用方按预设或制片口径传入。 */
  secondsPerPage?: number;
  /** 行元素分类器；缺省时每行按「动作」或首个配置元素计费。 */
  classifyLine?: (line: string, previousElementId: string | null) => string;
}

export interface SceneTextInput {
  sceneId: string;
  text: string;
}

const DEFAULT_SECONDS_PER_PAGE = 60;
const DEFAULT_FALLBACK_ELEMENT_ID = "action";

function elementSecondsForLine(
  line: string,
  elementId: string,
  preset: FormatPreset,
): number {
  const durationRule = preset.duration[elementId];
  if (durationRule === undefined || durationRule.seconds <= 0) {
    return 0;
  }
  const trimmedLength = line.trim().length;
  if (trimmedLength === 0) {
    return 0;
  }
  return durationRule.unit === "secondsPerLine"
    ? durationRule.seconds
    : trimmedLength * durationRule.seconds;
}

function resolveElementId(
  line: string,
  previousElementId: string | null,
  preset: FormatPreset,
  classifyLine: DurationConversionOptions["classifyLine"],
): string {
  if (classifyLine !== undefined) {
    return classifyLine(line, previousElementId);
  }
  if (preset.duration[DEFAULT_FALLBACK_ELEMENT_ID] !== undefined) {
    return DEFAULT_FALLBACK_ELEMENT_ID;
  }
  return Object.keys(preset.duration)[0] ?? "";
}

/**
 * 空场景与未配置时长的行元素都计 0 秒，保证估算只反映预设中声明的换算系数。
 */
export function calculateSceneDuration(
  scene: SceneDurationInput,
  preset: FormatPreset,
  options: DurationConversionOptions = {},
): SceneDurationResult {
  const lineBreakdowns: LineDurationBreakdown[] = [];
  let previousElementId: string | null = null;
  let totalSeconds = 0;

  for (let lineIndex = 0; lineIndex < scene.lines.length; lineIndex += 1) {
    const line = scene.lines[lineIndex];
    const elementId = resolveElementId(line, previousElementId, preset, options.classifyLine);
    const seconds = elementSecondsForLine(line, elementId, preset);
    lineBreakdowns.push({ lineIndex, elementId, seconds });
    totalSeconds += seconds;
    if (line.trim().length > 0) {
      previousElementId = elementId;
    }
  }

  const secondsPerPage = options.secondsPerPage ?? DEFAULT_SECONDS_PER_PAGE;
  return {
    sceneId: scene.sceneId,
    seconds: totalSeconds,
    minutes: totalSeconds / 60,
    pages: totalSeconds / secondsPerPage,
    classifiedLines: lineBreakdowns.filter((item) => item.seconds > 0).length,
    lineBreakdowns,
  };
}

export function calculateScriptDuration(
  scenes: SceneTextInput[],
  preset: FormatPreset,
  options: DurationConversionOptions = {},
): ScriptDurationResult {
  const sceneResults = scenes.map((scene) =>
    calculateSceneDuration(
      { sceneId: scene.sceneId, lines: scene.text.split(/\r\n|\r|\n/) },
      preset,
      options,
    ),
  );
  const totalSeconds = sceneResults.reduce((sum, scene) => sum + scene.seconds, 0);
  const secondsPerPage = options.secondsPerPage ?? DEFAULT_SECONDS_PER_PAGE;
  return {
    seconds: totalSeconds,
    minutes: totalSeconds / 60,
    pages: totalSeconds / secondsPerPage,
    sceneResults,
    episodeResults: [],
  };
}

export function calculateEpisodeDuration(
  episode: EpisodeDurationInput,
  preset: FormatPreset,
  options: DurationConversionOptions = {},
): EpisodeDurationResult {
  const sceneResults = episode.scenes.map((scene) =>
    calculateSceneDuration(scene, preset, options),
  );
  const totalSeconds = sceneResults.reduce((sum, scene) => sum + scene.seconds, 0);
  const secondsPerPage = options.secondsPerPage ?? DEFAULT_SECONDS_PER_PAGE;
  return {
    episodeId: episode.episodeId,
    seconds: totalSeconds,
    minutes: totalSeconds / 60,
    pages: totalSeconds / secondsPerPage,
    sceneResults,
  };
}

export function calculateFullScriptDuration(
  episodes: EpisodeDurationInput[],
  preset: FormatPreset,
  options: DurationConversionOptions = {},
): ScriptDurationResult {
  const episodeResults = episodes.map((episode) =>
    calculateEpisodeDuration(episode, preset, options),
  );
  const sceneResults = episodeResults.flatMap((episode) => episode.sceneResults);
  const totalSeconds = episodeResults.reduce((sum, episode) => sum + episode.seconds, 0);
  const secondsPerPage = options.secondsPerPage ?? DEFAULT_SECONDS_PER_PAGE;
  return {
    seconds: totalSeconds,
    minutes: totalSeconds / 60,
    pages: totalSeconds / secondsPerPage,
    sceneResults,
    episodeResults,
  };
}
