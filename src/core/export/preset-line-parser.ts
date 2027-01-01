import { getLineElementById, type FormatPreset, type LineElement, type RecognitionRule } from "../manuscript/format-preset";
import type { ScreenplayLine } from "./fountain-exporter";

const CJK_PUNCTUATION_PATTERN = /[，。！？；：、（）【】《》“”‘’]/;
const PARENTHETICAL_PREFIX_PATTERN = /^\(.+\)$|^\（.+\）$/;
const SCENE_HEADING_PREFIX_PATTERN = /^(?:INT\.?|EXT\.?|INT\/EXT\.?|内景|外景|内外景|内|外|场景|场次|镜号|镜头|SCENE|第[零一二三四五六七八九十百千0-9]+[幕场])/i;

function matchesPattern(line: string, pattern: string): boolean {
  try {
    return new RegExp(pattern, "u").test(line);
  } catch {
    return false;
  }
}

function isAllUppercaseLatin(line: string): boolean {
  const latinLetters = line.match(/[A-Za-z]/g) ?? [];
  return latinLetters.length > 0 && latinLetters.every((letter) => letter === letter.toUpperCase());
}

function matchesShape(line: string, rule: RecognitionRule, lineElement: LineElement, scenePathHint?: string): boolean {
  const trimmed = line.trim();
  const matchesScenePath = rule.matchesScenePathHint && scenePathHint !== undefined && trimmed.includes(scenePathHint);

  if (rule.minLineLength !== undefined && trimmed.length < rule.minLineLength) {
    return false;
  }
  if (rule.maxLineLength !== undefined && trimmed.length > rule.maxLineLength) {
    return false;
  }
  if (rule.excludesTrailingColon && trimmed.endsWith(":")) {
    return false;
  }
  if (rule.excludesCjkPunctuation && CJK_PUNCTUATION_PATTERN.test(trimmed)) {
    return false;
  }
  if (rule.rejectsAllUppercaseLatin && isAllUppercaseLatin(trimmed)) {
    return false;
  }
  if (matchesScenePath) {
    return true;
  }
  if (rule.prefix !== undefined && !trimmed.startsWith(rule.prefix)) {
    return false;
  }
  if (rule.regex !== undefined && !matchesPattern(trimmed, rule.regex)) {
    return false;
  }
  if (lineElement.elementId === "parenthetical" && PARENTHETICAL_PREFIX_PATTERN.test(trimmed)) {
    return true;
  }
  return rule.prefix !== undefined || rule.regex !== undefined || lineElement.elementId === "action";
}

function matchesFollowing(
  followingLines: string[],
  rule: RecognitionRule,
  lineElement: LineElement,
  preset: FormatPreset,
): boolean {
  if (rule.requiresFollowingNonBlankLine) {
    const nextLine = followingLines[0];
    if (nextLine === undefined || nextLine.trim().length === 0) {
      return false;
    }
  }
  if (rule.requiresFollowingElementIds === undefined) {
    return true;
  }
  const nextNonBlankLine = followingLines.find((followingLine) => followingLine.trim().length > 0);
  if (nextNonBlankLine === undefined) {
    return false;
  }
  return rule.requiresFollowingElementIds.some((requiredElementId) => {
    const requiredElement = getLineElementById(preset, requiredElementId);
    if (requiredElement === undefined) {
      return false;
    }
    const requiredRule = requiredElement.recognitionRule;
    if (
      requiredRule.allowedPreviousElementIds !== undefined &&
      !requiredRule.allowedPreviousElementIds.includes(lineElement.elementId)
    ) {
      return false;
    }
    return matchesShape(nextNonBlankLine, requiredRule, requiredElement, undefined) || (requiredElement.elementId === "dialogue" && !SCENE_HEADING_PREFIX_PATTERN.test(nextNonBlankLine.trim()));
  });
}

function scoreCandidate(line: string, lineElement: LineElement, previousElementId: string | null): number {
  let score = 0;
  const trimmed = line.trim();
  const rule = lineElement.recognitionRule;
  if (
    SCENE_HEADING_PREFIX_PATTERN.test(trimmed) &&
    lineElement.elementId === "sceneHeading" &&
    !/^(?:镜号|镜头|SHOT)/i.test(trimmed)
  ) {
    score += 4;
  }
  if (rule.requiresFollowingElementIds !== undefined) {
    score += 3;
  }
  if (
    lineElement.elementId === "character" &&
    /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(trimmed) &&
    !/[A-Za-z]/.test(trimmed)
  ) {
    score += 4;
  }
  if (lineElement.elementId === "shotNumber" && /^镜号\s*\d|^SHOT\s+/i.test(trimmed)) {
    score += 5;
  }
  if (
    rule.allowedPreviousElementIds !== undefined &&
    previousElementId !== null &&
    rule.allowedPreviousElementIds.includes(previousElementId)
  ) {
    score += 2;
  }
  if (rule.prefix !== undefined || rule.regex !== undefined || lineElement.elementId === "action") {
    score += 1;
  }
  return score;
}

export function parsePresetScreenplayLines(
  lines: string[],
  preset: FormatPreset,
  scenePathHint?: string,
): ScreenplayLine[] {
  const results: ScreenplayLine[] = [];
  let previousNonBlankElementId: string | null = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const previousLineBlank = lineIndex === 0 || lines[lineIndex - 1].trim().length === 0;
    if (line.trim().length === 0) {
      results.push({ elementId: "blank", text: line });
      continue;
    }

    const followingLines = lines.slice(lineIndex + 1);
    const candidates = preset.lineElements.filter((lineElement) => {
      const rule = lineElement.recognitionRule;
      if (
        rule.allowedPreviousElementIds !== undefined &&
        (previousNonBlankElementId === null ||
          !rule.allowedPreviousElementIds.includes(previousNonBlankElementId))
      ) {
        return false;
      }
      return (
        matchesShape(line, rule, lineElement, scenePathHint) &&
        (!rule.requiresPreviousBlankLine || previousLineBlank) &&
        matchesFollowing(followingLines, rule, lineElement, preset)
      );
    });

    let resolvedElementId: string;
    if (candidates.length === 0) {
      resolvedElementId = preset.lineElements.find(
        (lineElement) => lineElement.recognitionRule.matchesScenePathHint === false &&
          lineElement.recognitionRule.prefix === undefined &&
          lineElement.recognitionRule.regex === undefined,
      )?.elementId ?? preset.lineElements[0].elementId;
    } else {
      const ranked = [...candidates].sort(
        (left, right) =>
          scoreCandidate(line, right, previousNonBlankElementId) -
          scoreCandidate(line, left, previousNonBlankElementId),
      );
      resolvedElementId = ranked[0].elementId;
    }

    results.push({ elementId: resolvedElementId, text: line });
    previousNonBlankElementId = resolvedElementId;
  }

  return results;
}
