export const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 2500;

export interface EditorAppearanceSettings {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly paperColor: string;
  readonly pageWidth: number;
}

export type SaveTextCallback = (sceneText: string) => void | Promise<void>;
export type SaveSceneTextCallback = (sceneId: string, sceneText: string) => void | Promise<void>;

export interface AutosaveControllerOptions {
  debounceMs?: number;
  saveText: SaveTextCallback;
  schedule?: (task: () => void, delayMs: number) => unknown;
  cancelScheduled?: (scheduledTask: unknown) => void;
}

export interface SceneSaveTask {
  readonly sceneId: string;
  readonly sceneText: string;
}

export interface SceneSaveQueueOptions {
  readonly saveSceneText: SaveSceneTextCallback;
  readonly debounceMs?: number;
  readonly schedule?: (task: () => void, delayMs: number) => unknown;
  readonly cancelScheduled?: (scheduledTask: unknown) => void;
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
  private activeFlush: Promise<void> | null = null;
  private activeFlushText: string | null = null;
  private ignoredExternalText: string | null = null;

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
    if (sceneText === this.ignoredExternalText) {
      this.ignoredExternalText = null;
      return;
    }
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

  extractPendingText(): string | null {
    const pendingText = this.pendingText;
    this.pendingText = null;
    return pendingText;
  }

  async flush(extractedText?: string | null): Promise<void> {
    if (this.scheduledTask !== null) {
      this.cancelScheduled(this.scheduledTask);
      this.scheduledTask = null;
    }
    // 同一场景的保存必须串行：并发写回会让旧文本的慢请求覆盖较新文本。
    while (this.activeFlush !== null) {
      await this.activeFlush;
    }
    const textToSave = extractedText === undefined ? this.pendingText : extractedText;
    if (textToSave === null || textToSave === this.lastSavedText || textToSave === this.activeFlushText) {
      return;
    }
    this.pendingText = null;
    this.activeFlushText = textToSave;
    let finishFlush!: () => void;
    this.activeFlush = new Promise<void>((resolve) => {
      finishFlush = resolve;
    });
    const saveCall = this.saveText(textToSave);
    try {
      await saveCall;
      this.lastSavedText = textToSave;
    } catch (error) {
      this.pendingText = textToSave;
      throw error;
    } finally {
      this.activeFlushText = null;
      this.activeFlush = null;
      finishFlush();
    }
  }

  resetBaseline(previousText: string, nextText: string): void {
    this.pendingText = previousText;
    this.lastSavedText = previousText;
    this.ignoredExternalText = nextText;
  }

  cancel(): void {
    if (this.scheduledTask !== null) {
      this.cancelScheduled(this.scheduledTask);
      this.scheduledTask = null;
    }
    this.pendingText = null;
  }
}

/**
 * 跨场景保存串行队列：任何时刻只有一个 saveSceneText 在途，
 * 并按入队顺序落盘，避免切场景时旧防抖回调或乱序返回覆写真源。
 */
export class SceneSaveQueue {
  readonly debounceMs: number;
  private readonly saveSceneText: SaveSceneTextCallback;
  private readonly schedule: (task: () => void, delayMs: number) => unknown;
  private readonly cancelScheduled: (scheduledTask: unknown) => void;
  private readonly debounceByScene = new Map<string, unknown>();
  private readonly latestByScene = new Map<string, string>();
  private tail: Promise<void> = Promise.resolve();

  constructor(options: SceneSaveQueueOptions) {
    this.saveSceneText = options.saveSceneText;
    this.debounceMs = options.debounceMs ?? DEFAULT_AUTOSAVE_DEBOUNCE_MS;
    this.schedule = options.schedule ?? ((task, delayMs) => setTimeout(task, delayMs));
    this.cancelScheduled = options.cancelScheduled ?? defaultCancelScheduled;
  }

  scheduleSceneText(sceneId: string, sceneText: string): void {
    this.latestByScene.set(sceneId, sceneText);
    const previousTask = this.debounceByScene.get(sceneId);
    if (previousTask !== undefined) {
      this.cancelScheduled(previousTask);
    }
    this.debounceByScene.set(sceneId, this.schedule(() => {
      this.debounceByScene.delete(sceneId);
      const latestText = this.latestByScene.get(sceneId);
      if (latestText === undefined) {
        return;
      }
      this.latestByScene.delete(sceneId);
      void this.enqueue({ sceneId, sceneText: latestText });
    }, this.debounceMs));
  }

  cancelScene(sceneId: string): void {
    const scheduledTask = this.debounceByScene.get(sceneId);
    if (scheduledTask !== undefined) {
      this.cancelScheduled(scheduledTask);
      this.debounceByScene.delete(sceneId);
    }
    this.latestByScene.delete(sceneId);
  }

  flushDebounced(sceneId: string): void {
    const scheduledTask = this.debounceByScene.get(sceneId);
    if (scheduledTask !== undefined) {
      this.cancelScheduled(scheduledTask);
      this.debounceByScene.delete(sceneId);
    }
    const latestText = this.latestByScene.get(sceneId);
    if (latestText === undefined) {
      return;
    }
    this.latestByScene.delete(sceneId);
    void this.enqueue({ sceneId, sceneText: latestText });
  }

  enqueue(task: SceneSaveTask): Promise<void> {
    const previousTail = this.tail;
    let resolveSave!: () => void;
    let rejectSave!: (error: unknown) => void;
    const saveOperation = new Promise<void>((resolve, reject) => {
      resolveSave = resolve;
      rejectSave = reject;
    });
    // 单次写失败不能卡死后续场景的保存，错误仍回传给显式 flush 的调用方。
    this.tail = saveOperation.then(() => {}, () => {});
    previousTail.then(() => {
      Promise.resolve(this.saveSceneText(task.sceneId, task.sceneText)).then(resolveSave, rejectSave);
    }, rejectSave);
    return saveOperation;
  }

  flush(): Promise<void> {
    return this.tail;
  }
}
