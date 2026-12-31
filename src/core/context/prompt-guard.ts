const INLINE_ROLE_MARKER_PATTERN =
  /\[INST\]|\[\/INST\]|<<SYS>>|<\/SYS>|<\|im_start\|>|<\|im_end\|>/gi;
const LINE_ROLE_MARKER_PATTERN =
  /(?:\r?\n|^)(Assistant:|System:|User:|###\s*(?:Instruction|System|Assistant)[ \t]*)/gi;

export interface WrappedManuscript {
  delimiter: string;
  wrappedText: string;
}

export function generateHighEntropyDelimiter(): string {
  // Web Crypto is available in both WebView and Node 19+; Math.random alone has
  // insufficient entropy for a boundary that must never occur in user prose.
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `XIOPUS_MANUSCRIPT_BOUNDARY_${hex.toUpperCase()}`;
}

function insertZeroWidthSpaces(text: string): string {
  // 按 Unicode 码点插入，避免把 emoji 与「𠮷」的 UTF-16 代理对拆成两个孤立码元。
  return Array.from(text, (character) => `${character}\u200B`).join('');
}

export function neutralizeRoleMarkers(text: string): string {
  // Split every recognized marker so it cannot be parsed as a control token while
  // remaining readable to a human reviewer in the context preview.
  const withoutInlineMarkers = text.replace(INLINE_ROLE_MARKER_PATTERN, insertZeroWidthSpaces);
  return withoutInlineMarkers.replace(LINE_ROLE_MARKER_PATTERN, (matched, markerText: string) => {
    const leadingWhitespace = matched.slice(0, matched.indexOf(markerText));
    return `${leadingWhitespace}${insertZeroWidthSpaces(markerText)}`;
  });
}

export function wrapManuscriptForPrompt(manuscriptText: string): WrappedManuscript {
  const delimiter = generateHighEntropyDelimiter();
  const safeText = neutralizeRoleMarkers(manuscriptText);
  return {
    delimiter,
    wrappedText: `${delimiter}\n${safeText}\n${delimiter}`,
  };
}

export interface TemplateVariableValidation {
  isValid: boolean;
  unknownVariableNames: string[];
}

export function validateTemplateVariables(
  template: string,
  allowedVariableNames: readonly string[],
): TemplateVariableValidation {
  const placeholderPattern = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
  const allowed = new Set(allowedVariableNames);
  const unknownVariableNames = new Set<string>();
  for (const match of template.matchAll(placeholderPattern)) {
    const variableName = match[1];
    if (!allowed.has(variableName)) {
      unknownVariableNames.add(variableName);
    }
  }
  return {
    isValid: unknownVariableNames.size === 0,
    unknownVariableNames: [...unknownVariableNames],
  };
}

export function renderTemplate(
  template: string,
  values: Record<string, string>,
  allowedVariableNames: readonly string[],
): string {
  const validation = validateTemplateVariables(template, allowedVariableNames);
  if (!validation.isValid) {
    throw new Error(`Unknown template variables: ${validation.unknownVariableNames.join(', ')}`);
  }
  const placeholderPattern = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
  // Values are inserted verbatim and never re-parsed as templates.
  return template.replace(placeholderPattern, (_, variableName: string) => values[variableName] ?? '');
}
