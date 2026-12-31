import { describe, expect, it } from "vitest";
import { HotkeyParseError, type KeymapBinding } from "./keymap";
import {
  compileRuntimeBinding,
  createKeymapRuntime,
  isHotkeyRegistrationValid,
  type RuntimeKeyEvent,
} from "./keymap-runtime";

const windowsSaveEvent: RuntimeKeyEvent = {
  code: "KeyS",
  key: "s",
  ctrlKey: true,
  shiftKey: false,
  altKey: false,
  metaKey: false,
};

const macSaveEvent: RuntimeKeyEvent = {
  code: "KeyS",
  key: "s",
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: true,
};

describe("快捷键运行时编译与归一化", () => {
  it("Mod 在 Windows 与 macOS 分别归一化为 Ctrl 与 Meta", () => {
    const binding: KeymapBinding = { commandId: "scene.save", hotkey: "Mod-s" };
    expect(compileRuntimeBinding(binding, "windows")).toBe("global|ctrl+s");
    expect(compileRuntimeBinding(binding, "macos")).toBe("global|meta+s");

    const windowsRuntime = createKeymapRuntime([binding], "windows");
    const macRuntime = createKeymapRuntime([binding], "macos");
    expect(windowsRuntime.handleKeydown(windowsSaveEvent)).toMatchObject({ kind: "matched" });
    expect(windowsRuntime.handleKeydown(macSaveEvent)).toEqual({ kind: "unmatched" });
    expect(macRuntime.handleKeydown(macSaveEvent)).toMatchObject({ kind: "matched" });
    expect(macRuntime.handleKeydown(windowsSaveEvent)).toEqual({ kind: "unmatched" });
  });

  it("区分大小写语义：Mod-s 与 Mod-S 不会互相命中", () => {
    const runtime = createKeymapRuntime(
      [
        { commandId: "scene.save", hotkey: "Mod-s" },
        { commandId: "scene.saveAs", hotkey: "Mod-S" },
      ],
      "windows",
    );
    const saveAsEvent: RuntimeKeyEvent = { ...windowsSaveEvent, key: "S", shiftKey: true };

    expect(runtime.handleKeydown(windowsSaveEvent)).toMatchObject({
      kind: "matched",
      matches: [{ commandId: "scene.save" }],
    });
    expect(runtime.handleKeydown(saveAsEvent)).toMatchObject({
      kind: "matched",
      matches: [{ commandId: "scene.saveAs" }],
    });
  });

  it("Alt 与 Ctrl+Alt+Shift 组合精确匹配修饰键集合", () => {
    const runtime = createKeymapRuntime(
      [
        { commandId: "outline.promote", hotkey: "Alt+ArrowUp" },
        { commandId: "scene.duplicate", hotkey: "Ctrl+Alt+Shift+D" },
      ],
      "windows",
    );
    expect(
      runtime.handleKeydown({
        code: "ArrowUp",
        key: "ArrowUp",
        ctrlKey: false,
        shiftKey: false,
        altKey: true,
        metaKey: false,
      }),
    ).toMatchObject({ kind: "matched", matches: [{ commandId: "outline.promote" }] });
    expect(
      runtime.handleKeydown({
        code: "KeyD",
        key: "D",
        ctrlKey: true,
        shiftKey: true,
        altKey: true,
        metaKey: false,
      }),
    ).toMatchObject({ kind: "matched", matches: [{ commandId: "scene.duplicate" }] });
    expect(runtime.handleKeydown({ ...windowsSaveEvent, code: "KeyD", key: "d", altKey: true })).toEqual({
      kind: "unmatched",
    });
  });
});

describe("中文输入法组合期间与冲突拒绝", () => {
  it("composition 状态或 keyCode 229 / Process 一律跳过派发", () => {
    const runtime = createKeymapRuntime([{ commandId: "scene.save", hotkey: "Mod-s" }], "windows");
    expect(
      runtime.handleKeydown(windowsSaveEvent, { compositionState: { isComposing: true } }),
    ).toEqual({ kind: "composition-suppressed" });
    expect(runtime.handleKeydown({ ...windowsSaveEvent, keyCode: 229 })).toEqual({
      kind: "composition-suppressed",
    });
    expect(runtime.handleKeydown({ ...windowsSaveEvent, key: "Process", isComposing: true })).toEqual({
      kind: "composition-suppressed",
    });
  });

  it("冲突的绑定被拒绝进入派发表并报告冲突", () => {
    const runtime = createKeymapRuntime(
      [
        { commandId: "scene.save", hotkey: "Mod-s" },
        { commandId: "scene.saveDuplicate", hotkey: "Ctrl+s" },
        { commandId: "scene.focus", hotkey: "Mod-e" },
      ],
      "windows",
    );
    expect(runtime.conflicts).toHaveLength(1);
    expect(runtime.bindings.map((binding) => binding.commandId)).toEqual(["scene.focus"]);
    expect(runtime.handleKeydown(windowsSaveEvent)).toEqual({ kind: "unmatched" });
    expect(
      runtime.handleKeydown({
        code: "KeyE",
        key: "e",
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toMatchObject({ kind: "matched", matches: [{ commandId: "scene.focus" }] });
  });

  it("新注册绑定解析失败或与现有绑定冲突时返回 false", () => {
    const existing: KeymapBinding[] = [{ commandId: "scene.save", hotkey: "Mod-s" }];
    expect(isHotkeyRegistrationValid([{ commandId: "scene.find", hotkey: "Mod-f" }], existing)).toBe(true);
    expect(isHotkeyRegistrationValid([{ commandId: "scene.duplicate", hotkey: "Ctrl+s" }], existing)).toBe(false);
    expect(isHotkeyRegistrationValid([{ commandId: "scene.bad", hotkey: "Ctrl+Shift" }], existing)).toBe(false);
    expect(() => compileRuntimeBinding({ commandId: "scene.bad", hotkey: "Ctrl+Shift" }, "windows")).toThrow(
      HotkeyParseError,
    );
  });

  it("不同作用域的相同组合键互不冲突", () => {
    const runtime = createKeymapRuntime(
      [
        { commandId: "global.save", hotkey: "Mod-s" },
        { commandId: "editor.save", hotkey: "Mod-s", scope: "editor" },
      ],
      "windows",
    );
    expect(runtime.conflicts).toEqual([]);
    expect(runtime.handleKeydown(windowsSaveEvent, { scope: "global" })).toMatchObject({
      kind: "matched",
      matches: [{ commandId: "global.save" }],
    });
    expect(runtime.handleKeydown(windowsSaveEvent, { scope: "editor" })).toMatchObject({
      kind: "matched",
      matches: [{ commandId: "editor.save" }],
    });
  });
});
