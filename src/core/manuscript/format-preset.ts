import { z } from "zod";

export const ScriptModeSchema = z.enum([
  "screenplay",
  "stage",
  "storyboard",
  "commercial",
  "audio",
  "interactive",
]);
export type ScriptMode = z.infer<typeof ScriptModeSchema>;

export const UppercaseRuleSchema = z.enum(["none", "always", "never"]);
export type UppercaseRule = z.infer<typeof UppercaseRuleSchema>;

export const FontStyleSchema = z.object({
  fontFamily: z.string().min(1),
  fontSizePt: z.number().positive(),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  lineSpacing: z.number().positive(),
  spaceBeforePt: z.number().min(0),
  spaceAfterPt: z.number().min(0),
});
export type FontStyle = z.infer<typeof FontStyleSchema>;

export const RecognitionRuleSchema = z.object({
  prefix: z.string().optional(),
  regex: z.string().optional(),
  matchesScenePathHint: z.boolean(),
  requiresPreviousBlankLine: z.boolean(),
  allowedPreviousElementIds: z.array(z.string().min(1)).optional(),
  requiresFollowingElementIds: z.array(z.string().min(1)).optional(),
  requiresFollowingNonBlankLine: z.boolean(),
  rejectsAllUppercaseLatin: z.boolean(),
  maxLineLength: z.number().int().positive().optional(),
  minLineLength: z.number().int().positive().optional(),
  excludesTrailingColon: z.boolean(),
  excludesCjkPunctuation: z.boolean(),
});
export type RecognitionRule = z.infer<typeof RecognitionRuleSchema>;

export const LineElementSchema = z.object({
  elementId: z.string().min(1),
  displayName: z.string().min(1),
  indentLeft: z.number().min(0),
  indentRight: z.number().min(0),
  uppercaseRule: UppercaseRuleSchema,
  fontStyle: FontStyleSchema,
  recognitionRule: RecognitionRuleSchema,
  cssClass: z.string().min(1),
});
export type LineElement = z.infer<typeof LineElementSchema>;

export const TransitionKeySchema = z.enum(["Enter", "Tab", "Shift+Enter"]);
export type TransitionKey = z.infer<typeof TransitionKeySchema>;

export const TransitionTargetSchema = z.object({
  fromElementId: z.string().min(1),
  toElementId: z.string().min(1),
});
export type TransitionTarget = z.infer<typeof TransitionTargetSchema>;

export const TransitionsSchema = z.object({
  Enter: z.array(TransitionTargetSchema),
  Tab: z.array(TransitionTargetSchema),
  "Shift+Enter": z.array(TransitionTargetSchema),
});
export type Transitions = z.infer<typeof TransitionsSchema>;

export const NumberingSchema = z.object({
  autoNumber: z.boolean(),
  formatTemplate: z.string(),
  targetElementId: z.string().min(1),
  startAt: z.number().int().positive(),
});
export type Numbering = z.infer<typeof NumberingSchema>;

export const DurationUnitSchema = z.enum(["secondsPerLine", "secondsPerCharacter"]);
export type DurationUnit = z.infer<typeof DurationUnitSchema>;

export const DurationRuleSchema = z.object({
  unit: DurationUnitSchema,
  seconds: z.number().nonnegative(),
});
export type DurationRule = z.infer<typeof DurationRuleSchema>;

export const DurationSchema = z.record(z.string().min(1), DurationRuleSchema);
export type Duration = z.infer<typeof DurationSchema>;

export const LevelLabelsSchema = z.object({
  act: z.string().min(1),
  sequence: z.string().min(1),
  scene: z.string().min(1),
});
export type LevelLabels = z.infer<typeof LevelLabelsSchema>;

export const ExportMappingSchema = z.object({
  fountainElementName: z.record(z.string().min(1), z.string().min(1)),
  fdxParagraphType: z.record(z.string().min(1), z.string().min(1)),
  csvColumns: z.array(
    z.object({
      columnName: z.string().min(1),
      sourceElementId: z.string().min(1),
    }),
  ),
  cssClassPrefix: z.string().min(1),
});
export type ExportMapping = z.infer<typeof ExportMappingSchema>;

export const FormatPresetSchema = z.object({
  presetId: z.string().min(1),
  displayName: z.string().min(1),
  mode: ScriptModeSchema,
  lineElements: z.array(LineElementSchema).min(1),
  transitions: TransitionsSchema,
  numbering: NumberingSchema,
  duration: DurationSchema,
  levelLabels: LevelLabelsSchema,
  exportMapping: ExportMappingSchema,
});
export type FormatPreset = z.infer<typeof FormatPresetSchema>;

export function getLineElementById(preset: FormatPreset, elementId: string): LineElement | undefined {
  return preset.lineElements.find((element) => element.elementId === elementId);
}

export interface TransitionCycle {
  key: TransitionKey;
  elementIds: string[];
}

export function findTransitionCycles(preset: FormatPreset): TransitionCycle[] {
  const knownElementIds = new Set(preset.lineElements.map((element) => element.elementId));
  const transitionKeys: TransitionKey[] = ["Enter", "Tab", "Shift+Enter"];
  const cycles: TransitionCycle[] = [];

  for (const transitionKey of transitionKeys) {
    const adjacency = new Map<string, string[]>();
    for (const element of preset.lineElements) {
      adjacency.set(element.elementId, []);
    }
    for (const target of preset.transitions[transitionKey]) {
      if (knownElementIds.has(target.fromElementId) && knownElementIds.has(target.toElementId)) {
        adjacency.get(target.fromElementId)?.push(target.toElementId);
      }
    }

    const visitState = new Map<string, "visiting" | "visited">();
    const path: string[] = [];
    const reportedCycles = new Set<string>();

    const visit = (elementId: string): void => {
      visitState.set(elementId, "visiting");
      path.push(elementId);

      for (const nextElementId of adjacency.get(elementId) ?? []) {
        if (nextElementId === elementId) {
          continue;
        }
        const nextState = visitState.get(nextElementId);
        if (nextState === "visiting") {
          const cycleStart = path.indexOf(nextElementId);
          const cycleElementIds = path.slice(cycleStart);
          const canonicalKey = [...cycleElementIds].sort().join("|");
          if (!reportedCycles.has(canonicalKey)) {
            reportedCycles.add(canonicalKey);
            cycles.push({ key: transitionKey, elementIds: [...cycleElementIds] });
          }
        } else if (nextState !== "visited") {
          visit(nextElementId);
        }
      }

      path.pop();
      visitState.set(elementId, "visited");
    };

    for (const element of preset.lineElements) {
      if (visitState.get(element.elementId) !== "visited") {
        visit(element.elementId);
      }
    }
  }

  return cycles;
}

export function validateTransitions(preset: FormatPreset): string[] {
  const errors: string[] = [];
  const knownElementIds = new Set(preset.lineElements.map((element) => element.elementId));
  const transitionKeys: TransitionKey[] = ["Enter", "Tab", "Shift+Enter"];

  for (const transitionKey of transitionKeys) {
    for (const target of preset.transitions[transitionKey]) {
      if (!knownElementIds.has(target.fromElementId)) {
        errors.push(`${transitionKey}: 未知起始元素 ${target.fromElementId}`);
      }
      if (!knownElementIds.has(target.toElementId)) {
        errors.push(`${transitionKey}: 未知目标元素 ${target.toElementId}`);
      }
    }
  }

  for (const cycle of findTransitionCycles(preset)) {
    errors.push(`${cycle.key}: 流转成环 ${cycle.elementIds.join(" -> ")}`);
  }

  return errors;
}

export function assertValidFormatPreset(input: unknown): FormatPreset {
  const preset = FormatPresetSchema.parse(input);
  const elementIds = new Set(preset.lineElements.map((element) => element.elementId));
  if (elementIds.size !== preset.lineElements.length) {
    throw new Error(`格式预设 ${preset.presetId} 存在重复 elementId`);
  }
  const transitionErrors = validateTransitions(preset);
  if (transitionErrors.length > 0) {
    throw new Error(`格式预设 ${preset.presetId} 流转表无效: ${transitionErrors.join("; ")}`);
  }
  for (const elementId of Object.keys(preset.duration)) {
    if (!elementIds.has(elementId)) {
      throw new Error(`格式预设 ${preset.presetId} 的 duration 引用未知元素 ${elementId}`);
    }
  }
  return preset;
}
