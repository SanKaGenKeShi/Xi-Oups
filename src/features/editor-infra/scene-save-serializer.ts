export interface SceneWriteTarget {
  readonly projectDirectory: string;
  readonly projectId: string;
  readonly sceneRelativePath: string;
}

export interface SceneWriteRequest {
  readonly sceneId: string;
  readonly text: string;
  readonly target: SceneWriteTarget;
}

export interface SceneWriteTransport {
  saveSceneText(request: SceneWriteRequest): Promise<void>;
}

export type SceneWriteScheduler = (task: () => void, delayMs: number) => unknown;
export type SceneWriteCanceller = (scheduledTask: unknown) => void;

function defaultCanceller(scheduledTask: unknown): void {
  clearTimeout(scheduledTask as ReturnType<typeof setTimeout>);
}

/**
 * 场景级保存序列化器：同场景以最新待写文本覆盖先写，跨场景按入队顺序串行提交，
 * 使切换场景时旧防抖回调不会携带新场景文本，也不会与后续写回并发覆写真源。
 */
export class SceneSaveSerializer {
  private readonly transport: SceneWriteTransport;
  private readonly debounceMs: number;
  private readonly schedule: SceneWriteScheduler;
  private readonly cancelScheduled: SceneWriteCanceller;
  private readonly debounceByScene = new Map<string, unknown>();
  private readonly latestByScene = new Map<string, SceneWriteRequest>();
  private inFlight: Promise<void> = Promise.resolve();
  private activeSceneId: string | null = null;

  constructor(options: {
    readonly transport: SceneWriteTransport;
    readonly debounceMs: number;
    readonly schedule?: SceneWriteScheduler;
    readonly cancelScheduled?: SceneWriteCanceller;
  }) {
    this.transport = options.transport;
    this.debounceMs = options.debounceMs;
    this.schedule = options.schedule ?? ((task, delayMs) => setTimeout(task, delayMs));
    this.cancelScheduled = options.cancelScheduled ?? defaultCanceller;
  }

  setActiveScene(sceneId: string | null): void {
    if (this.activeSceneId === sceneId) {
      return;
    }
    const previousSceneId = this.activeSceneId;
    this.activeSceneId = sceneId;
    if (previousSceneId !== null) {
      this.flushScene(previousSceneId);
    }
  }

  scheduleWrite(request: SceneWriteRequest): void {
    this.latestByScene.set(request.sceneId, request);
    const previousTask = this.debounceByScene.get(request.sceneId);
    if (previousTask !== undefined) {
      this.cancelScheduled(previousTask);
      this.debounceByScene.delete(request.sceneId);
    }
    const scheduledTask = this.schedule(() => {
      if (this.debounceByScene.get(request.sceneId) === scheduledTask) {
        this.debounceByScene.delete(request.sceneId);
      }
      this.flushScene(request.sceneId);
    }, this.debounceMs);
    this.debounceByScene.set(request.sceneId, scheduledTask);
  }

  cancelScene(sceneId: string): void {
    const scheduledTask = this.debounceByScene.get(sceneId);
    if (scheduledTask !== undefined) {
      this.cancelScheduled(scheduledTask);
      this.debounceByScene.delete(sceneId);
    }
    this.latestByScene.delete(sceneId);
  }

  flushScene(sceneId: string): Promise<void> {
    const scheduledTask = this.debounceByScene.get(sceneId);
    if (scheduledTask !== undefined) {
      this.cancelScheduled(scheduledTask);
      this.debounceByScene.delete(sceneId);
    }
    const request = this.latestByScene.get(sceneId);
    if (request === undefined) {
      return this.inFlight;
    }
    this.latestByScene.delete(sceneId);
    return this.enqueue(request);
  }

  flushScheduled(sceneId: string): Promise<void> {
    const request = this.latestByScene.get(sceneId);
    if (request === undefined) {
      return this.inFlight;
    }
    return this.flushScene(sceneId);
  }

  flushAll(): Promise<void> {
    for (const sceneId of [...this.debounceByScene.keys(), ...this.latestByScene.keys()]) {
      this.flushScene(sceneId);
    }
    return this.inFlight;
  }

  enqueue(request: SceneWriteRequest): Promise<void> {
    const previousInFlight = this.inFlight;
    let resolveWrite!: () => void;
    let rejectWrite!: (error: unknown) => void;
    const writeOperation = new Promise<void>((resolve, reject) => {
      resolveWrite = resolve;
      rejectWrite = reject;
    });
    this.inFlight = writeOperation.then(() => {}, () => {});
    previousInFlight.then(() => {
      Promise.resolve(this.transport.saveSceneText(request)).then(resolveWrite, rejectWrite);
    }, rejectWrite);
    return writeOperation;
  }
}
