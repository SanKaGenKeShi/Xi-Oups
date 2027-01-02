// wdio.conf.ts 的 specs 匹配 ./tests/e2e/**/*.e2e.ts，Mocha 提供 describe/it/expect 全局对象。
// 全部用例通过真实二进制的 Tauri IPC 驱动 Rust 命令，项目根由 wdio.conf.ts 固定在临时目录。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHINESE_MANUSCRIPT_SAMPLE, TWO_CHAR_PERSON_NAMES } from '../fixtures/chinese-manuscript';
import {
  getE2EInvokeBridge,
  type E2ECreatedProject,
  type E2ESearchResult,
  type E2ESnapshotListItem,
  type E2ESnapshotPayload,
} from '../fixtures/e2e-ipc';

const bridge = getE2EInvokeBridge();
const INITIAL_SCENE_TEXT = '沈砚把青瓷杯放在桌上。';

function saveScene(
  project: E2ECreatedProject,
  sceneId: string,
  sceneRelativePath: string,
  text: string,
): Promise<string> {
  return bridge.invoke('save_scene_text', {
    projectDirectory: project.projectDirectory,
    projectId: project.projectId,
    sceneId,
    sceneRelativePath,
    text,
  }) as Promise<string>;
}

function loadScene(projectDirectory: string, sceneRelativePath: string): Promise<string> {
  return bridge.invoke('load_scene_text', {
    projectDirectory,
    sceneRelativePath,
  }) as Promise<string>;
}

function createSnapshot(
  project: E2ECreatedProject,
  sceneId: string,
  label: string,
  reason: 'manual' | 'before_ai_acceptance' | 'before_restore',
): Promise<E2ESnapshotPayload> {
  return bridge.invoke('create_snapshot', {
    projectDirectory: project.projectDirectory,
    projectId: project.projectId,
    sceneId,
    label,
    reason,
  }) as Promise<E2ESnapshotPayload>;
}

function listSnapshots(projectId: string, sceneId: string): Promise<E2ESnapshotListItem[]> {
  return bridge.invoke('list_project_snapshots', {
    projectId,
    sceneId,
    limit: 50,
  }) as Promise<E2ESnapshotListItem[]>;
}

function restoreSnapshot(project: E2ECreatedProject, snapshotId: string): Promise<number> {
  return bridge.invoke('restore_snapshot', {
    projectDirectory: project.projectDirectory,
    projectId: project.projectId,
    snapshotId,
  }) as Promise<number>;
}

function searchManuscript(projectId: string, query: string): Promise<E2ESearchResult> {
  return bridge.invoke('search_manuscript', {
    args: {
      projectId,
      query,
      scopes: ['manuscript'],
      limit: 50,
    },
  }) as Promise<E2ESearchResult>;
}

describe('XiOpus 真机核心链路验收', () => {
  it('建作品、写中文场景并从磁盘回读，重启应用后仍可回读', async () => {
    const { project, sceneId, sceneRelativePath } = await bridge.createUniqueSceneProject(
      'E2E 建作品与回读',
      CHINESE_MANUSCRIPT_SAMPLE,
    );
    expect(await loadScene(project.projectDirectory, sceneRelativePath)).toBe(CHINESE_MANUSCRIPT_SAMPLE);
    expect(readFileSync(join(project.projectDirectory, sceneRelativePath), 'utf8')).toBe(
      CHINESE_MANUSCRIPT_SAMPLE,
    );

    // 真实关闭并重启同一个 debug 二进制，验证正文真源不依赖前端内存。
    await browser.reloadSession();
    await browser.waitUntil(
      async () => {
        try {
          return await browser.execute(() => document.readyState === 'complete' && document.getElementById('root') !== null);
        } catch {
          return false;
        }
      },
      { timeout: 30000, interval: 250, timeoutMsg: '重启后的 WebView2 工作台未在 30s 内就绪' },
    );
    await browser.pause(500);

    const reopenedBridge = getE2EInvokeBridge();
    expect(await reopenedBridge.invoke('load_scene_text', {
      projectDirectory: project.projectDirectory,
      sceneRelativePath,
    })).toBe(CHINESE_MANUSCRIPT_SAMPLE);
    void sceneId;
  });

  it('FTS5 两字中文人名检索命中 UTF-16 偏移且无误召回', async () => {
    const { project } = await bridge.createUniqueSceneProject('E2E 两字中文检索', CHINESE_MANUSCRIPT_SAMPLE);

    for (const personName of TWO_CHAR_PERSON_NAMES) {
      const result = await searchManuscript(project.projectId, personName);
      expect(result.totalCount).toBeGreaterThan(0);
      expect(result.hits.some((hit) => hit.matchedText === personName)).toBe(true);
      for (const hit of result.hits) {
        expect(hit.startUtf16Offset).toBeGreaterThanOrEqual(0);
        expect(hit.endUtf16Offset).toBeGreaterThan(hit.startUtf16Offset);
        expect(CHINESE_MANUSCRIPT_SAMPLE.slice(hit.startUtf16Offset, hit.endUtf16Offset)).toBe(
          hit.matchedText,
        );
      }
    }
    const unrelated = await searchManuscript(project.projectId, '铁盔');
    expect(unrelated.totalCount).toBe(0);
  });

  it('快照打点后修改正文，可回退到打点时的真源', async () => {
    const { project, sceneId, sceneRelativePath } = await bridge.createUniqueSceneProject(
      'E2E 快照打点与回退',
      INITIAL_SCENE_TEXT,
    );
    const revisedText = '沈砚把青瓷杯放在桌上，林清推门进来。';

    const snapshot = await createSnapshot(project, sceneId, 'E2E 打点', 'manual');
    expect(snapshot.snapshot_id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await listSnapshots(project.projectId, sceneId)).some((item) => item.snapshotId === snapshot.snapshot_id)).toBe(true);

    await saveScene(project, sceneId, sceneRelativePath, revisedText);
    expect(await loadScene(project.projectDirectory, sceneRelativePath)).toBe(revisedText);

    expect(await restoreSnapshot(project, snapshot.snapshot_id)).toBe(1);
    expect(await loadScene(project.projectDirectory, sceneRelativePath)).toBe(INITIAL_SCENE_TEXT);
    expect(readFileSync(join(project.projectDirectory, sceneRelativePath), 'utf8')).toBe(INITIAL_SCENE_TEXT);
  });

  it('建议块采纳前先留快照，撤销采纳后正文回到原样', async () => {
    const { project, sceneId, sceneRelativePath } = await bridge.createUniqueSceneProject(
      'E2E 建议块采纳与撤销',
      INITIAL_SCENE_TEXT,
    );
    const suggestedText = '沈砚把青瓷杯放在桌上，林清自门内走出。';

    const beforeAcceptance = await createSnapshot(project, sceneId, 'E2E 采纳前快照', 'before_ai_acceptance');

    // 采纳是单条写回真源的命令，必须在采纳前快照之后执行。
    await saveScene(project, sceneId, sceneRelativePath, suggestedText);
    expect(await loadScene(project.projectDirectory, sceneRelativePath)).toBe(suggestedText);
    const snapshots = await listSnapshots(project.projectId, sceneId);
    expect(snapshots.some((item) => item.snapshotId === beforeAcceptance.snapshot_id && item.reason === 'before_ai_acceptance')).toBe(true);

    // 撤销采纳前先留档，再按采纳前快照回退正文。
    const beforeUndo = await createSnapshot(project, sceneId, 'E2E 撤销采纳前留档', 'before_restore');
    expect(await restoreSnapshot(project, beforeAcceptance.snapshot_id)).toBe(1);
    expect(await loadScene(project.projectDirectory, sceneRelativePath)).toBe(INITIAL_SCENE_TEXT);
    expect((await listSnapshots(project.projectId, sceneId)).some((item) => item.snapshotId === beforeUndo.snapshot_id)).toBe(true);
  });

  it('导出正文落盘到隔离项目根内且内容与真源一致', async () => {
    const { project, sceneRelativePath } = await bridge.createUniqueSceneProject(
      'E2E 导出落盘',
      CHINESE_MANUSCRIPT_SAMPLE,
    );

    const exportPath = join(project.projectDirectory, 'exports', '第三章·夜雨.md');
    const returnedPath = await bridge.invoke('export_manuscript_file', {
      targetPath: exportPath,
      content: CHINESE_MANUSCRIPT_SAMPLE,
    });
    expect(returnedPath).toBe(exportPath);
    expect(readFileSync(exportPath, 'utf8')).toBe(CHINESE_MANUSCRIPT_SAMPLE);
    expect(await loadScene(project.projectDirectory, sceneRelativePath)).toBe(CHINESE_MANUSCRIPT_SAMPLE);
  });
});
