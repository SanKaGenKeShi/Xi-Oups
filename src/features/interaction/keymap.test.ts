import { describe, expect, it } from "vitest";
import {
  HotkeyParseError,
  buildComponentHotkeyOptions,
  combinationSignature,
  createKeymapRegistry,
  detectHotkeyConflicts,
  formatHotkeyForPlatform,
  matchesKeymapEvent,
  parseHotkeyString,
  shouldSuppressHotkeyDuringComposition,
  transitionCompositionState,
  type KeymapBinding,
  type KeymapKeyboardEvent,
} from "./keymap";

const windowsShortcutSave: KeymapKeyboardEvent = {
  code: "KeyS",
  key: "s",
  ctrlKey: true,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  isComposing: false,
};

const windowsSaveAs: KeymapKeyboardEvent = {
  code: "KeyS",
  key: "S",
  ctrlKey: true,
  shiftKey: true,
  altKey: false,
  metaKey: false,
  isComposing: false,
};

describe("快捷键解析", () => {
  it("解析 Mod-s、Ctrl+Shift+K 与别名，并按平台展开 Mod", () => {
    const modSave = parseHotkeyString("Mod-s");
    expect(modSave.modifiers).toEqual(["mod"]);
    expect(modSave.resolvedModifiers).toEqual(["ctrl"]);
    expect(modSave.primaryKey).toBe("s");
    expect(modSave.caseSensitive).toBe(false);

    expect(parseHotkeyString("Ctrl+Shift+K").modifiers).toEqual(["ctrl", "shift"]);
    expect(parseHotkeyString("Cmd+Option+Escape").binding).toBe("meta+alt+escape");
    expect(formatHotkeyForPlatform("Mod-s", "windows")).toBe("Ctrl+s");
    expect(formatHotkeyForPlatform("Mod-s", "macos")).toBe("Cmd+s");
    expect(formatHotkeyForPlatform("Cmd-S", "windows")).toBe("Win+S");
  });

  it("拒绝空绑定、缺键与多主键", () => {
    expect(() => parseHotkeyString("   ")).toThrow(HotkeyParseError);
    expect(() => parseHotkeyString("Ctrl+")).toThrow(HotkeyParseError);
    expect(() => parseHotkeyString("Ctrl+Shift")).toThrow(HotkeyParseError);
    expect(() => parseHotkeyString("Ctrl+S+A")).toThrow(HotkeyParseError);
    expect(() => parseHotkeyString("Ctrl+S>Enter")).toThrow(HotkeyParseError);
  });
});

describe("Mod-s 与 Mod-S 的大小写语义", () => {
  it("解析后拥有不同签名，且匹配不同的键盘事件", () => {
    const lowercase = parseHotkeyString("Mod-s");
    const uppercase = parseHotkeyString("Mod-S");

    expect(lowercase.caseSensitive).toBe(false);
    expect(uppercase.caseSensitive).toBe(true);
    expect(uppercase.useKey).toBe(true);
    expect(combinationSignature("Mod-s")).not.toBe(combinationSignature("Mod-S"));

    expect(matchesKeymapEvent(windowsShortcutSave, "Mod-s", "windows")).toBe(true);
    expect(matchesKeymapEvent(windowsShortcutSave, "Mod-S", "windows")).toBe(false);
    expect(matchesKeymapEvent(windowsSaveAs, "Mod-S", "windows")).toBe(true);
    expect(matchesKeymapEvent(windowsSaveAs, "Mod-s", "windows")).toBe(false);
  });

  it("macOS 上 Mod 映射到 Meta 且同样区分大小写", () => {
    const macSave: KeymapKeyboardEvent = {
      code: "KeyS",
      key: "s",
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: true,
    };
    const macSaveAs: KeymapKeyboardEvent = { ...macSave, key: "S", shiftKey: true };

    expect(matchesKeymapEvent(macSave, "Mod-s", "macos")).toBe(true);
    expect(matchesKeymapEvent(macSaveAs, "Mod-S", "macos")).toBe(true);
    expect(matchesKeymapEvent(macSaveAs, "Mod-s", "macos")).toBe(false);
  });
});

describe("快捷键冲突检测与注册表", () => {
  it("检测同作用域同组合冲突，且忽略禁用绑定与不同作用域", () => {
    const bindings: KeymapBinding[] = [
      { commandId: "scene.save", hotkey: "Mod-s", description: "保存场景" },
      { commandId: "scene.saveAs", hotkey: "Mod-S", description: "另存场景" },
      { commandId: "editor.focus", hotkey: "Ctrl+s", scope: "editor" },
      { commandId: "conflict.save", hotkey: "Control+S", enabled: true },
      { commandId: "disabled.command", hotkey: "Mod-s", enabled: false },
    ];

    const conflicts = detectHotkeyConflicts(bindings);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].kind).toBe("same-combination");
    expect([conflicts[0].first.commandId, conflicts[0].second.commandId]).toEqual([
      "scene.save",
      "conflict.save",
    ]);
  });

  it("检测同一命令重复绑定，并支持按活动作用域过滤", () => {
    const bindings: KeymapBinding[] = [
      { commandId: "outline.move", hotkey: "Alt+ArrowUp", scope: "outline" },
      { commandId: "outline.move", hotkey: "Alt+ArrowDown", scope: "outline" },
    ];
    expect(detectHotkeyConflicts(bindings).map((conflict) => conflict.kind)).toEqual([
      "same-command",
    ]);
    expect(detectHotkeyConflicts(bindings, ["editor"])).toEqual([]);
  });

  it("注册表为不可变快照，不同构建互不干扰", () => {
    const first = createKeymapRegistry([{ commandId: "scene.save", hotkey: "Mod-s" }]);
    const second = createKeymapRegistry([
      { commandId: "scene.save", hotkey: "Mod-s" },
      { commandId: "scene.export", hotkey: "Cmd-S" },
    ]);

    expect(first.bindings).toHaveLength(1);
    expect(second.bindings).toHaveLength(2);
    expect(first.findByCommandId("scene.export")).toBeUndefined();
    expect(second.findByHotkey("Cmd-S", "global").map((binding) => binding.commandId)).toEqual([
      "scene.export",
    ]);
    expect(second.formatCommandForPlatform("scene.save", "macos")).toBe("Cmd+s");
    expect(buildComponentHotkeyOptions(first, "scene.save").enableOnContentEditable).toBe(false);
  });
});

describe("中文输入法组合期间的按键抑制", () => {
  it("组合状态与 keyCode 229 / Process 均抑制快捷键", () => {
    let composition = { isComposing: false };
    const plainKey = { key: "s", isComposing: false, keyCode: 83 };

    expect(shouldSuppressHotkeyDuringComposition(plainKey, composition)).toBe(false);
    composition = transitionCompositionState("start");
    expect(composition.isComposing).toBe(true);
    expect(shouldSuppressHotkeyDuringComposition(plainKey, composition)).toBe(true);
    expect(shouldSuppressHotkeyDuringComposition({ key: "Enter", isComposing: false, keyCode: 229 }, { isComposing: false })).toBe(true);
    expect(shouldSuppressHotkeyDuringComposition({ key: "Process", isComposing: false, keyCode: 0 }, { isComposing: false })).toBe(true);

    composition = transitionCompositionState("end");
    expect(composition.isComposing).toBe(false);
    expect(shouldSuppressHotkeyDuringComposition(plainKey, composition)).toBe(false);
  });

  it("组字期间的 Enter 或 Ctrl+s 不触发匹配", () => {
    const composingEnter: KeymapKeyboardEvent = {
      code: "Enter",
      key: "Process",
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      isComposing: true,
      keyCode: 229,
    };
    const composingSave: KeymapKeyboardEvent = {
      ...windowsShortcutSave,
      isComposing: true,
      keyCode: 229,
    };

    expect(matchesKeymapEvent(composingEnter, "Enter", "windows")).toBe(false);
    expect(matchesKeymapEvent(composingSave, "Mod-s", "windows")).toBe(false);
    expect(matchesKeymapEvent(windowsShortcutSave, "Mod-s", "windows")).toBe(true);
  });

  it("组件层默认不抢 CM6 输入，且抑制函数接入组字状态", () => {
    const registry = createKeymapRegistry([{ commandId: "scene.save", hotkey: "Mod-s" }]);
    const options = buildComponentHotkeyOptions(registry, "scene.save", {
      enableOnContentEditable: true,
      compositionState: { isComposing: true },
    });

    expect(options.enableOnContentEditable).toBe(true);
    expect(options.useKey).toBe(false);
    expect(options.ignoreEventWhen(windowsShortcutSave as unknown as KeyboardEvent)).toBe(true);
    expect(buildComponentHotkeyOptions(registry, "scene.save").enableOnContentEditable).toBe(false);
  });
});
