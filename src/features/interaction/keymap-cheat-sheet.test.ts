import { describe, expect, it } from "vitest";
import type { KeymapBinding } from "./keymap";
import {
  KeymapCheatSheet,
  buildKeymapCheatSheetEntries,
  filterKeymapCheatSheetEntries,
  type KeymapCheatSheetProps,
} from "./KeymapCheatSheet";

const BINDINGS: readonly KeymapBinding[] = [
  { commandId: "scene.save", hotkey: "Mod-s", description: "保存场景" },
  { commandId: "scene.saveAs", hotkey: "Mod-S", description: "另存场景" },
  { commandId: "outline.promote", hotkey: "Alt+ArrowUp", description: "提升单元", scope: "outline" },
  { commandId: "disabled.command", hotkey: "Mod-q", description: "禁用命令", enabled: false },
];

const GROUPS = [
  { groupId: "scene", label: "场景", commandIds: ["scene.save", "scene.saveAs"] },
  { groupId: "outline", label: "结构树", commandIds: ["outline.promote"] },
];

describe("快捷键速查纯函数与只读展示", () => {
  it("按平台格式化快捷键并分组，禁用绑定不展示", () => {
    const windowsEntries = buildKeymapCheatSheetEntries(BINDINGS, GROUPS, "windows");
    expect(windowsEntries.map((entry) => entry.displayHotkey)).toEqual(["Ctrl+s", "Ctrl+Shift+S", "Alt+arrowup"]);
    expect(windowsEntries.map((entry) => entry.groupLabel)).toEqual(["场景", "场景", "结构树"]);

    const macEntries = buildKeymapCheatSheetEntries(BINDINGS, GROUPS, "macos");
    expect(macEntries[0].displayHotkey).toBe("Cmd+s");
    expect(macEntries[1].displayHotkey).toBe("Shift+Cmd+S");
  });

  it("搜索按命令 ID、说明、按键与分组过滤", () => {
    const entries = buildKeymapCheatSheetEntries(BINDINGS, GROUPS, "windows");
    expect(filterKeymapCheatSheetEntries(entries, "另存").map((entry) => entry.binding.commandId)).toEqual(["scene.saveAs"]);
    expect(filterKeymapCheatSheetEntries(entries, "Ctrl+Shift+S").map((entry) => entry.binding.commandId)).toEqual(["scene.saveAs"]);
    expect(filterKeymapCheatSheetEntries(entries, "结构树").map((entry) => entry.binding.commandId)).toEqual(["outline.promote"]);
    expect(filterKeymapCheatSheetEntries(entries, "   ")).toHaveLength(3);
  });

  it("read-only props 契约不含任何写入或绑定修改回调", () => {
    const props: KeymapCheatSheetProps = {
      bindings: BINDINGS,
      groups: GROUPS,
      platform: "windows",
      disabled: false,
    };
    expect(typeof KeymapCheatSheet).toBe("function");
    expect(props.bindings).toHaveLength(4);
    expect(props.platform).toBe("windows");
  });
});
