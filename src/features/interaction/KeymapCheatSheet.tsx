import { useMemo, useState } from "react";
import { DEFAULT_KEYMAP_SCOPE, formatHotkeyForPlatform, type HotkeyPlatform, type KeymapBinding } from "./keymap";

export interface KeymapCommandGroup {
  readonly groupId: string;
  readonly label: string;
  readonly commandIds: readonly string[];
}

export interface KeymapCheatSheetProps {
  readonly bindings: readonly KeymapBinding[];
  readonly groups?: readonly KeymapCommandGroup[];
  readonly platform?: HotkeyPlatform;
  readonly disabled?: boolean;
}

export interface KeymapCheatSheetEntry {
  readonly binding: KeymapBinding;
  readonly displayHotkey: string;
  readonly groupLabel: string;
}

export function buildKeymapCheatSheetEntries(
  bindings: readonly KeymapBinding[],
  groups: readonly KeymapCommandGroup[] = [],
  platform: HotkeyPlatform = "windows",
): readonly KeymapCheatSheetEntry[] {
  const groupLabelById = new Map<string, string>();
  for (const group of groups) {
    for (const commandId of group.commandIds) {
      groupLabelById.set(commandId, group.label);
    }
  }
  return bindings
    .filter((binding) => binding.enabled !== false)
    .map((binding) => ({
      binding,
      displayHotkey: formatHotkeyForPlatform(binding.hotkey, platform),
      groupLabel: groupLabelById.get(binding.commandId) ?? "其他命令",
    }));
}

export function filterKeymapCheatSheetEntries(
  entries: readonly KeymapCheatSheetEntry[],
  query: string,
): readonly KeymapCheatSheetEntry[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return entries;
  }
  return entries.filter((entry) =>
    [entry.binding.commandId, entry.binding.description ?? "", entry.displayHotkey, entry.groupLabel]
      .some((field) => field.toLowerCase().includes(normalizedQuery)),
  );
}

function groupEntries(entries: readonly KeymapCheatSheetEntry[]): readonly [string, readonly KeymapCheatSheetEntry[]][] {
  const byGroup = new Map<string, KeymapCheatSheetEntry[]>();
  for (const entry of entries) {
    const existing = byGroup.get(entry.groupLabel) ?? [];
    existing.push(entry);
    byGroup.set(entry.groupLabel, existing);
  }
  return [...byGroup.entries()];
}

export function KeymapCheatSheet({
  bindings,
  groups = [],
  platform = "windows",
  disabled = false,
}: KeymapCheatSheetProps) {
  const [query, setQuery] = useState("");
  const entries = useMemo(
    () => buildKeymapCheatSheetEntries(bindings, groups, platform),
    [bindings, groups, platform],
  );
  const filtered = useMemo(() => filterKeymapCheatSheetEntries(entries, query), [entries, query]);
  const grouped = useMemo(() => groupEntries(filtered), [filtered]);

  return (
    <section className="interaction-pane" aria-label="快捷键速查">
      <header className="interaction-pane__header">
        <h3>快捷键速查</h3>
        <span className="interaction-pane__hint">
          只读展示当前快捷键与命令分组，不改动绑定或正文真源
        </span>
      </header>

      <label>
        搜索命令、说明或按键
        <input
          type="search"
          aria-label="搜索快捷键"
          value={query}
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <p className="interaction-pane__hint">
        显示 <span className="xi-numeric">{filtered.length}</span> / <span className="xi-numeric">{entries.length}</span> 条绑定
      </p>

      {filtered.length === 0 ? (
        <p className="interaction-pane__hint">无匹配快捷键</p>
      ) : (
        grouped.map(([groupLabel, groupEntriesForLabel]) => (
          <div className="interaction-pane__section" key={groupLabel}>
            <h4>{groupLabel}</h4>
            <ul className="review-queue-pane__list">
              {groupEntriesForLabel.map((entry) => (
                <li key={`${entry.binding.scope ?? DEFAULT_KEYMAP_SCOPE}-${entry.binding.commandId}-${entry.displayHotkey}`}>
                  <span className="xi-numeric">{entry.displayHotkey}</span> · {entry.binding.commandId}
                  {entry.binding.description !== undefined && ` · ${entry.binding.description}`}
                  {entry.binding.scope !== undefined && entry.binding.scope !== DEFAULT_KEYMAP_SCOPE &&
                    ` · 作用域 ${entry.binding.scope}`}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
