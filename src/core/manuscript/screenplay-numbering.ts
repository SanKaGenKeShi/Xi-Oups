import { getLineElementById, type FormatPreset } from "./format-preset";

export interface NumberedScene {
  sceneId: string;
  headingLine: string;
  sequence: number;
  scene: number;
  label: string;
  /** 同一场次编号下的第几场，按预设 numbering.targetElementId 计数。 */
  numberedIndex: number;
}

export interface SceneHeadingIssue {
  sceneId: string;
  headingLine: string;
  missingParts: Array<"interiorExterior" | "location" | "time">;
  message: string;
}

export interface DuplicateLocationNotice {
  sceneId: string;
  location: string;
  similarToSceneIds: string[];
  message: string;
}

export interface ScreenplayNumberingReport {
  numberedScenes: NumberedScene[];
  headingIssues: SceneHeadingIssue[];
  duplicateLocations: DuplicateLocationNotice[];
  renumberedLines: string[];
}

export interface SceneHeadingInput {
  sceneId: string;
  text: string;
}

export interface SceneHeadingValidationResult {
  issues: SceneHeadingIssue[];
  duplicateLocations: DuplicateLocationNotice[];
}

const INTERIOR_EXTERIOR_PATTERN = /(?:内景|外景|内外景|INT\.?|EXT\.?|INT\/EXT\.?|I\/E)/;
const TIME_OF_DAY_PATTERN = /(?:日|夜|晨|黄昏|傍晚|清晨|午后|半夜|凌晨|白天|深夜|雨|雪|晴|DAY|NIGHT|MORNING|EVENING|DAWN|DUSK|AFTERNOON|MIDNIGHT)(?=$|[\s·・\-—\/|｜）)])/i;
const HEADING_SEPARATOR_PATTERN = /[\s·・\-—\/|｜]+/;
const EXISTING_NUMBER_PREFIX_PATTERN = /^(?:第[零一二三四五六七八九十百千0-9]+[幕场折]\s*|场次\s*[0-9零一二三四五六七八九十百千]+\s*(?:\/\s*镜\s*[0-9零一二三四五六七八九十百千]+\s*)?|镜号\s*[0-9零一二三四五六七八九十百千]+\s*|\d+(?:\.\d+)*\s+)/;
const NUMBER_TOKEN_PATTERN = /\{sequence\}|\{scene\}|\{number\}/g;

/**
 * 编号与规范只从 preset 取规则：编号目标元素与模板决定编号归属，预设的分布决定幕/场次递增边界。
 */
function isNumberingTarget(preset: FormatPreset, line: string): boolean {
  const numberingElement = getLineElementById(preset, preset.numbering.targetElementId);
  if (numberingElement === undefined) {
    return false;
  }
  const rule = numberingElement.recognitionRule;
  const trimmedLine = line.trim();
  if (rule.prefix !== undefined && trimmedLine.startsWith(rule.prefix)) {
    return true;
  }
  if (rule.regex !== undefined && new RegExp(rule.regex, "u").test(trimmedLine)) {
    return true;
  }
  const strippedLine = stripExistingNumber(trimmedLine);
  if (strippedLine !== trimmedLine) {
    if (rule.prefix !== undefined && strippedLine.startsWith(rule.prefix)) {
      return true;
    }
    if (rule.regex !== undefined && new RegExp(rule.regex, "u").test(strippedLine)) {
      return true;
    }
  }
  return false;
}

function isSequenceBoundary(preset: FormatPreset, line: string): boolean {
  const trimmedLine = line.trim();
  if (preset.numbering.targetElementId === "sceneHeading") {
    return false;
  }
  return /^第[零一二三四五六七八九十百千0-9]+[幕]/i.test(trimmedLine);
}

function formatNumberTemplate(template: string, sequence: number, scene: number, numberedIndex: number): string {
  return template.replace(NUMBER_TOKEN_PATTERN, (token) => {
    if (token === "{sequence}") {
      return String(sequence);
    }
    if (token === "{scene}") {
      return String(scene);
    }
    return String(numberedIndex);
  });
}

function stripExistingNumber(line: string): string {
  return line.trim().replace(EXISTING_NUMBER_PREFIX_PATTERN, "").trim();
}

function extractLocation(headingLine: string): string {
  const withoutNumber = stripExistingNumber(headingLine.replace(/^[\d.]+(?:\.\d+)*\s+/, ""));
  const parts = withoutNumber
    .replace(INTERIOR_EXTERIOR_PATTERN, "")
    .split(HEADING_SEPARATOR_PATTERN)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !TIME_OF_DAY_PATTERN.test(part));
  return parts.join("·");
}

function isSuspiciouslySimilarLocation(left: string, right: string): boolean {
  if (left === right) {
    return true;
  }
  const shorterLength = Math.min(left.length, right.length);
  if (shorterLength < 2) {
    return false;
  }
  const sharedPrefixLength = ((): number => {
    let index = 0;
    while (index < shorterLength && left[index] === right[index]) {
      index += 1;
    }
    return index;
  })();
  return sharedPrefixLength >= Math.max(2, Math.ceil(shorterLength * 0.7));
}

export function numberScreenplayScenes(
  lines: string[],
  preset: FormatPreset,
  sceneIds?: string[],
): ScreenplayNumberingReport {
  const numberedScenes: NumberedScene[] = [];
  const renumberedLines = [...lines];
  let sequence = preset.numbering.startAt;
  let scene = preset.numbering.startAt;
  let numberedIndex = preset.numbering.startAt;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const numberingTargetMatched = isNumberingTarget(preset, line);
    const sequenceBoundaryMatched = numberingTargetMatched && isSequenceBoundary(preset, line);
    if (sequenceBoundaryMatched) {
      sequence += 1;
      scene = preset.numbering.startAt;
      numberedIndex = preset.numbering.startAt;
    }
    if (!numberingTargetMatched) {
      continue;
    }

    const label = formatNumberTemplate(
      preset.numbering.formatTemplate,
      sequence,
      scene,
      numberedIndex,
    );
    const headingBody = stripExistingNumber(line);
    const numberedHeading = preset.numbering.autoNumber
      ? `${label} ${headingBody}`.trim()
      : line;
    if (preset.numbering.autoNumber) {
      renumberedLines[lineIndex] = numberedHeading;
    }
    numberedScenes.push({
      sceneId: sceneIds?.[lineIndex] ?? `scene-${numberedScenes.length + 1}`,
      headingLine: numberedHeading,
      sequence,
      scene,
      label,
      numberedIndex,
    });
    scene += 1;
    numberedIndex += 1;
  }

  const headingValidation = validateSceneHeadings(
    numberedScenes.map((item) => ({ sceneId: item.sceneId, text: item.headingLine })),
  );
  return {
    numberedScenes,
    headingIssues: headingValidation.issues,
    duplicateLocations: headingValidation.duplicateLocations,
    renumberedLines,
  };
}

/**
 * 三要素来自预设的场景标题识别规则：若预设用「内景/外景」则要求内外景，否则按预设已有的识别维度判定。
 */
export function validateSceneHeadings(
  scenes: SceneHeadingInput[],
  preset?: FormatPreset,
): SceneHeadingValidationResult {
  const headingElement = preset === undefined
    ? undefined
    : getLineElementById(preset, preset.numbering.targetElementId === "sceneHeading" ? "sceneHeading" : "sceneHeading");
  const headingPattern = headingElement?.recognitionRule.regex ?? "";
  const expectsInteriorExterior = /内景|外景|INT|EXT/i.test(headingPattern);
  const expectsTime = !/^(?:镜号|SHOT)/i.test(headingPattern);

  const issues: SceneHeadingIssue[] = [];
  const locationByScene: Array<{ sceneId: string; location: string }> = [];

  for (const scene of scenes) {
    const trimmedHeading = scene.text.trim();
    const missingParts: SceneHeadingIssue["missingParts"] = [];

    if (expectsInteriorExterior && !INTERIOR_EXTERIOR_PATTERN.test(trimmedHeading)) {
      missingParts.push("interiorExterior");
    }

    const location = extractLocation(stripExistingNumber(trimmedHeading));
    if (location.length === 0) {
      missingParts.push("location");
    } else {
      locationByScene.push({ sceneId: scene.sceneId, location });
    }

    if (expectsTime && !TIME_OF_DAY_PATTERN.test(trimmedHeading)) {
      missingParts.push("time");
    }

    if (missingParts.length > 0) {
      issues.push({
        sceneId: scene.sceneId,
        headingLine: scene.text,
        missingParts,
        message: `场景标题缺少 ${missingParts.join("、")}：${scene.text}`,
      });
    }
  }

  const duplicateLocations: DuplicateLocationNotice[] = [];
  for (let sceneIndex = 0; sceneIndex < locationByScene.length; sceneIndex += 1) {
    const current = locationByScene[sceneIndex];
    const similarToSceneIds = locationByScene
      .slice(0, sceneIndex)
      .filter((previous) => isSuspiciouslySimilarLocation(previous.location, current.location))
      .map((previous) => previous.sceneId);
    if (similarToSceneIds.length > 0) {
      duplicateLocations.push({
        sceneId: current.sceneId,
        location: current.location,
        similarToSceneIds,
        message: `疑似同名地点「${current.location}」与 ${similarToSceneIds.join("、")} 重复`,
      });
    }
  }

  return { issues, duplicateLocations };
}

export function renumberScreenplayScenes(
  lines: string[],
  preset: FormatPreset,
  sceneIds?: string[],
): string[] {
  return numberScreenplayScenes(lines, preset, sceneIds).renumberedLines;
}
