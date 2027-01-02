// 通过真实二进制的 window.__TAURI_INTERNALS__.invoke 驱动 IPC，
// 使 E2E 覆盖与前端 platformClient 相同的 Rust 命令，而不是在 Node 侧直接读 SQLite。
export interface E2EInvokeBridge {
  invoke(commandName: string, args?: Record<string, unknown>): Promise<unknown>;
  createUniqueSceneProject(title: string, text: string): Promise<{
    readonly project: E2ECreatedProject;
    readonly sceneId: string;
    readonly sceneRelativePath: string;
  }>;
}

// E2E 项目全部落在隔离项目根，与 discover_project_roots 的配置根一致。
export const E2E_PROJECTS_ROOT = process.env.XIOPUS_PROJECTS_ROOT ?? '';

export function getE2EInvokeBridge(): E2EInvokeBridge {
  // WebDriver 会把对象或裸字符串参数按元素引用协议转换，故只传 JSON 字符串，在 WebView 内还原。
  function invoke(commandName: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const encoded = JSON.stringify({ commandName, args });
    return browser.execute((payloadJson: string) => {
      const payload = JSON.parse(payloadJson) as { commandName: string; args: Record<string, unknown> };
      const internals = (
        window as unknown as {
          __TAURI_INTERNALS__?: { invoke?: (command: string, args: Record<string, unknown>) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__;
      if (internals?.invoke === undefined) {
        throw new Error('Tauri IPC bridge is unavailable in the WebView');
      }
      return internals.invoke(payload.commandName, payload.args);
    }, encoded) as Promise<unknown>;
  }

  return {
    invoke,
    async createUniqueSceneProject(title: string, text: string) {
      // UUID 与 create_project 在 WebView 内一次完成，避免 UUID 经 WebDriver 传回时丢类型。
      const created = await browser.execute((payloadJson: string) => {
        const payload = JSON.parse(payloadJson) as { title: string; projectsRoot: string };
        const internals = (
          window as unknown as {
            __TAURI_INTERNALS__?: { invoke?: (command: string, args: Record<string, unknown>) => Promise<unknown> };
          }
        ).__TAURI_INTERNALS__;
        if (internals?.invoke === undefined) {
          throw new Error('Tauri IPC bridge is unavailable in the WebView');
        }
        const invoke = internals.invoke;
        return (async () => {
          const project = await invoke('create_project', {
            title: payload.title,
            creationMode: 'novel',
            defaultFormatPresetId: 'novel-default',
            parentDirectory: payload.projectsRoot,
          });
          return { project, sceneId: crypto.randomUUID() };
        })();
      }, JSON.stringify({ title, projectsRoot: E2E_PROJECTS_ROOT })) as {
        project: E2ECreatedProject;
        sceneId: string;
      };

      const { project, sceneId } = created;
      const sceneRelativePath = `scenes/0001-${sceneId}.md`;
      await invoke('save_scene_text', {
        projectDirectory: project.projectDirectory,
        projectId: project.projectId,
        sceneId,
        sceneRelativePath,
        text,
      });

      let lastError: unknown = null;
      for (let attempt = 0; attempt < 15; attempt += 1) {
        try {
          await invoke('save_project_structure', {
            projectId: project.projectId,
            nodes: [
              {
                nodeId: sceneId,
                parentNodeId: null,
                levelKind: 'scene',
                displayTitle: sceneRelativePath,
                summary: '',
                status: 'concept',
                narrativeOrder: 1,
                sceneFileRelativePath: sceneRelativePath,
                formatPresetId: 'novel-default',
                writingMode: 'prose',
              },
            ],
          });
          await invoke('list_project_snapshots', { projectId: project.projectId, limit: 5 });
          return { project, sceneId, sceneRelativePath };
        } catch (error: unknown) {
          lastError = error;
          await browser.pause(100);
        }
      }
      throw lastError;
    },
  };
}

export interface E2ECreatedProject {
  readonly projectId: string;
  readonly title: string;
  readonly creationMode: string;
  readonly projectDirectory: string;
  readonly defaultFormatPresetId: string;
}

export interface E2ESnapshotPayload {
  readonly snapshot_id: string;
  readonly content_hash: string;
  readonly deduplicated: boolean;
  readonly created_at: string;
}

export interface E2ESnapshotListItem {
  readonly snapshotId: string;
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly label: string | null;
  readonly reason: string;
  readonly isLocked: boolean;
  readonly createdAt: string;
  readonly version: number;
}

export interface E2ESearchHit {
  readonly hitId: string;
  readonly sceneId: string;
  readonly scope: string;
  readonly matchedText: string;
  readonly snippet: string;
  readonly startUtf16Offset: number;
  readonly endUtf16Offset: number;
}

export interface E2ESearchResult {
  readonly hits: readonly E2ESearchHit[];
  readonly totalCount: number;
}
