import { useRef } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import {
  buildComponentHotkeyOptions,
  matchesKeymapEvent,
  shouldSuppressHotkeyDuringComposition,
  type CompositionState,
  type HotkeyPlatform,
  type KeymapRegistry,
} from "./keymap";

export interface CommandHotkeySettings {
  readonly compositionState?: CompositionState;
  readonly enableOnContentEditable?: boolean;
  readonly enableOnFormTags?: boolean;
  readonly preventDefault?: boolean;
}

export function useCommandHotkey(
  registry: KeymapRegistry,
  commandId: string,
  onTrigger: () => void,
  platform: HotkeyPlatform = "windows",
  settings: CommandHotkeySettings = {},
): void {
  const options = buildComponentHotkeyOptions(registry, commandId, settings);
  const binding = registry.findByCommandId(commandId);
  const triggerRef = useRef(onTrigger);
  triggerRef.current = onTrigger;

  useHotkeys(
    binding?.hotkey ?? "",
    (keyboardEvent) => {
      const compositionState = settings.compositionState ?? { isComposing: false };
      if (shouldSuppressHotkeyDuringComposition(keyboardEvent, compositionState)) {
        return;
      }
      if (
        binding !== undefined &&
        options.useKey &&
        !matchesKeymapEvent(
          {
            code: keyboardEvent.code,
            key: keyboardEvent.key,
            ctrlKey: keyboardEvent.ctrlKey,
            shiftKey: keyboardEvent.shiftKey,
            altKey: keyboardEvent.altKey,
            metaKey: keyboardEvent.metaKey,
            isComposing: keyboardEvent.isComposing,
            keyCode: keyboardEvent.keyCode,
          },
          binding.hotkey,
          platform,
        )
      ) {
        return;
      }
      triggerRef.current();
    },
    {
      enableOnContentEditable: options.enableOnContentEditable,
      enableOnFormTags: options.enableOnFormTags,
      preventDefault: options.preventDefault,
      useKey: options.useKey,
      scopes: options.scopes,
      description: options.description,
      ignoreEventWhen: options.ignoreEventWhen,
    },
  );
}
