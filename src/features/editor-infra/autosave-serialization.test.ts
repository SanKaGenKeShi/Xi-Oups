import { describe, expect, it, vi } from "vitest";
import {
  AutosaveController,
  SceneSaveQueue,
  type SceneSaveTask,
} from "./autosave-controller";

interface DeferredSave {
  readonly sceneId: string;
  readonly sceneText: string;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

function createScheduledClock() {
  const tasks: { readonly task: () => void; readonly delayMs: number }[] = [];
  const cancelSpy = vi.fn();
  return {
    tasks,
    cancelSpy,
    schedule: (task: () => void, delayMs: number) => {
      tasks.push({ task, delayMs });
      return tasks.length;
    },
    cancelScheduled: (scheduledTask: unknown) => {
      cancelSpy(scheduledTask);
    },
    runLatest: () => {
      tasks[tasks.length - 1]?.task();
    },
  };
}

function createDeferredSaveQueue() {
  const calls: DeferredSave[] = [];
  const queue = new SceneSaveQueue({
    saveSceneText: (sceneId, sceneText) => new Promise<void>((resolve, reject) => {
      calls.push({ sceneId, sceneText, resolve, reject });
    }),
  });
  return { calls, queue };
}

describe("跨场景自动保存串行队列", () => {
  it("场景 A 输入未落盘即切场景 B，A 的防抖回调不会用 B 的文本写回 A", async () => {
    const clock = createScheduledClock();
    const saveSceneText = vi.fn<(...args: [string, string]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const queue = new SceneSaveQueue({
      saveSceneText,
      debounceMs: 2500,
      schedule: clock.schedule,
      cancelScheduled: clock.cancelScheduled,
    });

    queue.scheduleSceneText("scene-a", "甲稿");
    expect(clock.tasks).toHaveLength(1);
    queue.cancelScene("scene-a");
    expect(clock.cancelSpy).toHaveBeenCalledTimes(1);

    queue.scheduleSceneText("scene-b", "乙稿");
    clock.runLatest();
    await queue.flush();
    expect(saveSceneText.mock.calls).toEqual([["scene-b", "乙稿"]]);
  });

  it("切换期间 flush 与乱序返回按入队顺序落盘，单次失败不阻断后续场景", async () => {
    const { calls, queue } = createDeferredSaveQueue();

    const firstWrite = queue.enqueue({ sceneId: "scene-a", sceneText: "第一次" });
    const secondWrite = queue.enqueue({ sceneId: "scene-b", sceneText: "第二次" });
    const thirdWrite = queue.enqueue({ sceneId: "scene-b", sceneText: "第三次" });
    await Promise.resolve();

    expect(calls.map((call) => [call.sceneId, call.sceneText])).toEqual([
      ["scene-a", "第一次"],
    ]);

    calls[0].reject(new Error("磁盘暂时不可写"));
    await expect(firstWrite).rejects.toThrow("磁盘暂时不可写");
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ sceneId: "scene-b", sceneText: "第二次" });

    calls[1].resolve();
    await secondWrite;
    await Promise.resolve();
    expect(calls).toHaveLength(3);
    expect(calls[2]).toMatchObject({ sceneId: "scene-b", sceneText: "第三次" });
    calls[2].resolve();
    await thirdWrite;
    await queue.flush();
  });

  it("destroy pending 回收后按旧场景 ID 串行写入，不串到新场景", async () => {
    const { calls, queue } = createDeferredSaveQueue();
    const controllerA = new AutosaveController("甲初始", {
      saveText: vi.fn(),
      debounceMs: 2500,
      schedule: () => 1,
      cancelScheduled: () => {},
    });
    controllerA.notifyTextChanged("甲未落盘");
    const pendingText = controllerA.extractPendingText();
    controllerA.cancel();
    expect(pendingText).toBe("甲未落盘");

    const recoveredWrite = queue.enqueue({ sceneId: "scene-a", sceneText: pendingText! });
    const activeWrite = queue.enqueue({ sceneId: "scene-b", sceneText: "乙正文" });
    await Promise.resolve();
    expect(calls.map((call) => [call.sceneId, call.sceneText])).toEqual([
      ["scene-a", "甲未落盘"],
    ]);

    calls[0].resolve();
    await recoveredWrite;
    await Promise.resolve();
    expect(calls[1]).toMatchObject({ sceneId: "scene-b", sceneText: "乙正文" });
    calls[1].resolve();
    await activeWrite;
    await queue.flush();
  });

  it("防抖触发与显式 flush 竞争时，同一场景仅落盘最终文本一次", async () => {
    const clock = createScheduledClock();
    const saveSceneText = vi.fn<(...args: [string, string]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const queue = new SceneSaveQueue({
      saveSceneText,
      debounceMs: 2500,
      schedule: clock.schedule,
      cancelScheduled: clock.cancelScheduled,
    });

    queue.scheduleSceneText("scene-a", "草稿一");
    queue.scheduleSceneText("scene-a", "草稿二");
    expect(clock.cancelSpy).toHaveBeenCalledTimes(1);
    queue.flushDebounced("scene-a");
    await queue.flush();
    expect(saveSceneText.mock.calls).toEqual([["scene-a", "草稿二"]]);
  });

  it("中文路径与两字人名文本在串行写回中保持 UTF-16 原样", async () => {
    const sceneId = "01934f2a-7c10-7000-8000-000000000001";
    const sceneText = "内景 · 沈宅／夜\n沈砚拿起𠮷字玉佩，看向沈砚青。";
    const saveSceneText = vi.fn<(...args: [string, string]) => Promise<void>>()
      .mockResolvedValue(undefined);
    const queue = new SceneSaveQueue({ saveSceneText });
    const pendingTasks: SceneSaveTask[] = [
      { sceneId, sceneText },
      { sceneId: "01934f2a-7c10-7000-8000-000000000002", sceneText: "外景 · 渡口／晨\n沈砚上船。" },
    ];
    await Promise.all(pendingTasks.map((task) => queue.enqueue(task)));
    await queue.flush();
    expect(saveSceneText.mock.calls).toEqual(pendingTasks.map((task) => [task.sceneId, task.sceneText]));
  });
});
