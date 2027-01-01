import "./interaction.css";

export {
  DEFAULT_KEYMAP_SCOPE,
  HOTKEY_MODIFIER_ALIASES,
  HotkeyParseError,
  buildComponentHotkeyOptions,
  combinationSignature,
  createKeymapRegistry,
  detectHotkeyConflicts,
  formatHotkeyForPlatform,
  isImeCompositionKeyEvent,
  matchesKeymapEvent,
  parseHotkeyString,
  resolveModifiers,
  shouldSuppressHotkeyDuringComposition,
  transitionCompositionState,
} from "./keymap";
export type {
  CanonicalModifier,
  CompositionState,
  ComponentHotkeyOptions,
  HotkeyConflict,
  HotkeyConflictKind,
  HotkeyPlatform,
  KeymapBinding,
  KeymapKeyboardEvent,
  KeymapRegistry,
  ParsedHotkey,
  ResolvedModifier,
} from "./keymap";
export { DialoguePolishReview, scoreCandidateUtterances } from "./dialogue-polish-review";
export type {
  CandidateVoiceScore,
  DialoguePolishReviewProps,
} from "./dialogue-polish-review";
export { SuggestionReviewPane } from "./suggestion-review";
export type { SuggestionReviewActions, SuggestionReviewPaneProps } from "./suggestion-review";
export {
  KeymapCheatSheet,
  buildKeymapCheatSheetEntries,
  filterKeymapCheatSheetEntries,
} from "./KeymapCheatSheet";
export type {
  KeymapCheatSheetEntry,
  KeymapCheatSheetProps,
  KeymapCommandGroup,
} from "./KeymapCheatSheet";
export { ReviewQueuePane } from "./review-queue";
export type { ReviewQueueActions, ReviewQueueItem, ReviewQueuePaneProps, ReviewRiskLevel } from "./review-queue";
export { useCommandHotkey } from "./use-command-hotkey";
export type { CommandHotkeySettings } from "./use-command-hotkey";
export { MentionHoverCard } from "./mention-hover-card";
export type { MentionHoverCardProps } from "./mention-hover-card";
export {
  buildMentionHoverCardView,
  createDisplayNameFromMention,
  summarizeEffectiveState,
} from "./mention-hover-card-ui";
export type {
  MentionCategory,
  MentionHoverCardView,
  BuildMentionHoverCardOptions,
} from "./mention-hover-card-ui";
