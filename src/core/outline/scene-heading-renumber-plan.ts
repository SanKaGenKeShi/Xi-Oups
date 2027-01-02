import {
  findDuplicateLocationsInNumberedScenes,
  getLineElementById,
  numberScreenplayScenes,
  type FormatPreset,
  type LocatedDuplicateNotice,
  type SceneHeadingInput,
} from '../manuscript';

export interface SceneHeadingRenumberInput {
  readonly scenes: readonly SceneHeadingInput[];
  readonly preset: FormatPreset;
  readonly locationAliasBySceneId?: Readonly<Record<string, string>>;
}

export interface SceneHeadingRenumberChange {
  readonly sceneId: string;
  readonly lineIndex: number;
  readonly before: string;
  readonly after: string;
  readonly reason: 'renumber' | 'location-disambiguation';
}

export interface SceneHeadingRenumberPlan {
  readonly lines: string[];
  readonly changes: SceneHeadingRenumberChange[];
  readonly duplicateNotices: readonly LocatedDuplicateNotice[];
  readonly resolvedLocationBySceneId: Readonly<Record<string, string>>;
  readonly needsConfirmation: boolean;
}

const INTERIOR_EXTERIOR_PATTERN = /(?:内景|外景|内外景|INT\.?|EXT\.?|INT\/EXT\.?|I\/E)/;
const TIME_OF_DAY_PATTERN = /(?:日|夜|晨|黄昏|傍晚|清晨|午后|半夜|凌晨|白天|深夜|雨|雪|晴|DAY|NIGHT|MORNING|EVENING|DAWN|DUSK|AFTERNOON|MIDNIGHT)(?=$|[\s·・\-—\/|｜）)])/i;
const HEADING_SEPARATOR_PATTERN = /[\s·・\-—\/|｜]+/;
const EXISTING_NUMBER_PREFIX_PATTERN = /^(?:第[零一二三四五六七八九十百千0-9]+[幕场折]\s*|场次\s*[0-9零一二三四五六七八九十百千]+\s*(?:\/\s*镜\s*[0-9零一二三四五六七八九十百千]+\s*)?|镜号\s*[0-9零一二三四五六七八九十百千]+\s*|\d+(?:\.\d+)*\s+)/;

/** 与格式预设的场景标题识别规则对齐，剥除内外景、时间词与既有场次编号后取地点。 */
export function extractSceneHeadingLocation(
  headingLine: string,
  preset: FormatPreset,
): string {
  const headingElement = getLineElementById(preset, 'sceneHeading');
  const rule = headingElement?.recognitionRule;
  const strippedNumber = headingLine
    .trim()
    .replace(/^[\d.]+(?:\.\d+)*\s+/, '')
    .replace(EXISTING_NUMBER_PREFIX_PATTERN, '')
    .trim();

  if (rule?.matchesScenePathHint && strippedNumber.includes('/')) {
    const segments = strippedNumber
      .split('/')
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0);
    const leaf = segments[segments.length - 1] ?? '';
    return leaf.replace(/\.[^.]+$/, '').trim();
  }

  const parts = strippedNumber
    .replace(INTERIOR_EXTERIOR_PATTERN, '')
    .split(HEADING_SEPARATOR_PATTERN)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !TIME_OF_DAY_PATTERN.test(part));
  return parts.join('·');
}

function replaceLocationInHeading(
  heading: string,
  originalLocation: string,
  nextLocation: string,
): string {
  const index = heading.indexOf(originalLocation);
  if (index === -1) {
    return heading;
  }
  return `${heading.slice(0, index)}${nextLocation}${heading.slice(index + originalLocation.length)}`;
}

/**
 * 全项目一键重排只产纯计划：按格式预设重排场次编号，并对同名或一字之差地点追加
 * 场景序号消歧，绝不直接改写正文真源；交上层确认后才落盘并先留快照。
 */
export function buildSceneHeadingRenumberPlan(
  input: SceneHeadingRenumberInput,
): SceneHeadingRenumberPlan {
  const lines = input.scenes.map((scene) => scene.text);
  const numberingReport = numberScreenplayScenes(lines, input.preset, input.scenes.map((scene) => scene.sceneId));
  const workingLines = [...numberingReport.renumberedLines];
  const duplicateNotices = findDuplicateLocationsInNumberedScenes(numberingReport.numberedScenes, input.preset);
  const resolvedLocationBySceneId: Record<string, string> = {};
  const changes: Array<{
    sceneId: string;
    lineIndex: number;
    before: string;
    after: string;
    reason: 'renumber' | 'location-disambiguation';
  }> = [];

  for (const [lineIndex, numberedScene] of numberingReport.numberedScenes.entries()) {
    const before = lines[lineIndex] ?? numberedScene.headingLine;
    const after = workingLines[lineIndex] ?? numberedScene.headingLine;
    const reason = after === before ? null : 'renumber';
    if (reason !== null) {
      changes.push({ sceneId: numberedScene.sceneId, lineIndex, before, after, reason });
    }
  }

  for (const [sceneId, alias] of Object.entries(input.locationAliasBySceneId ?? {})) {
    const targetIndex = numberingReport.numberedScenes.findIndex((scene) => scene.sceneId === sceneId);
    if (targetIndex === -1 || alias.trim().length === 0) {
      continue;
    }
    const currentLine = workingLines[targetIndex];
    const originalLocation = extractSceneHeadingLocation(currentLine, input.preset);
    if (originalLocation.length === 0 || originalLocation === alias.trim()) {
      continue;
    }
    const nextLine = replaceLocationInHeading(currentLine, originalLocation, alias.trim());
    if (nextLine === currentLine) {
      continue;
    }
    workingLines[targetIndex] = nextLine;
    resolvedLocationBySceneId[sceneId] = alias.trim();
    const before = changes.find((change) => change.lineIndex === targetIndex)?.before ?? lines[targetIndex];
    const existing = changes.find((change) => change.lineIndex === targetIndex);
    if (existing !== undefined) {
      existing.after = nextLine;
      existing.reason = 'location-disambiguation';
    } else {
      changes.push({
        sceneId,
        lineIndex: targetIndex,
        before,
        after: nextLine,
        reason: 'location-disambiguation',
      });
    }
  }

  const duplicateSceneIds = new Set<string>();
  for (const notice of duplicateNotices) {
    duplicateSceneIds.add(notice.sceneId);
    for (const similarSceneId of notice.similarToSceneIds) {
      duplicateSceneIds.add(similarSceneId);
    }
  }

  return {
    lines: workingLines,
    changes,
    duplicateNotices,
    resolvedLocationBySceneId,
    needsConfirmation: duplicateSceneIds.size > 0 || changes.length > 0,
  };
}
