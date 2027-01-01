export {
  computeChineseDiff,
} from "./chinese-diff";
export type {
  ChineseDiffKind,
  ChineseDiffPart,
  ChineseDiffResult,
} from "./chinese-diff";

export {
  SuggestionOriginSchema,
  SuggestionStatusSchema,
  SuggestionSegmentSchema,
  SuggestionBlockSchema,
  applyPartialSuggestion,
  markSnapshotBeforeAcceptance,
} from "./suggestion-block";
export type {
  SuggestionOrigin,
  SuggestionStatus,
  SuggestionSegment,
  SuggestionBlock,
  PartialAcceptance,
} from "./suggestion-block";
