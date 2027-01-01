export {
  AnnotationStatusSchema,
  AnnotationReplySchema,
  InlineAnnotationSchema,
  computeAnchorHash,
  isSurrogateBoundary,
  validateAnnotationOffsets,
  compareAnnotationRanges,
  detectAnnotationConflicts,
  hasAnnotationConflict,
} from "./annotation-model";
export type {
  AnnotationStatus,
  AnnotationReply,
  InlineAnnotation,
  AnnotationOffsetErrorKind,
  AnnotationOffsetIssue,
  AnnotationOffsetValidation,
  AnnotationOverlapKind,
  AnnotationOverlapConflict,
} from "./annotation-model";

export {
  CustomFormatSchema,
  analyzeTransitionGraph,
  validateCustomFormat,
  assertValidCustomFormat,
  toFormatPreset,
} from "./custom-format-schema";
export type {
  CustomFormat,
  TransitionGraphReport,
  CustomFormatValidationIssue,
  CustomFormatValidationResult,
} from "./custom-format-schema";

export {
  findDuplicateLocations,
  findDuplicateLocationsInNumberedScenes,
} from "./duplicate-location-check";
export type {
  LocatedDuplicateNotice,
  DuplicateLocationCheckResult,
} from "./duplicate-location-check";

export {
  ScriptModeSchema,
  UppercaseRuleSchema,
  FontStyleSchema,
  RecognitionRuleSchema,
  LineElementSchema,
  TransitionKeySchema,
  TransitionTargetSchema,
  TransitionsSchema,
  NumberingSchema,
  DurationUnitSchema,
  DurationRuleSchema,
  DurationSchema,
  LevelLabelsSchema,
  ExportMappingSchema,
  FormatPresetSchema,
  getLineElementById,
  findTransitionCycles,
  validateTransitions,
  assertValidFormatPreset,
} from "./format-preset";
export type {
  ScriptMode,
  UppercaseRule,
  FontStyle,
  RecognitionRule,
  LineElement,
  TransitionKey,
  TransitionTarget,
  Transitions,
  Numbering,
  DurationUnit,
  DurationRule,
  Duration,
  LevelLabels,
  ExportMapping,
  FormatPreset,
  TransitionCycle,
} from "./format-preset";

export {
  classifyScreenplayLine,
  classifyScreenplayLines,
  resolveLineElement,
} from "./line-classifier";
export type {
  ClassificationContext,
} from "./line-classifier";

export {
  ParallelDraftStatusSchema,
  ParallelDraftUtf16RangeSchema,
  ParallelDraftDiffSummarySchema,
  ParallelDraftBranchSchema,
  ParallelDraftWorkspaceSchema,
  ParallelDraftPreviewPlanSchema,
  ParallelDraftCreationInputSchema,
  validateParallelDraftOffsets,
  computeParallelDraftDiffSummary,
  createParallelDraftBranch,
  appendParallelDraftBranch,
  buildParallelDraftPreviewPlan,
} from "./parallel-draft";
export type {
  ParallelDraftStatus,
  ParallelDraftUtf16Range,
  ParallelDraftDiffSummary,
  ParallelDraftBranch,
  ParallelDraftWorkspace,
  ParallelDraftPreviewPlan,
  ParallelDraftCreationInput,
  ParallelDraftOffsetIssueKind,
  ParallelDraftOffsetIssue,
  ParallelDraftOffsetValidation,
} from "./parallel-draft";

export {
  calculateSceneDuration,
  calculateScriptDuration,
  calculateEpisodeDuration,
  calculateFullScriptDuration,
} from "./screenplay-duration";
export type {
  SceneDurationInput,
  EpisodeDurationInput,
  LineDurationBreakdown,
  SceneDurationResult,
  EpisodeDurationResult,
  ScriptDurationResult,
  DurationConversionOptions,
  SceneTextInput,
} from "./screenplay-duration";

export {
  numberScreenplayScenes,
  validateSceneHeadings,
  renumberScreenplayScenes,
} from "./screenplay-numbering";
export type {
  NumberedScene,
  SceneHeadingIssue,
  DuplicateLocationNotice,
  ScreenplayNumberingReport,
  SceneHeadingInput,
  SceneHeadingValidationResult,
} from "./screenplay-numbering";
