import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HIGH_CONTRAST_ATTRIBUTE, HIGH_CONTRAST_CLASS, contrastAttributes } from "./contrast-mode";
import {
  CSS_VARIABLE_BY_COLOR_TOKEN,
  CSS_VARIABLE_BY_SHAPE_TOKEN,
  CSS_VARIABLE_BY_TYPOGRAPHY_TOKEN,
  DARK_TOKENS,
  LIGHT_TOKENS,
  THEME_TOKEN_TABLE,
  getThemeTokens,
  toCssVariables,
} from "./design-tokens";

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const RGBA_COLOR_PATTERN = /^rgba\(\d+, \d+, \d+, 0\.\d+\)$/;

describe("设计令牌完整性与暗色/浅色键一致", () => {
  it("浅色与深色令牌的分组与键完全一致", () => {
    expect(Object.keys(LIGHT_TOKENS)).toEqual(Object.keys(DARK_TOKENS));
    expect(Object.keys(LIGHT_TOKENS.colors)).toEqual(Object.keys(DARK_TOKENS.colors));
    expect(Object.keys(LIGHT_TOKENS.typography)).toEqual(Object.keys(DARK_TOKENS.typography));
    expect(Object.keys(LIGHT_TOKENS.shape)).toEqual(Object.keys(DARK_TOKENS.shape));
  });

  it("每个令牌分组都有非空值，颜色均为合法十六进制且编辑器纸色与背景可区分", () => {
    for (const tokens of Object.values(THEME_TOKEN_TABLE)) {
      for (const [tokenName, colorValue] of Object.entries(tokens.colors)) {
        if (tokenName === "surfaceTranslucent" || tokenName === "surfaceMutedTranslucent") {
          expect(colorValue, tokenName).toMatch(RGBA_COLOR_PATTERN);
        } else {
          expect(colorValue, tokenName).toMatch(HEX_COLOR_PATTERN);
        }
      }
      for (const [tokenName, typographyValue] of Object.entries(tokens.typography)) {
        expect(typographyValue.length, tokenName).toBeGreaterThan(0);
      }
      for (const [tokenName, shapeValue] of Object.entries(tokens.shape)) {
        expect(shapeValue.length, tokenName).toBeGreaterThan(0);
      }
      expect(tokens.colors.editorPaper).not.toBe(tokens.colors.background);
      expect(tokens.typography.fontFamily).toContain("Microsoft YaHei");
      expect(tokens.typography.fontFamily).toContain("PingFang SC");
    }
  });

  it("所有语义令牌都有唯一 CSS 变量映射，两个主题输出的变量键一致且值随主题变化", () => {
    const colorVariableNames = Object.values(CSS_VARIABLE_BY_COLOR_TOKEN);
    const typographyVariableNames = Object.values(CSS_VARIABLE_BY_TYPOGRAPHY_TOKEN);
    const shapeVariableNames = Object.values(CSS_VARIABLE_BY_SHAPE_TOKEN);
    const allVariableNames = [...colorVariableNames, ...typographyVariableNames, ...shapeVariableNames];
    expect(new Set(allVariableNames).size).toBe(allVariableNames.length);

    const lightVariables = toCssVariables("light");
    const darkVariables = toCssVariables("dark");
    expect(Object.keys(lightVariables).sort()).toEqual(Object.keys(darkVariables).sort());
    expect(Object.keys(lightVariables).length).toBe(allVariableNames.length);
    expect(lightVariables["--xi-editor-paper"]).toBe(LIGHT_TOKENS.colors.editorPaper);
    expect(darkVariables["--xi-editor-paper"]).toBe(DARK_TOKENS.colors.editorPaper);
    expect(lightVariables["--xi-editor-paper"]).not.toBe(darkVariables["--xi-editor-paper"]);
    expect(lightVariables["--xi-font-family"]).toContain("PingFang SC");
  });

  it("getThemeTokens 返回对应主题令牌，theme.css 声明双主题、高对比度与降动效", () => {
    expect(getThemeTokens("light")).toBe(LIGHT_TOKENS);
    expect(getThemeTokens("dark")).toBe(DARK_TOKENS);

    const themeCssPath = resolve(process.cwd(), "src/features/theme/theme.css");
    const themeCss = readFileSync(themeCssPath, "utf8");
    expect(themeCss).toContain("[data-theme='light']");
    expect(themeCss).toContain("[data-theme='dark']");
    expect(themeCss).toContain("[data-contrast='high']");
    expect(themeCss).toContain("[data-reduced-motion='true']");
    expect(themeCss).toContain("@media (prefers-contrast: more)");
    expect(themeCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(themeCss).toContain('"Microsoft YaHei"');
    expect(themeCss).toContain('"PingFang SC"');

    for (const variableName of Object.values(CSS_VARIABLE_BY_COLOR_TOKEN)) {
      expect(themeCss, variableName).toContain(`${variableName}:`);
    }
  });

  it("字号阶梯仅有 compact/body/title 三档 UI 令牌，编辑器内容字号独立", () => {
    const uiSizes = Object.values(THEME_TOKEN_TABLE).map((tokens) => ({
      compact: tokens.typography.fontSizeCompact,
      body: tokens.typography.fontSizeBody,
      title: tokens.typography.fontSizeTitle,
    }));
    for (const sizes of uiSizes) {
      expect(sizes).toEqual({ compact: "12px", body: "14px", title: "16px" });
    }
    expect(getThemeTokens("light").typography.fontSizeEditor).toBe("16px");
    expect(CSS_VARIABLE_BY_TYPOGRAPHY_TOKEN.fontSizeCompact).toBe("--xi-font-size-compact");
    expect(themeCssText()).toContain("--xi-font-size-compact: 12px");
  });

  it("所有 CSS 文件只用三档 UI 字号与内容字号，不出现硬编码像素字号或 emoji", () => {
    const allowedValues = new Set([
      "var(--xi-font-size-compact)",
      "var(--xi-font-size-body)",
      "var(--xi-font-size-title)",
      "var(--xi-font-size-editor)",
    ]);
    const emojiPattern = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const cssFiles = listCssFiles(resolve(process.cwd(), "src"));
    expect(cssFiles.length).toBeGreaterThanOrEqual(14);
    expect(new Set(cssFiles.map((filePath) => resolve(filePath))).size).toBe(cssFiles.length);

    for (const filePath of cssFiles) {
      const content = readFileSync(filePath, "utf8");
      expect(content, filePath).not.toMatch(emojiPattern);
      for (const match of content.matchAll(/font-size:\s*([^;]+);/g)) {
        expect(allowedValues.has(match[1].trim()), `${filePath}: ${match[1]}`).toBe(true);
      }
    }
  });

  it("全局样式提供等宽数字类、双引擎细滚动条与可回退的浮层模糊，编辑器纸面不加模糊", () => {
    const themeCss = themeCssText();
    expect(themeCss).toContain(".xi-numeric");
    expect(themeCss).toContain("font-variant-numeric: tabular-nums");
    expect(themeCss).toContain("font-feature-settings: 'tnum' 1");
    expect(themeCss).toContain("scrollbar-width: thin");
    expect(themeCss).toContain("scrollbar-color:");
    expect(themeCss).toContain("::-webkit-scrollbar");
    expect(themeCss).toContain("width: 8px");
    expect(themeCss).toContain("::-webkit-scrollbar-thumb:hover");
    expect(themeCss).toContain("@supports ((backdrop-filter: blur(12px)) or (-webkit-backdrop-filter: blur(12px)))");
    expect(themeCss).toContain("-webkit-backdrop-filter: var(--xi-blur-surface)");
    expect(themeCss).toContain("[data-contrast='high']");
    expect(themeCss).toContain("[data-reduced-motion='true']");

    const shellCss = readFileSync(resolve(process.cwd(), "src/features/app-shell/AppShell.css"), "utf8");
    expect(shellCss).toContain("backdrop-filter: var(--xi-blur-surface)");
    const editorCss = readFileSync(resolve(process.cwd(), "src/features/editor/feature-ui.css"), "utf8");
    expect(editorCss).not.toContain("backdrop-filter");
    expect(editorCss).toContain("var(--xi-editor-paper");
  });

  it("语义徽章均有边框、文字色与底色双编码，高对比度下保留轮廓与文字", () => {
    const readCss = (relativePath: string) =>
      readFileSync(resolve(process.cwd(), relativePath), "utf8");
    const badgeBlocks = [
      { css: readCss("src/features/ai/ai-ui.css"), prefix: "ai-ui", modifiers: ["over", "within", "included", "excluded"] },
      { css: readCss("src/features/interaction/interaction.css"), prefix: "interaction-pane", modifiers: ["high", "low"] },
      { css: readCss("src/features/review/review-ui.css"), prefix: "review-ui", modifiers: ["warning", "info", "error"] },
    ];

    for (const badgeGroup of badgeBlocks) {
      for (const modifier of badgeGroup.modifiers) {
        const selectorIndex = badgeGroup.css.indexOf(`\n.${badgeGroup.prefix}__badge--${modifier} {`);
        expect(selectorIndex, modifier).toBeGreaterThan(-1);
        const blockEnd = badgeGroup.css.indexOf("}", selectorIndex);
        const declarationBlock = badgeGroup.css.slice(selectorIndex, blockEnd);
        expect(declarationBlock, modifier).toMatch(/border(-color)?:/);
        expect(declarationBlock, modifier).toMatch(/(^|\s)color:/);
        expect(declarationBlock, modifier).toContain("background:");
      }
    }

    expect(themeCssText()).toContain("--xi-border: var(--xi-text)");
    expect(themeCssText()).toContain("--xi-text-muted: var(--xi-text)");
  });

  it("高对比度手动切换同时提供 class 与 data 属性，且 theme.css 均有对应覆盖", () => {
    expect(HIGH_CONTRAST_CLASS).toBe("xi-high-contrast");
    expect(HIGH_CONTRAST_ATTRIBUTE).toBe("data-contrast");
    expect(contrastAttributes("high")).toEqual({
      className: "xi-high-contrast",
      "data-contrast": "high",
    });
    expect(contrastAttributes("normal")).toEqual({ className: "", "data-contrast": "normal" });

    const themeCss = themeCssText();
    expect(themeCss).toContain(".xi-high-contrast {");
    expect(themeCss).toContain("[data-contrast='high'],");
    expect(themeCss).toContain(".xi-high-contrast .xi-structure-health__metrics");
  });
});

function themeCssText(): string {
  return readFileSync(resolve(process.cwd(), "src/features/theme/theme.css"), "utf8");
}

function listCssFiles(rootDirectory: string): string[] {
  const discovered: string[] = [];
  for (const entry of readdirSync(rootDirectory, { withFileTypes: true })) {
    const entryPath = resolve(rootDirectory, entry.name);
    if (entry.isDirectory()) {
      discovered.push(...listCssFiles(entryPath));
    } else if (entry.isFile() && entry.name.endsWith(".css")) {
      discovered.push(entryPath);
    }
  }
  return discovered.sort();
}
