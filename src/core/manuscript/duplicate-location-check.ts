import { getLineElementById, type FormatPreset } from "./format-preset";
import type { DuplicateLocationNotice, NumberedScene, SceneHeadingInput } from "./screenplay-numbering";

export interface LocatedDuplicateNotice extends DuplicateLocationNotice {
  /** 场景标题在原始行数组中的下标，用于一键定位与跳转。 */
  lineIndex: number;
  headingLine: string;
  matchedLocation: string;
  reason: "exact" | "edit-distance-1";
}

export interface DuplicateLocationCheckResult {
  notices: LocatedDuplicateNotice[];
  locationBySceneId: Record<string, string>;
}

const INTERIOR_EXTERIOR_PATTERN = /(?:内景|外景|内外景|INT\.?|EXT\.?|INT\/EXT\.?|I\/E)/;
const TIME_OF_DAY_PATTERN = /(?:日|夜|晨|黄昏|傍晚|清晨|午后|半夜|凌晨|白天|深夜|雨|雪|晴|DAY|NIGHT|MORNING|EVENING|DAWN|DUSK|AFTERNOON|MIDNIGHT)(?=$|[\s·・\-—\/|｜）)])/i;
const HEADING_SEPARATOR_PATTERN = /[\s·・\-—\/|｜]+/;
const EXISTING_NUMBER_PREFIX_PATTERN = /^(?:第[零一二三四五六七八九十百千0-9]+[幕场折]\s*|场次\s*[0-9零一二三四五六七八九十百千]+\s*(?:\/\s*镜\s*[0-9零一二三四五六七八九十百千]+\s*)?|镜号\s*[0-9零一二三四五六七八九十百千]+\s*|\d+(?:\.\d+)*\s+)/;

/**
 * 地点提取只依赖预设的场景标题识别规则：预设用「内景/外景」或场景路径提示时剥除内外景与时间词，
 * 其余格式按分隔符取场景描述中的地点片段。
 */
function locationFromHeading(headingLine: string, preset: FormatPreset): string {
  const headingElement = getLineElementById(preset, "sceneHeading");
  const rule = headingElement?.recognitionRule;
  const strippedNumber = headingLine
    .trim()
    .replace(/^[\d.]+(?:\.\d+)*\s+/, "")
    .replace(EXISTING_NUMBER_PREFIX_PATTERN, "")
    .trim();

  if (rule?.matchesScenePathHint && strippedNumber.includes("/")) {
    const segments = strippedNumber
      .split("/")
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0);
    const leaf = segments[segments.length - 1] ?? "";
    return leaf.replace(/\.[^.]+$/, "").trim();
  }

  const parts = strippedNumber
    .replace(INTERIOR_EXTERIOR_PATTERN, "")
    .split(HEADING_SEPARATOR_PATTERN)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !TIME_OF_DAY_PATTERN.test(part));
  return parts.join("·");
}

/**
 * 编辑距离上限为 1：短地点「茶寮」「茶馆」只差一字也应提醒，
 * 但不允许把「茶馆」与完全无关的「长街」判成疑似同名。
 */
function levenshteinDistance(left: string, right: string): number {
  const previousRow = Array.from({ length: right.length + 1 }, (_, columnIndex) => columnIndex);
  const currentRow = new Array<number>(right.length + 1).fill(0);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    currentRow[0] = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      currentRow[rightIndex] = Math.min(
        previousRow[rightIndex] + 1,
        currentRow[rightIndex - 1] + 1,
        previousRow[rightIndex - 1] + substitutionCost,
      );
    }
    for (let rightIndex = 0; rightIndex <= right.length; rightIndex += 1) {
      previousRow[rightIndex] = currentRow[rightIndex];
    }
  }
  return previousRow[right.length];
}

function classifyLocationSimilarity(left: string, right: string): "exact" | "edit-distance-1" | null {
  if (left === right) {
    return "exact";
  }
  const shorterLength = Math.min(left.length, right.length);
  if (shorterLength < 2 || Math.abs(left.length - right.length) > 1) {
    return null;
  }
  return levenshteinDistance(left, right) === 1 ? "edit-distance-1" : null;
}

export function findDuplicateLocations(
  scenes: SceneHeadingInput[],
  preset: FormatPreset,
): DuplicateLocationCheckResult {
  const locationBySceneId: Record<string, string> = {};
  const history: Array<{ sceneId: string; location: string; lineIndex: number; headingLine: string }> = [];
  const notices: LocatedDuplicateNotice[] = [];

  for (let lineIndex = 0; lineIndex < scenes.length; lineIndex += 1) {
    const scene = scenes[lineIndex];
    const location = locationFromHeading(scene.text, preset);
    if (location.length === 0) {
      continue;
    }
    locationBySceneId[scene.sceneId] = location;

    for (const previous of history) {
      const similarity = classifyLocationSimilarity(previous.location, location);
      if (similarity === null) {
        continue;
      }
      notices.push({
        sceneId: scene.sceneId,
        location,
        similarToSceneIds: [previous.sceneId],
        message: `疑似同名地点「${location}」与「${previous.location}」（场景 ${previous.sceneId}）重复`,
        lineIndex,
        headingLine: scene.text,
        matchedLocation: previous.location,
        reason: similarity,
      });
      break;
    }
    history.push({ sceneId: scene.sceneId, location, lineIndex, headingLine: scene.text });
  }

  return { notices, locationBySceneId };
}

export function findDuplicateLocationsInNumberedScenes(
  numberedScenes: NumberedScene[],
  preset: FormatPreset,
): LocatedDuplicateNotice[] {
  const result = findDuplicateLocations(
    numberedScenes.map((scene) => ({ sceneId: scene.sceneId, text: scene.headingLine })),
    preset,
  );
  const lineIndexBySceneId = new Map<string, number>();
  for (let lineIndex = 0; lineIndex < numberedScenes.length; lineIndex += 1) {
    const scene = numberedScenes[lineIndex];
    lineIndexBySceneId.set(scene.sceneId, lineIndex + 1);
  }
  return result.notices.map((notice) => ({
    ...notice,
    lineIndex: lineIndexBySceneId.get(notice.sceneId) ?? notice.lineIndex,
  }));
}
