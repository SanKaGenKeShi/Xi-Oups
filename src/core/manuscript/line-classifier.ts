import { getLineElementById, type FormatPreset, type LineElement } from "./format-preset";

export interface ClassificationContext {
  previousLineBlank: boolean;
  followingLines: string[];
  scenePathHint?: string;
}

function isBlankLine(line: string): boolean {
  return line.trim().length === 0;
}

const CJK_CHARACTER_PATTERN = /[㐀-䶿一-鿿豈-﫿]/;
const CJK_PUNCTUATION_PATTERN = /[，。！？；、（）【】《》“”‘’]/;
const SCENE_HEADING_PREFIX_PATTERN = /^(?:INT\.?|EXT\.?|INT\/EXT\.?|内景|外景|内外景|内|外|场景|场次|SCENE|第[零一二三四五六七八九十百千0-9]+[幕场])/i;

function matchesPattern(line: string, pattern: string | undefined): boolean {
  return pattern === undefined ? false : new RegExp(pattern, "u").test(line);
}

function isAllUppercaseLatin(line: string): boolean {
  const latinLetters = line.match(/[A-Za-z]/g) ?? [];
  return latinLetters.length > 0 && latinLetters.every((letter) => letter === letter.toUpperCase());
}

function hasSceneHeadingPrefix(line: string): boolean {
  return SCENE_HEADING_PREFIX_PATTERN.test(line.trim());
}

function nextNonBlankLine(followingLines: string[]): string | undefined {
  return followingLines.find((followingLine) => !isBlankLine(followingLine));
}

function hasExplicitRule(element: LineElement): boolean {
  const rule = element.recognitionRule;
  return rule.prefix !== undefined || rule.regex !== undefined || rule.matchesScenePathHint;
}

function matchesExplicitShape(
  line: string,
  context: ClassificationContext,
  element: LineElement,
): boolean {
  const rule = element.recognitionRule;
  const trimmedLine = line.trim();
  if (rule.matchesScenePathHint) {
    return (
      (context.scenePathHint !== undefined && trimmedLine.includes(context.scenePathHint)) ||
      hasSceneHeadingPrefix(trimmedLine)
    );
  }
  if (rule.prefix !== undefined && trimmedLine.startsWith(rule.prefix)) {
    return true;
  }
  return matchesPattern(trimmedLine, rule.regex);
}

function passesShapeConstraints(line: string, element: LineElement): boolean {
  const rule = element.recognitionRule;
  const trimmedLine = line.trim();
  if (rule.minLineLength !== undefined && trimmedLine.length < rule.minLineLength) return false;
  if (rule.maxLineLength !== undefined && trimmedLine.length > rule.maxLineLength) return false;
  if (rule.excludesTrailingColon && trimmedLine.endsWith(":")) return false;
  if (rule.excludesCjkPunctuation && CJK_PUNCTUATION_PATTERN.test(trimmedLine)) return false;
  if (rule.rejectsAllUppercaseLatin && isAllUppercaseLatin(trimmedLine)) return false;
  return true;
}

function passesContext(
  _line: string,
  context: ClassificationContext,
  element: LineElement,
  preset: FormatPreset,
): boolean {
  const rule = element.recognitionRule;
  if (rule.requiresPreviousBlankLine && !context.previousLineBlank) return false;
  if (rule.requiresFollowingNonBlankLine) {
    const nextLine = context.followingLines[0];
    if (nextLine === undefined || isBlankLine(nextLine)) return false;
  }
  if (rule.requiresFollowingElementIds !== undefined) {
    const followingLine = nextNonBlankLine(context.followingLines);
    if (followingLine === undefined) return false;
    const matched = rule.requiresFollowingElementIds.some((requiredElementId) => {
      const requiredElement = getLineElementById(preset, requiredElementId);
      return (
        requiredElement !== undefined &&
        passesShapeConstraints(followingLine, requiredElement) &&
        (requiredElement.recognitionRule.allowedPreviousElementIds === undefined ||
          requiredElement.recognitionRule.allowedPreviousElementIds.includes(element.elementId))
      );
    });
    if (!matched) return false;
  }
  return true;
}

function candidatePriority(
  line: string,
  previousElementId: string | null,
  element: LineElement,
  context: ClassificationContext,
): number {
  const rule = element.recognitionRule;
  let priority = 0;
  if (hasSceneHeadingPrefix(line) && element.elementId === "sceneHeading") priority += 20;
  if (matchesExplicitShape(line, context, element) && passesShapeConstraints(line, element)) priority += 10;
  if (
    rule.allowedPreviousElementIds !== undefined &&
    previousElementId !== null &&
    rule.allowedPreviousElementIds.includes(previousElementId)
  ) priority += 5;
  if (rule.requiresFollowingElementIds !== undefined) priority += 4;
  if (
    element.elementId === "character" &&
    CJK_CHARACTER_PATTERN.test(line) &&
    !/[A-Za-z]/.test(line)
  ) priority += 2;
  return priority;
}

function defaultElementId(preset: FormatPreset): string {
  return preset.lineElements.find((element) => !hasExplicitRule(element))?.elementId
    ?? preset.lineElements[0].elementId;
}

export function classifyScreenplayLine(
  line: string,
  previousElementId: string | null,
  preset: FormatPreset,
  context?: ClassificationContext,
): string {
  if (isBlankLine(line)) {
    return "blank";
  }
  const resolvedContext: ClassificationContext = context ?? {
    previousLineBlank: false,
    followingLines: [],
  };
  const candidates = preset.lineElements.filter((element) => {
    const rule = element.recognitionRule;
    if (!passesShapeConstraints(line, element)) return false;
    if (
      hasExplicitRule(element) &&
      !matchesExplicitShape(line, resolvedContext, element) &&
      !(hasSceneHeadingPrefix(line) && element.elementId === "sceneHeading")
    ) return false;
    if (
      rule.allowedPreviousElementIds !== undefined &&
      (previousElementId === null || !rule.allowedPreviousElementIds.includes(previousElementId))
    ) return false;
    return passesContext(line, resolvedContext, element, preset);
  });
  if (
    hasSceneHeadingPrefix(line) ||
    (resolvedContext.scenePathHint !== undefined && line.includes(resolvedContext.scenePathHint))
  ) {
    const headingCandidate = candidates.find((candidate) => candidate.elementId === "sceneHeading");
    if (headingCandidate !== undefined) return headingCandidate.elementId;
  }
  if (candidates.length === 0) {
    return defaultElementId(preset);
  }
  if (
    candidates.some((candidate) => candidate.elementId === "character") &&
    !resolvedContext.previousLineBlank
  ) {
    const nonCharacterFallback = candidates.find(
      (candidate) => candidate.elementId !== "character",
    );
    if (nonCharacterFallback !== undefined) {
      return nonCharacterFallback.elementId;
    }
  }
  const ranked = [...candidates].sort(
    (left, right) =>
      candidatePriority(line, previousElementId, right, resolvedContext) -
      candidatePriority(line, previousElementId, left, resolvedContext),
  );
  if (
    ranked[0].elementId === "character" &&
    resolvedContext.previousLineBlank &&
    /^[㐀-鿿]{2,4}$/.test(line.trim())
  ) {
    const nextLine = resolvedContext.followingLines[0];
    if (nextLine !== undefined && nextLine.trim().startsWith(line.trim())) {
      const actionFallback = ranked.find((candidate) => candidate.elementId === "action");
      if (actionFallback !== undefined) {
        return actionFallback.elementId;
      }
    }
  }
  return ranked[0].elementId;
}

export function classifyScreenplayLines(
  lines: string[],
  preset: FormatPreset,
  scenePathHint?: string,
): string[] {
  const elementIds: string[] = [];
  let lastNonBlankElementId: string | null = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const currentLine = lines[lineIndex];
    const previousLineBlank = lineIndex === 0 ? true : isBlankLine(lines[lineIndex - 1]);
    const result = classifyScreenplayLine(currentLine, lastNonBlankElementId, preset, {
      previousLineBlank,
      followingLines: lines.slice(lineIndex + 1),
      scenePathHint,
    });
    elementIds.push(result);
    if (result !== "blank") {
      lastNonBlankElementId = result;
    }
  }

  return elementIds;
}

export function resolveLineElement(preset: FormatPreset, elementId: string): LineElement | undefined {
  return getLineElementById(preset, elementId);
}

/** 中文角色名不能用全大写判定；Fountain 角色名须由空行与下文对白共同确认。 */
// 场景标题优先于宽泛的中文角色名正则，避免长标题被当成角色。
/** Fountain 角色名须以空行起头，否则回落到上文元素。 */
// 「沈砚」后接「沈砚推门进来。」时是动作句主语，不是角色提示行。
