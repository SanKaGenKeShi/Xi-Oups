export {
  BookScanModeSchema,
  BookScanOptionsSchema,
  BookScanProgressSchema,
  LocatableBookIssueSchema,
  BookScanReportSchema,
  scanBookConsistency,
} from "./book-scan";
export type {
  BookScanMode,
  BookScanOptions,
  BookScanProgress,
  LocatableBookIssue,
  BookScanReport,
} from "./book-scan";

export {
  overdueForeshadowRule,
  recoveryContradictionRule,
  foreshadowConsistencyRules,
} from "./foreshadow-rules";

export {
  areNamesSuspiciouslySimilar,
  deceasedCharacterAppearanceRule,
  nameAliasSpellingRule,
  timeInversionRule,
  itemPossessionConflictRule,
  hardConsistencyRules,
} from "./hard-rules";

export {
  IncrementalFactKindSchema,
  RejectionReasonCodeSchema,
  IncrementalFactSchema,
  validateIncrementalFact,
} from "./incremental-fact-validator";
export type {
  IncrementalFactKind,
  RejectionReasonCode,
  IncrementalFact,
  IncrementalFactDecision,
} from "./incremental-fact-validator";

export {
  effectiveKnowledgeAt,
  knowledgeBoundaryRule,
} from "./knowledge-boundary-rules";

export {
  KnowledgeSubjectEntrySchema,
  KnowledgeMentionDerivationInputSchema,
  KnowledgeAcquisitionEntrySchema,
  KnowledgeMentionObservationSchema,
  KnowledgeMentionReportSchema,
  buildKnowledgeSubjectCatalog,
  buildKnowledgeAcquisitionTimeline,
  deriveKnowledgeMentions,
} from "./knowledge-mentions";
export type {
  KnowledgeSubjectEntry,
  KnowledgeMentionDerivationInput,
  KnowledgeAcquisitionEntry,
  KnowledgeMentionObservation,
  KnowledgeMentionReport,
} from "./knowledge-mentions";

export {
  PacingSceneInputSchema,
  PacingThresholdsSchema,
  DEFAULT_PACING_THRESHOLDS,
  PacingPointSchema,
  PacingDiagnosticCodeSchema,
  PacingDiagnosticSeveritySchema,
  PacingDiagnosticSchema,
  PacingReportSchema,
  countNarrativeWords,
  countDialogueLines,
  countSceneChanges,
  computeDialogueRatio,
  diagnosePacing,
} from "./pacing-diagnostics";
export type {
  PacingSceneInput,
  PacingThresholds,
  PacingPoint,
  PacingDiagnosticCode,
  PacingDiagnosticSeverity,
  PacingDiagnostic,
  PacingReport,
} from "./pacing-diagnostics";

export {
  ReviewSceneInputSchema,
  ReviewStructureNodeSchema,
  ReviewSceneTextSchema,
  ReviewCharacterCardSchema,
  ReviewScenarioKnowledgeSchema,
  ReviewForeshadowAnchorSchema,
  ReviewForeshadowInputSchema,
  ReviewCardBundleSchema,
  ReviewBundleInputSchema,
  ReviewIssueSchema,
  buildConsistencyCheckInput,
  buildReviewIssueSummary,
  reviewIssueCounts,
} from "./review-inputs";
export type {
  ReviewSceneInput,
  ReviewStructureNode,
  ReviewSceneText,
  ReviewCharacterCard,
  ReviewScenarioKnowledge,
  ReviewForeshadowAnchor,
  ReviewForeshadowInput,
  ReviewCardBundle,
  ReviewBundleInput,
  ReviewIssue,
  ReviewIssueSummary,
} from "./review-inputs";

export {
  ALL_CONSISTENCY_RULES,
  RuleSettingSchema,
  RuleSettingsSchema,
  defaultRuleSettings,
  mergeRuleSettings,
  restoreRuleIssue,
  ruleSettingsToPolicy,
  suppressRuleIssue,
  updateRuleSetting,
} from "./rule-settings";
export type { RuleSetting, RuleSettings } from "./rule-settings";

export {
  ReviewEvidenceDimensionSchema,
  ReviewEvidenceIssueSchema,
  ReviewEvidenceInputSchema,
  ReviewEvidenceReportSchema,
  ReviewEvidenceSceneStatsSchema,
  buildReviewEvidenceReport,
  buildReviewSceneStats,
  classifyConsistencyIssueDimension,
} from "./review-report-evidence";
export type {
  ReviewEvidenceDimension,
  ReviewEvidenceInput,
  ReviewEvidenceIssue,
  ReviewEvidenceReport,
  ReviewEvidenceSceneStats,
} from "./review-report-evidence";

export {
  RuleSeveritySchema,
  RulePolicySchema,
  ConsistencyIssueSchema,
  CharacterIdentitySchema,
  FuzzyTimeWindowSchema,
  SceneTimelineEntrySchema,
  SceneAppearanceSchema,
  NameMentionSchema,
  KnowledgeSubjectSchema,
  CharacterStateEventSchema,
  ViewpointMentionSchema,
  ForeshadowAnchorSchema,
  ForeshadowRecordSchema,
  ItemPossessionEventSchema,
  ConsistencyCheckInputSchema,
  makeConsistencyIssue,
  runConsistencyRules,
} from "./rule-engine";
export type {
  RuleSeverity,
  RulePolicy,
  ConsistencyIssue,
  CharacterIdentity,
  FuzzyTimeWindow,
  SceneTimelineEntry,
  SceneAppearance,
  NameMention,
  KnowledgeSubject,
  CharacterStateEvent,
  ViewpointMention,
  ForeshadowAnchor,
  ForeshadowRecord,
  ItemPossessionEvent,
  ConsistencyCheckInput,
  ConsistencyRule,
} from "./rule-engine";
