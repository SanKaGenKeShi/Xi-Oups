import type { KnowledgeBoundary } from "../../core/character/character-card";

export type ViewpointViolationCode =
  | "first_person_in_third_person_scene"
  | "third_person_in_first_person_scene"
  | "viewpoint_character_unknown"
  | "forbidden_knowledge";

export type ViewpointMode = "first_person" | "third_person";

export interface ViewpointViolation {
  code: ViewpointViolationCode;
  severity: "warning";
  message: string;
  lineNumber: number;
  from: number;
  to: number;
  matchedText: string;
  subject?: string;
}

export interface ViewpointDiagnosisOptions {
  /** 视点人物的规范名或显示名，用于识别「沈砚心想」这类第三人称内心线索。 */
  viewpointCharacterName?: string;
  /** 期望的场景人称模式；未传时按叙述线索多数判定。 */
  expectedMode?: ViewpointMode;
  /** 已知事实白名单，命中时抑制 forbidden_knowledge 告警。 */
  knownFacts?: readonly string[];
}

const FIRST_PERSON_NARRATION = /我|我们|俺|在下/;
const THIRD_PERSON_NARRATION = /他|她|他们|她们/;
const DIALOGUE_LINE = /^[^\n:：]{1,32}[:：]/;
const QUOTED_SPAN = /[“"「『][^”"」』]*[”"」』]/g;
const THIRD_PERSON_INNER_THOUGHT =
  /心中(?:暗想|想道|说道)|暗想|心想|心里(?:明白|清楚|知道)|自忖|暗自(?:思忖|琢磨)|知道自己|才知道|得知/;

function stripQuotedSpans(lineText: string): string {
  return lineText.replace(QUOTED_SPAN, (quoted) => " ".repeat(quoted.length));
}

function isDialogueLine(lineText: string): boolean {
  return DIALOGUE_LINE.test(lineText.trim());
}

function makeViolation(
  code: ViewpointViolationCode,
  message: string,
  lineStart: number,
  matchedIndex: number,
  matchedText: string,
  lineNumber: number,
  subject?: string,
): ViewpointViolation {
  return {
    code,
    severity: "warning",
    message,
    lineNumber,
    from: lineStart + matchedIndex,
    to: lineStart + matchedIndex + matchedText.length,
    matchedText,
    subject,
  };
}

/** 场景卡的 knowledgeBoundary 可能只填写部分维度，因此字段全部可选。 */
export type ViewpointKnowledgeBoundary = Partial<KnowledgeBoundary>;

/**
 * 只读诊断：只输出 UTF-16 偏移区间与文案，绝不修改正文真源。
 */

export function diagnoseViewpointViolations(
  sceneText: string,
  viewpointCharacterId: string | null | undefined,
  knowledgeBoundary: ViewpointKnowledgeBoundary | undefined,
  options: ViewpointDiagnosisOptions = {},
): ViewpointViolation[] {
  const violations: ViewpointViolation[] = [];
  if (viewpointCharacterId === null || viewpointCharacterId === undefined || viewpointCharacterId.length === 0) {
    return violations;
  }

  const knownFacts = new Set(options.knownFacts ?? []);
  const forbiddenFacts = (knowledgeBoundary?.doesNotKnow ?? [])
    .map((fact) => fact.trim())
    .filter((fact) => fact.length > 0 && !knownFacts.has(fact));
  const mistakenBeliefs = (knowledgeBoundary?.mistakenlyBelieves ?? [])
    .map((fact) => fact.trim())
    .filter((fact) => fact.length > 0 && !knownFacts.has(fact));
  const forbiddenTerms = [...forbiddenFacts, ...mistakenBeliefs];

  const viewpointName = options.viewpointCharacterName?.trim() ?? "";

  const detectedModes: { first: ViewpointViolation[]; third: ViewpointViolation[] } = {
    first: [],
    third: [],
  };
  let offset = 0;
  const lines = sceneText.split("\n");

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineText = lines[lineIndex];
    const lineNumber = lineIndex + 1;

    for (const forbiddenFact of forbiddenTerms) {
      const matchIndex = lineText.indexOf(forbiddenFact);
      if (matchIndex >= 0) {
        violations.push(
          makeViolation(
            "forbidden_knowledge",
            `视点人物不可能知情或持有错误认知：「${forbiddenFact}」`,
            offset,
            matchIndex,
            forbiddenFact,
            lineNumber,
            forbiddenFact,
          ),
        );
      }
    }

    if (!isDialogueLine(lineText)) {
      const narration = stripQuotedSpans(lineText);
      const firstPersonMatch = FIRST_PERSON_NARRATION.exec(narration);
      if (firstPersonMatch !== null) {
        detectedModes.first.push(
          makeViolation(
            "first_person_in_third_person_scene",
            "第三人称场景的叙述中出现第一人称视角线索",
            offset,
            firstPersonMatch.index,
            firstPersonMatch[0],
            lineNumber,
          ),
        );
      }
      const thirdPersonMatch = THIRD_PERSON_NARRATION.exec(narration);
      if (thirdPersonMatch !== null) {
        detectedModes.third.push(
          makeViolation(
            "third_person_in_first_person_scene",
            "第一人称场景的叙述中出现第三人称视角线索",
            offset,
            thirdPersonMatch.index,
            thirdPersonMatch[0],
            lineNumber,
          ),
        );
      }

      if (viewpointName.length > 0 && options.expectedMode === "first_person") {
        const nameIndex = narration.indexOf(viewpointName);
        const windowEnd = nameIndex + viewpointName.length + 12;
        if (nameIndex >= 0 && THIRD_PERSON_INNER_THOUGHT.test(narration.slice(nameIndex, windowEnd))) {
          violations.push(
            makeViolation(
              "third_person_in_first_person_scene",
              `第一人称场景中出现第三人称内心描写「${viewpointName}」`,
              offset,
              nameIndex,
              viewpointName,
              lineNumber,
            ),
          );
        }
      }
    }

    offset += lineText.length + 1;
  }

  const dominantMode: ViewpointMode | null =
    options.expectedMode ??
    (detectedModes.first.length > detectedModes.third.length
      ? "first_person"
      : detectedModes.third.length > detectedModes.first.length
        ? "third_person"
        : null);

  if (dominantMode === "third_person") {
    violations.push(...detectedModes.first);
  } else if (dominantMode === "first_person") {
    violations.push(...detectedModes.third);
  }

  return violations.sort((left, right) => left.from - right.from || left.to - right.to);
}
