export {
  ContextPrioritySchema,
  ContextSegmentSchema,
  ContextSnapshotSchema,
  estimateChineseTokens,
} from "./context-snapshot";
export type {
  ContextSegment,
  ContextSnapshot,
} from "./context-snapshot";

export {
  assembleContextSnapshot,
} from "./context-assembler-base";
export type {
  AssembleContextInput,
} from "./context-assembler-base";

export {
  ContextLayerSchema,
  ContextLayerConfigSchema,
  DEFAULT_CONTEXT_LAYERS,
  LayeredContextSegmentSchema,
  LayeredContextSnapshotSchema,
  assembleSevenLayerContext,
} from "./context-assembler";
export type {
  ContextLayer,
  ContextLayerConfig,
  LayeredContextSegment,
  LayeredContextSnapshot,
  LayerTextInput,
  AssembleSevenLayerContextInput,
} from "./context-assembler";

export {
  ContextPresetSchema,
  ContextPresetStoreSchema,
  loadContextPresetStore,
  saveContextPresetStore,
  selectContextPresetByName,
  createEmptyContextPresetStore,
  upsertContextPreset,
  deleteContextPreset,
  applyContextPresetToSegments,
} from "./context-preset-store";
export type {
  ContextPreset,
  ContextPresetStore,
  ContextPresetStoreResult,
  ContextPresetPersistence,
  ApplyContextPresetInput,
} from "./context-preset-store";

export {
  CONTEXT_PROTECTED_LAYERS,
  ContextPresetEvaluationInputSchema,
  ContextPresetEvaluationSchema,
  evaluateContextPreset,
} from "./context-preset-evaluation";
export type {
  ContextPresetEvaluationInput,
  ContextPresetEvaluation,
} from "./context-preset-evaluation";

export {
  generateHighEntropyDelimiter,
  neutralizeRoleMarkers,
  wrapManuscriptForPrompt,
  validateTemplateVariables,
  renderTemplate,
} from "./prompt-guard";
export type {
  WrappedManuscript,
  TemplateVariableValidation,
} from "./prompt-guard";
