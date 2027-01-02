import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';
import { SceneSaveSerializer, type SceneWriteTarget } from '../features/editor-infra/scene-save-serializer';

Object.assign(globalThis, {
  window: {
    __TAURI_INTERNALS__: undefined as Record<string, unknown> | undefined,
    __TAURI_EVENT_PLUGIN_INTERNALS__: undefined as Record<string, unknown> | undefined,
    crypto: globalThis.crypto,
  },
});

beforeEach(() => clearMocks());
afterEach(() => clearMocks());

const target: SceneWriteTarget = {
  projectDirectory: 'D:/文稿/长夜录',
  projectId: '01950000-0000-7000-8000-000000000001',
  sceneRelativePath: 'scenes/0001-沈砚初遇.md',
};

function createDeferredSerializer() {
  const calls: Array<{ sceneId: string; text: string; sceneRelativePath: string }> = [];
  const resolvers: Array<() => void> = [];
  const rejecters: Array<(error: unknown) => void> = [];
  const serializer = new SceneSaveSerializer({
    debounceMs: 2500,
    transport: {
      saveSceneText: (request) => new Promise<void>((resolve, reject) => {
        calls.push({
          sceneId: request.sceneId,
          text: request.text,
          sceneRelativePath: request.target.sceneRelativePath,
        });
        resolvers.push(resolve);
        rejecters.push(reject);
      }),
    },
  });
  return { calls, resolvers, rejecters, serializer };
}

describe('场景级保存串行队列（供 use-workspace-data 使用）', () => {
  it('场景 A 未落盘即切场景 B，先 flush A 再写 B，旧防抖回调不会带新场景文本', async () => {
    const { calls, resolvers, serializer } = createDeferredSerializer();

    serializer.setActiveScene('scene-a');
    serializer.scheduleWrite({
      sceneId: 'scene-a',
      text: '甲稿',
      target: { ...target, sceneRelativePath: 'scenes/0001-沈砚初遇.md' },
    });
    serializer.setActiveScene('scene-b');
    serializer.scheduleWrite({
      sceneId: 'scene-b',
      text: '乙稿',
      target: { ...target, sceneRelativePath: 'scenes/0002-沈砚渡口.md' },
    });
    serializer.flushScene('scene-b');

    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ sceneId: 'scene-a', text: '甲稿' });
    resolvers[0]();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({
      sceneId: 'scene-b',
      text: '乙稿',
      sceneRelativePath: 'scenes/0002-沈砚渡口.md',
    });
    resolvers[1]();
    await serializer.flushAll();
  });

  it('同场景连续输入只落盘最新文本，乱序返回不覆盖真源', async () => {
    const clockTasks: (() => void)[] = [];
    const cancelSpy = vi.fn();
    const calls: string[] = [];
    const resolvers: (() => void)[] = [];
    const serializer = new SceneSaveSerializer({
      debounceMs: 2500,
      schedule: (task) => {
        clockTasks.push(task);
        return clockTasks.length;
      },
      cancelScheduled: cancelSpy,
      transport: {
        saveSceneText: (request) => new Promise<void>((resolve) => {
          calls.push(request.text);
          resolvers.push(resolve);
        }),
      },
    });

    serializer.scheduleWrite({ sceneId: 'scene-a', text: '沈砚初稿', target });
    serializer.scheduleWrite({ sceneId: 'scene-a', text: '沈砚终稿', target });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    clockTasks[clockTasks.length - 1]();
    await Promise.resolve();
    expect(calls).toEqual(['沈砚终稿']);
    resolvers[0]();
    await serializer.flushAll();
    expect(calls).toEqual(['沈砚终稿']);
  });

  it('显式 flush 在途写回按入队顺序串行，单次失败不阻断后续场景', async () => {
    const { calls, resolvers, rejecters, serializer } = createDeferredSerializer();

    const firstWrite = serializer.enqueue({ sceneId: 'scene-a', text: '第一次', target });
    const secondWrite = serializer.enqueue({ sceneId: 'scene-b', text: '第二次', target });
    await Promise.resolve();
    expect(calls).toEqual([{ sceneId: 'scene-a', text: '第一次', sceneRelativePath: target.sceneRelativePath }]);

    rejecters[0](new Error('磁盘暂时不可写'));
    await expect(firstWrite).rejects.toThrow('磁盘暂时不可写');
    await Promise.resolve();
    expect(calls[1]).toEqual({ sceneId: 'scene-b', text: '第二次', sceneRelativePath: target.sceneRelativePath });
    resolvers[1]();
    await secondWrite;
    await serializer.flushAll();
  });

  it('中文路径与两字人名文本在串行写回中保持 UTF-16 原样', async () => {
    const { calls, resolvers, serializer } = createDeferredSerializer();
    const chineseTarget: SceneWriteTarget = {
      ...target,
      sceneRelativePath: 'scenes/0001-沈宅／夜.md',
    };
    const sceneText = '沈砚拿起𠮷字玉佩，看向沈砚青。';

    serializer.setActiveScene('scene-a');
    serializer.scheduleWrite({ sceneId: 'scene-a', text: sceneText, target: chineseTarget });
    const writeOperation = serializer.flushScheduled('scene-a');
    await Promise.resolve();
    expect(calls).toEqual([{
      sceneId: 'scene-a',
      text: sceneText,
      sceneRelativePath: 'scenes/0001-沈宅／夜.md',
    }]);
    resolvers[0]();
    await writeOperation;
    await serializer.flushAll();
  });
});
