export const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 2500;

export interface EditorAppearanceSettings {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly paperColor: string;
  readonly pageWidth: number;
}

export type SaveTextCallback = (sceneText: string) => void | Promise<void>;

export interface AutosaveControllerOptions {
  debounceMs?: number;
  saveText: SaveTextCallback;
  schedule?: (task: () => void, delayMs: number) => unknown;
  cancelScheduled?: (scheduledTask: unknown) => void;
}

function defaultCancelScheduled(scheduledTask: unknown): void {
  clearTimeout(scheduledTask as ReturnType<typeof setTimeout>);
}

export class AutosaveController {
  readonly debounceMs: number;
  private readonly saveText: SaveTextCallback;
  private readonly schedule: (task: () => void, delayMs: number) => unknown;
  private readonly cancelScheduled: (scheduledTask: unknown) => void;
  private scheduledTask: unknown = null;
  private lastSavedText: string;
  private pendingText: string | null = null;

  constructor(initialText: string, options: AutosaveControllerOptions) {
    this.debounceMs = options.debounceMs ?? DEFAULT_AUTOSAVE_DEBOUNCE_MS;
    this.saveText = options.saveText;
    this.schedule = options.schedule ?? ((task, delayMs) => setTimeout(task, delayMs));
    this.cancelScheduled = options.cancelScheduled ?? defaultCancelScheduled;
    this.lastSavedText = initialText;
  }

  get isPending(): boolean {
    return this.scheduledTask !== null;
  }

  notifyTextChanged(sceneText: string): void {
    if (sceneText === this.lastSavedText && sceneText === this.pendingText) {
      return;
    }
    this.pendingText = sceneText;
    if (this.scheduledTask !== null) {
      this.cancelScheduled(this.scheduledTask);
      this.scheduledTask = null;
    }
    this.scheduledTask = this.schedule(() => {
      this.scheduledTask = null;
      void this.flush();
    }, this.debounceMs);
  }

  async flush(): Promise<void> {
    if (this.scheduledTask !== null) {
      this.cancelScheduled(this.scheduledTask);
      this.scheduledTask = null;
    }
    const textToSave = this.pendingText;
    if (textToSave === null || textToSave === this.lastSavedText) {
      return;
    }
    this.pendingText = null;
    await this.saveText(textToSave);
    this.lastSavedText = textToSave;
  }

  cancel(): void {
    if (this.scheduledTask !== null) {
      this.cancelScheduled(this.scheduledTask);
      this.scheduledTask = null;
    }
    this.pendingText = null;
  }
}
