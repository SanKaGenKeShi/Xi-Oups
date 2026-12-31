import type { ThemeName } from "../app-state/store-types";

export interface ColorTokens {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textOnAccent: string;
  accent: string;
  accentSoft: string;
  danger: string;
  saving: string;
  suggestion: string;
  editorPaper: string;
  editorText: string;
  editorSelection: string;
  editorCaret: string;
  editorMargin: string;
  surfaceTranslucent: string;
  surfaceMutedTranslucent: string;
  scrollbarThumb: string;
  scrollbarThumbHover: string;
  scrollbarTrack: string;
}

export interface TypographyTokens {
  fontFamily: string;
  fontFamilyEditor: string;
  fontSizeCompact: string;
  fontSizeBody: string;
  fontSizeTitle: string;
  fontSizeEditor: string;
  lineHeightBody: string;
  lineHeightEditor: string;
}

export interface ShapeTokens {
  radiusSmall: string;
  radiusMedium: string;
  radiusLarge: string;
  spacingXs: string;
  spacingSm: string;
  spacingMd: string;
  spacingLg: string;
  spacingXl: string;
}

export interface ThemeTokens {
  colors: ColorTokens;
  typography: TypographyTokens;
  shape: ShapeTokens;
}

const SHARED_TYPOGRAPHY: TypographyTokens = {
  fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
  fontFamilyEditor: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", monospace',
  fontSizeCompact: "12px",
  fontSizeBody: "14px",
  fontSizeTitle: "16px",
  fontSizeEditor: "16px",
  lineHeightBody: "1.7",
  lineHeightEditor: "1.9",
};

const SHARED_SHAPE: ShapeTokens = {
  radiusSmall: "4px",
  radiusMedium: "6px",
  radiusLarge: "10px",
  spacingXs: "4px",
  spacingSm: "8px",
  spacingMd: "12px",
  spacingLg: "16px",
  spacingXl: "24px",
};

export const LIGHT_TOKENS: ThemeTokens = {
  colors: {
    background: "#f4f2ec",
    surface: "#ffffff",
    surfaceMuted: "#faf9f6",
    border: "#e0dcd2",
    borderStrong: "#c4bfb3",
    text: "#1f2329",
    textMuted: "#5f6773",
    textOnAccent: "#ffffff",
    accent: "#2f6f63",
    accentSoft: "#e7f2ef",
    danger: "#b42318",
    saving: "#9a6b1f",
    suggestion: "#1d5f9e",
    editorPaper: "#fffdf8",
    editorText: "#1f2329",
    editorSelection: "#cce3dd",
    editorCaret: "#2f6f63",
    editorMargin: "#8a8578",
    surfaceTranslucent: "rgba(255, 255, 255, 0.86)",
    surfaceMutedTranslucent: "rgba(250, 249, 246, 0.86)",
    scrollbarThumb: "#c4bfb3",
    scrollbarThumbHover: "#9b9586",
    scrollbarTrack: "#f4f2ec",
  },
  typography: SHARED_TYPOGRAPHY,
  shape: SHARED_SHAPE,
};

export const DARK_TOKENS: ThemeTokens = {
  colors: {
    background: "#17191d",
    surface: "#1f2228",
    surfaceMuted: "#252931",
    border: "#353a44",
    borderStrong: "#4b525e",
    text: "#e6e8ec",
    textMuted: "#a3abb9",
    textOnAccent: "#111417",
    accent: "#6bc4b0",
    accentSoft: "#203a36",
    danger: "#f28473",
    saving: "#e0b35c",
    suggestion: "#7ab8f5",
    editorPaper: "#1c1f25",
    editorText: "#e6e8ec",
    editorSelection: "#2f5a52",
    editorCaret: "#6bc4b0",
    editorMargin: "#8a93a3",
    surfaceTranslucent: "rgba(31, 34, 40, 0.86)",
    surfaceMutedTranslucent: "rgba(37, 41, 49, 0.86)",
    scrollbarThumb: "#4b525e",
    scrollbarThumbHover: "#6b7484",
    scrollbarTrack: "#17191d",
  },
  typography: SHARED_TYPOGRAPHY,
  shape: SHARED_SHAPE,
};

export const THEME_TOKEN_TABLE: Readonly<Record<ThemeName, ThemeTokens>> = {
  light: LIGHT_TOKENS,
  dark: DARK_TOKENS,
};

export function getThemeTokens(themeName: ThemeName): ThemeTokens {
  return THEME_TOKEN_TABLE[themeName];
}

export const CSS_VARIABLE_BY_COLOR_TOKEN: Readonly<Record<keyof ColorTokens, string>> = {
  background: "--xi-bg",
  surface: "--xi-surface",
  surfaceMuted: "--xi-surface-muted",
  border: "--xi-border",
  borderStrong: "--xi-border-strong",
  text: "--xi-text",
  textMuted: "--xi-text-muted",
  textOnAccent: "--xi-text-on-accent",
  accent: "--xi-accent",
  accentSoft: "--xi-accent-soft",
  danger: "--xi-danger",
  saving: "--xi-status-saving",
  suggestion: "--xi-suggestion",
  editorPaper: "--xi-editor-paper",
  editorText: "--xi-editor-text",
  editorSelection: "--xi-editor-selection",
  editorCaret: "--xi-editor-caret",
  editorMargin: "--xi-editor-margin",
  surfaceTranslucent: "--xi-surface-translucent",
  surfaceMutedTranslucent: "--xi-surface-muted-translucent",
  scrollbarThumb: "--xi-scrollbar-thumb",
  scrollbarThumbHover: "--xi-scrollbar-thumb-hover",
  scrollbarTrack: "--xi-scrollbar-track",
};

export const CSS_VARIABLE_BY_TYPOGRAPHY_TOKEN: Readonly<Record<keyof TypographyTokens, string>> = {
  fontFamily: "--xi-font-family",
  fontFamilyEditor: "--xi-font-family-editor",
  fontSizeCompact: "--xi-font-size-compact",
  fontSizeBody: "--xi-font-size-body",
  fontSizeTitle: "--xi-font-size-title",
  fontSizeEditor: "--xi-font-size-editor",
  lineHeightBody: "--xi-line-height-body",
  lineHeightEditor: "--xi-line-height-editor",
};

export const CSS_VARIABLE_BY_SHAPE_TOKEN: Readonly<Record<keyof ShapeTokens, string>> = {
  radiusSmall: "--xi-radius-small",
  radiusMedium: "--xi-radius-medium",
  radiusLarge: "--xi-radius-large",
  spacingXs: "--xi-spacing-xs",
  spacingSm: "--xi-spacing-sm",
  spacingMd: "--xi-spacing-md",
  spacingLg: "--xi-spacing-lg",
  spacingXl: "--xi-spacing-xl",
};

export function toCssVariables(themeName: ThemeName): Record<string, string> {
  const tokens = getThemeTokens(themeName);
  const cssVariables: Record<string, string> = {};

  for (const tokenName of Object.keys(CSS_VARIABLE_BY_COLOR_TOKEN) as (keyof ColorTokens)[]) {
    cssVariables[CSS_VARIABLE_BY_COLOR_TOKEN[tokenName]] = tokens.colors[tokenName];
  }
  for (const tokenName of Object.keys(CSS_VARIABLE_BY_TYPOGRAPHY_TOKEN) as (keyof TypographyTokens)[]) {
    cssVariables[CSS_VARIABLE_BY_TYPOGRAPHY_TOKEN[tokenName]] = tokens.typography[tokenName];
  }
  for (const tokenName of Object.keys(CSS_VARIABLE_BY_SHAPE_TOKEN) as (keyof ShapeTokens)[]) {
    cssVariables[CSS_VARIABLE_BY_SHAPE_TOKEN[tokenName]] = tokens.shape[tokenName];
  }

  return cssVariables;
}
