import { LIGHT_TOKENS } from '../theme/design-tokens';
import { DEFAULT_EXPORT_LAYOUT_OPTIONS, type ExportFormatId, type ExportLayoutOptions } from '../export/ExportPanel';
import type { EditorPaperSettings } from '../settings/SettingsPanel';
import type { WordCountBreakdown } from '../stats/StatsPanel';

export const DEFAULT_SHELL_EDITOR_PAPER: EditorPaperSettings = {
  fontSize: Number.parseFloat(LIGHT_TOKENS.typography.fontSizeEditor),
  lineHeight: Number.parseFloat(LIGHT_TOKENS.typography.lineHeightEditor),
  paperColor: LIGHT_TOKENS.colors.editorPaper,
  pageWidth: 820,
};

export const DEFAULT_SHELL_WORD_COUNTS: WordCountBreakdown = {
  total: 0,
  prose: 0,
  dialogue: 0,
  narration: 0,
  annotation: 0,
};

export const DEFAULT_SHELL_EXPORT_FORMAT: ExportFormatId = 'markdown';
export const DEFAULT_SHELL_EXPORT_LAYOUT: ExportLayoutOptions = DEFAULT_EXPORT_LAYOUT_OPTIONS;
export const DEFAULT_SHELL_DAILY_GOAL_WORDS = 2000;
