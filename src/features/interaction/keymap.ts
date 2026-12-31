export type HotkeyPlatform = "windows" | "macos";

function isMacOSPlatform(): boolean {
  return false;
}

export type CanonicalModifier = "ctrl" | "alt" | "shift" | "meta" | "mod";

export type ResolvedModifier = "ctrl" | "alt" | "shift" | "meta";

export const HOTKEY_MODIFIER_ALIASES: Readonly<Record<string, CanonicalModifier>> = {
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
  meta: "meta",
  cmd: "meta",
  command: "meta",
  win: "meta",
  super: "meta",
  mod: "mod",
};

const KEY_ALIASES: Readonly<Record<string, string>> = {
  esc: "escape",
  return: "enter",
  del: "delete",
  ins: "insert",
  space: "space",
  left: "arrowleft",
  right: "arrowright",
  up: "arrowup",
  down: "arrowdown",
  pageup: "pageup",
  pagedown: "pagedown",
  comma: ",",
  period: ".",
  slash: "/",
  semicolon: ";",
  quote: "'",
  bracketleft: "[",
  bracketright: "]",
  backslash: "\\",
  minus: "-",
  equal: "=",
  backquote: "`",
};

const KEY_CODE_PREFIXES = /^(?:key|digit|numpad)/;

export interface ParsedHotkey {
  readonly binding: string;
  readonly lowercase: string;
  readonly modifiers: readonly CanonicalModifier[];
  readonly resolvedModifiers: readonly ResolvedModifier[];
  readonly primaryKey: string;
  readonly caseSensitive: boolean;
  readonly useKey: boolean;
}

export class HotkeyParseError extends Error {
  constructor(binding: string, reason: string) {
    super(`无法解析快捷键「${binding}」：${reason}`);
    this.name = "HotkeyParseError";
  }
}

function splitModifierHyphenToken(rawToken: string): readonly string[] {
  const lowered = rawToken.trim().toLowerCase();
  const hyphenIndex = lowered.indexOf("-");
  if (hyphenIndex <= 0) {
    return [rawToken.trim()];
  }
  const prefix = lowered.slice(0, hyphenIndex);
  if (HOTKEY_MODIFIER_ALIASES[prefix] === undefined) {
    return [rawToken.trim()];
  }
  return [prefix, rawToken.trim().slice(hyphenIndex + 1)];
}

function normalizeKeyToken(rawToken: string): string | null {
  const lowered = rawToken.trim().toLowerCase();
  if (HOTKEY_MODIFIER_ALIASES[lowered] !== undefined) {
    return null;
  }
  const alias = KEY_ALIASES[lowered] ?? lowered.replace(KEY_CODE_PREFIXES, "");
  if (alias.length === 0 || /[\s+>,-]/.test(alias)) {
    return null;
  }
  return alias;
}

export function resolveModifiers(
  modifiers: readonly CanonicalModifier[],
  platform: HotkeyPlatform,
): readonly ResolvedModifier[] {
  const resolved = new Set<ResolvedModifier>();
  for (const modifier of modifiers) {
    if (modifier === "mod") {
      resolved.add(platform === "macos" ? "meta" : "ctrl");
    } else {
      resolved.add(modifier);
    }
  }
  return (["ctrl", "alt", "shift", "meta"] as const).filter((modifier) => resolved.has(modifier));
}

export function parseHotkeyString(binding: string): ParsedHotkey {
  const trimmed = binding.trim();
  if (trimmed.length === 0) {
    throw new HotkeyParseError(binding, "绑定字符串为空");
  }
  if (trimmed.includes(">") || trimmed.includes(",")) {
    throw new HotkeyParseError(binding, "暂不支持序列或逗号分隔的多重绑定");
  }

  const tokens = trimmed
    .split("+")
    .flatMap((token) => splitModifierHyphenToken(token))
    .map((token) => token.trim());
  if (tokens.some((token) => token.length === 0)) {
    throw new HotkeyParseError(binding, "组合键中存在空片段");
  }

  const modifierTokens: CanonicalModifier[] = [];
  const keyTokens: string[] = [];
  const rawKeyTokens: string[] = [];
  for (const token of tokens) {
    const canonicalModifier = HOTKEY_MODIFIER_ALIASES[token.toLowerCase()];
    if (canonicalModifier !== undefined) {
      if (!modifierTokens.includes(canonicalModifier)) {
        modifierTokens.push(canonicalModifier);
      }
      continue;
    }
    const normalizedKey = normalizeKeyToken(token);
    if (normalizedKey === null) {
      throw new HotkeyParseError(binding, `无效按键「${token}」`);
    }
    keyTokens.push(normalizedKey);
    rawKeyTokens.push(token);
  }

  if (keyTokens.length !== 1) {
    throw new HotkeyParseError(binding, "必须且只能包含一个非修饰键");
  }

  const primaryKey = keyTokens[0];
  const isUppercaseAsciiLetter = /^[A-Z]$/.test(rawKeyTokens[0]);
  const hasExplicitShift = modifierTokens.includes("shift");
  const hasMod = modifierTokens.includes("mod");
  const hasMeta = modifierTokens.includes("meta");
  const platformModifierIsMeta = hasMeta || (hasMod && isMacOSPlatform());
  const caseSensitive = isUppercaseAsciiLetter && (hasExplicitShift || hasMod || hasMeta);
  const canonicalModifiers = (["meta", "ctrl", "alt", "shift", "mod"] as const).filter(
    (modifier) =>
      modifierTokens.includes(modifier) ||
      (modifier === "shift" &&
        isUppercaseAsciiLetter &&
        (hasMod || hasMeta) &&
        !platformModifierIsMeta &&
        !hasExplicitShift),
  );
  const canonicalBinding = [
    ...canonicalModifiers,
    isUppercaseAsciiLetter ? primaryKey.toUpperCase() : primaryKey,
  ].join("+");

  return {
    binding: canonicalBinding,
    lowercase: canonicalBinding.toLowerCase(),
    modifiers: canonicalModifiers,
    resolvedModifiers: resolveModifiers(canonicalModifiers, "windows"),
    primaryKey,
    caseSensitive,
    useKey: caseSensitive,
  };
}

export function formatHotkeyForPlatform(binding: string, platform: HotkeyPlatform): string {
  const parsed = parseHotkeyString(binding);
  const resolved = resolveModifiers(parsed.modifiers, platform);
  const modifierLabels: Record<ResolvedModifier, string> = {
    ctrl: "Ctrl",
    alt: "Alt",
    shift: "Shift",
    meta: platform === "macos" ? "Cmd" : "Win",
  };
  const displayKey =
    parsed.caseSensitive && /^[a-z]$/.test(parsed.primaryKey)
      ? parsed.primaryKey.toUpperCase()
      : parsed.primaryKey;
  return [...resolved.map((modifier) => modifierLabels[modifier]), displayKey].join("+");
}

export interface KeymapBinding {
  readonly commandId: string;
  readonly hotkey: string;
  readonly scope?: string;
  readonly description?: string;
  readonly enabled?: boolean;
}

export type HotkeyConflictKind = "same-combination" | "same-command";

export interface HotkeyConflict {
  readonly first: KeymapBinding;
  readonly second: KeymapBinding;
  readonly kind: HotkeyConflictKind;
  readonly scope: string;
  readonly reason: string;
}

export const DEFAULT_KEYMAP_SCOPE = "global";

function bindingScope(binding: KeymapBinding): string {
  return binding.scope ?? DEFAULT_KEYMAP_SCOPE;
}

export function combinationSignature(
  binding: string,
  platform: HotkeyPlatform = "windows",
): string {
  const parsed = parseHotkeyString(binding);
  const modifiers = resolveModifiers(parsed.modifiers, platform);
  const keyPart = parsed.caseSensitive
    ? `case:${parsed.primaryKey.toUpperCase()}`
    : parsed.primaryKey.toLowerCase();
  return `${modifiers.join("+")}+${keyPart}`;
}

export function detectHotkeyConflicts(
  bindings: readonly KeymapBinding[],
  activeScopes?: readonly string[],
): readonly HotkeyConflict[] {
  const activeScopeSet = activeScopes === undefined ? null : new Set(activeScopes);
  const enabledBindings = bindings.filter((binding) => binding.enabled !== false);
  const conflicts: HotkeyConflict[] = [];

  for (let firstIndex = 0; firstIndex < enabledBindings.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < enabledBindings.length; secondIndex += 1) {
      const first = enabledBindings[firstIndex];
      const second = enabledBindings[secondIndex];
      const firstScope = bindingScope(first);
      const secondScope = bindingScope(second);
      const bothActive = (scope: string): boolean =>
        activeScopeSet === null || scope === DEFAULT_KEYMAP_SCOPE || activeScopeSet.has(scope);

      if (firstScope !== secondScope || !bothActive(firstScope) || !bothActive(secondScope)) {
        continue;
      }

      const sameCombination =
        combinationSignature(first.hotkey) === combinationSignature(second.hotkey);
      const sameCommand = first.commandId === second.commandId;
      if (!sameCombination && !sameCommand) {
        continue;
      }

      const kind: HotkeyConflictKind = sameCombination ? "same-combination" : "same-command";
      conflicts.push({
        first,
        second,
        kind,
        scope: firstScope,
        reason: sameCombination
          ? `命令「${first.commandId}」与「${second.commandId}」共用组合键 ${formatHotkeyForPlatform(first.hotkey, "windows")}`
          : `命令「${first.commandId}」在同一作用域绑定了多个快捷键`,
      });
    }
  }
  return conflicts;
}

export interface KeymapRegistry {
  readonly bindings: readonly KeymapBinding[];
  readonly conflicts: readonly HotkeyConflict[];
  findByCommandId: (commandId: string) => KeymapBinding | undefined;
  findByHotkey: (hotkey: string, scope?: string) => readonly KeymapBinding[];
  formatCommandForPlatform: (commandId: string, platform: HotkeyPlatform) => string | undefined;
}

/**
 * 注册表由调用方从设置读入并整体替换，不在模块级保存可变绑定表。
 */
export function createKeymapRegistry(bindings: readonly KeymapBinding[]): KeymapRegistry {
  const frozenBindings = bindings.map((binding) => ({ ...binding }));
  const conflicts = detectHotkeyConflicts(frozenBindings);

  return {
    bindings: frozenBindings,
    conflicts,
    findByCommandId(commandId) {
      return frozenBindings.find((binding) => binding.commandId === commandId);
    },
    findByHotkey(hotkey, scope = DEFAULT_KEYMAP_SCOPE) {
      const targetSignature = combinationSignature(hotkey);
      return frozenBindings.filter(
        (binding) =>
          bindingScope(binding) === scope &&
          combinationSignature(binding.hotkey) === targetSignature,
      );
    },
    formatCommandForPlatform(commandId, platform) {
      const binding = frozenBindings.find((candidate) => candidate.commandId === commandId);
      return binding === undefined ? undefined : formatHotkeyForPlatform(binding.hotkey, platform);
    },
  };
}

export interface CompositionState {
  readonly isComposing: boolean;
}

export function transitionCompositionState(
  phase: "start" | "end" | "cancel",
): CompositionState {
  return { isComposing: phase === "start" };
}

/**
 * 浏览器在中文 IME 组字期间以 keyCode 229 或 Process 表示尚未提交的按键，
 * 此时拦截 Enter/Escape/Mod-s 会吞掉候选词或误触保存，因此组字期一律抑制快捷键。
 */
export function isImeCompositionKeyEvent(
  event: Pick<KeymapKeyboardEvent, "key" | "isComposing" | "keyCode">,
): boolean {
  return (
    event.isComposing === true ||
    event.keyCode === 229 ||
    event.key === "Process" ||
    event.key === "Unidentified"
  );
}

export function shouldSuppressHotkeyDuringComposition(
  event: Pick<KeymapKeyboardEvent, "key" | "isComposing" | "keyCode">,
  compositionState: CompositionState,
): boolean {
  return compositionState.isComposing || isImeCompositionKeyEvent(event);
}

export interface KeymapKeyboardEvent {
  readonly code?: string;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
}

export function matchesKeymapEvent(
  event: KeymapKeyboardEvent,
  binding: string,
  platform: HotkeyPlatform,
  compositionState: CompositionState = { isComposing: false },
): boolean {
  if (shouldSuppressHotkeyDuringComposition(event, compositionState)) {
    return false;
  }
  const parsed = parseHotkeyString(binding);
  const resolved = resolveModifiers(parsed.modifiers, platform);
  if (
    event.ctrlKey !== resolved.includes("ctrl") ||
    event.altKey !== resolved.includes("alt") ||
    event.shiftKey !== resolved.includes("shift") ||
    event.metaKey !== resolved.includes("meta")
  ) {
    return false;
  }

  const normalizedCode = event.code === undefined ? "" : (KEY_ALIASES[event.code] ?? event.code.replace(KEY_CODE_PREFIXES, "").toLowerCase());
  const keyMatchesCode = normalizedCode === parsed.primaryKey;
  const keyMatchesProduced = parsed.caseSensitive
    ? event.key === parsed.primaryKey.toUpperCase()
    : event.key.toLowerCase() === parsed.primaryKey;
  return keyMatchesCode || keyMatchesProduced;
}

export interface ComponentHotkeyOptions {
  readonly enableOnContentEditable: boolean;
  readonly enableOnFormTags: boolean;
  readonly preventDefault: boolean;
  readonly useKey: boolean;
  readonly scopes: readonly string[];
  readonly description?: string;
  readonly ignoreEventWhen: (event: KeyboardEvent) => boolean;
}

export function buildComponentHotkeyOptions(
  registry: KeymapRegistry,
  commandId: string,
  settings: {
    readonly compositionState?: CompositionState;
    readonly enableOnContentEditable?: boolean;
    readonly enableOnFormTags?: boolean;
    readonly preventDefault?: boolean;
    readonly scope?: string;
  } = {},
): ComponentHotkeyOptions {
  const binding = registry.findByCommandId(commandId);
  const parsed = binding === undefined ? null : parseHotkeyString(binding.hotkey);
  const compositionState = settings.compositionState ?? { isComposing: false };
  const scope = settings.scope ?? (binding === undefined ? DEFAULT_KEYMAP_SCOPE : bindingScope(binding));

  return {
    enableOnContentEditable: settings.enableOnContentEditable ?? false,
    enableOnFormTags: settings.enableOnFormTags ?? false,
    preventDefault: settings.preventDefault ?? true,
    useKey: parsed?.useKey ?? false,
    scopes: [scope],
    description: binding?.description,
    ignoreEventWhen: (event) => shouldSuppressHotkeyDuringComposition(event, compositionState),
  };
}

