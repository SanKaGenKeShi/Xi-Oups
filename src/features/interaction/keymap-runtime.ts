import {
  DEFAULT_KEYMAP_SCOPE,
  HotkeyParseError,
  combinationSignature,
  detectHotkeyConflicts,
  isImeCompositionKeyEvent,
  parseHotkeyString,
  resolveModifiers,
  type CompositionState,
  type HotkeyConflict,
  type KeymapBinding,
  type HotkeyPlatform,
} from "./keymap";

export interface RuntimeKeyEvent {
  readonly code?: string;
  readonly key?: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
}

export interface RuntimeCommandMatch {
  readonly binding: KeymapBinding;
  readonly commandId: string;
  readonly signature: string;
}

export type KeyboardRuntimeResult =
  | { readonly kind: "composition-suppressed" }
  | { readonly kind: "unmatched" }
  | { readonly kind: "matched"; readonly matches: readonly RuntimeCommandMatch[] };

export interface KeymapRuntime {
  readonly platform: HotkeyPlatform;
  readonly bindings: readonly KeymapBinding[];
  readonly conflicts: readonly HotkeyConflict[];
  readonly signatures: ReadonlyMap<string, readonly KeymapBinding[]>;
  handleKeydown: (
    event: RuntimeKeyEvent,
    settings?: { readonly compositionState?: CompositionState; readonly scope?: string },
  ) => KeyboardRuntimeResult;
  compileBinding: (binding: KeymapBinding) => string;
}

/**
 * Mod 依平台归一到物理修饰键后才生成签名；冲突绑定不进入派发表，
 * 避免两个命令对同一次 keydown 产生不确定执行顺序。
 */
export function compileRuntimeBinding(
  binding: KeymapBinding,
  platform: HotkeyPlatform,
): string {
  const parsed = parseHotkeyString(binding.hotkey);
  const modifiers = resolveModifiers(parsed.modifiers, platform);
  const keyPart = parsed.caseSensitive
    ? `case:${parsed.primaryKey.toUpperCase()}`
    : parsed.primaryKey.toLowerCase();
  return `${binding.scope ?? DEFAULT_KEYMAP_SCOPE}|${modifiers.join("+")}+${keyPart}`;
}

function normalizeEventKey(event: RuntimeKeyEvent): string | null {
  const codeKey =
    event.code === undefined
      ? null
      : (event.code
          .replace(/^(?:Key|Digit|Numpad)/, "")
          .replace(/^Arrow/, "arrow")
          .toLowerCase());
  const producedKey = event.key === undefined ? null : event.key.toLowerCase();
  return producedKey ?? codeKey;
}

function eventSignature(event: RuntimeKeyEvent, scope: string): string {
  const modifierOrder = ["ctrl", "alt", "shift", "meta"] as const;
  const modifiers = modifierOrder.filter((modifier) => {
    if (modifier === "ctrl") return event.ctrlKey;
    if (modifier === "alt") return event.altKey;
    if (modifier === "shift") return event.shiftKey;
    return event.metaKey;
  });
  const producedKey = event.key ?? "";
  const isCaseSensitiveLetter = /^[A-Z]$/.test(producedKey) && event.shiftKey;
  const keyPart = isCaseSensitiveLetter
    ? `case:${producedKey}`
    : (normalizeEventKey(event) ?? "").toLowerCase();
  return `${scope}|${modifiers.join("+")}+${keyPart}`;
}

export function createKeymapRuntime(
  bindings: readonly KeymapBinding[],
  platform: HotkeyPlatform = "windows",
): KeymapRuntime {
  const conflicts = detectHotkeyConflicts(bindings);
  const conflictedCommandIds = new Set<string>();
  for (const conflict of conflicts) {
    if (conflict.kind === "same-combination") {
      conflictedCommandIds.add(conflict.first.commandId);
      conflictedCommandIds.add(conflict.second.commandId);
    }
  }

  const signatures = new Map<string, readonly KeymapBinding[]>();
  const compiled = bindings.filter(
    (binding) => binding.enabled !== false && !conflictedCommandIds.has(binding.commandId),
  );

  for (const binding of compiled) {
    // 解析错误必须在构建期暴露，避免运行期 keydown 时才崩溃。
    const signature = compileRuntimeBinding(binding, platform);
    const existing = signatures.get(signature) ?? [];
    signatures.set(signature, [...existing, binding]);
  }

  return {
    platform,
    bindings: compiled,
    conflicts,
    signatures,
    compileBinding(binding) {
      return compileRuntimeBinding(binding, platform);
    },
    handleKeydown(event, settings = {}) {
      const compositionState = settings.compositionState ?? { isComposing: false };
      if (
        compositionState.isComposing ||
        isImeCompositionKeyEvent({
          key: event.key ?? "",
          isComposing: event.isComposing,
          keyCode: event.keyCode,
        })
      ) {
        return { kind: "composition-suppressed" };
      }
      const scope = settings.scope ?? DEFAULT_KEYMAP_SCOPE;
      const signature = eventSignature(event, scope);
      const matchedBindings = signatures.get(signature);
      if (matchedBindings === undefined || matchedBindings.length === 0) {
        return { kind: "unmatched" };
      }
      return {
        kind: "matched",
        matches: matchedBindings.map((binding) => ({
          binding,
          commandId: binding.commandId,
          signature,
        })),
      };
    },
  };
}

export function isHotkeyRegistrationValid(
  candidates: readonly KeymapBinding[],
  existing: readonly KeymapBinding[],
): boolean {
  const combined = [...existing, ...candidates];
  try {
    for (const binding of combined) {
      parseHotkeyString(binding.hotkey);
      combinationSignature(binding.hotkey);
    }
  } catch (error) {
    if (error instanceof HotkeyParseError) {
      return false;
    }
    throw error;
  }
  return detectHotkeyConflicts(combined).length === 0;
}
