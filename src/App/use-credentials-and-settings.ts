import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { createKeymapRuntime, type KeymapRuntime } from '../features/interaction/keymap-runtime';
import { platformClient } from '../platform';
import { KEYMAP_STORAGE_KEY, PROVIDER_IDS } from './shared';
import type { CredentialProviderStatus, EditorPaperSettings } from '../features/settings';
import type { KeymapBindingView } from '../features/editor/editor-ui';
import type { WorkspaceStore } from '../features/app-state/workspace-store';

export const DEFAULT_KEYMAP_BINDINGS = [
  { commandId: 'save-scene', label: '保存当前场景', hotkey: 'Mod+S', enabled: true },
  { commandId: 'focus-mode', label: '专注模式', hotkey: 'Mod+Shift+F', enabled: true },
  { commandId: 'insert-mention', label: '插入角色指称', hotkey: 'Mod+@', enabled: true },
  { commandId: 'quick-capture-material', label: '素材箱快速捕获', hotkey: 'Mod+Shift+K', enabled: true },
];

export function loadPersistedKeymapBindings(): typeof DEFAULT_KEYMAP_BINDINGS {
  try {
    const raw = window.localStorage.getItem(KEYMAP_STORAGE_KEY);
    if (raw === null) return DEFAULT_KEYMAP_BINDINGS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_KEYMAP_BINDINGS;
    const restored = parsed.flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null) return [];
      const candidate = entry as Record<string, unknown>;
      const defaultBinding = DEFAULT_KEYMAP_BINDINGS.find(
        (binding) => binding.commandId === candidate.commandId,
      );
      if (defaultBinding === undefined || typeof candidate.hotkey !== 'string' || candidate.hotkey.length === 0) {
        return [];
      }
      return [{
        ...defaultBinding,
        hotkey: candidate.hotkey,
        enabled: typeof candidate.enabled === 'boolean' ? candidate.enabled : defaultBinding.enabled,
      }];
    });
    return restored.length > 0 ? restored : DEFAULT_KEYMAP_BINDINGS;
  } catch {
    return DEFAULT_KEYMAP_BINDINGS;
  }
}

export interface CredentialsAndSettingsDeps {
  readonly project: { readonly projectId: string } | null;
  readonly workspaceStore: WorkspaceStore;
  readonly keymapRuntimeRef: { current: KeymapRuntime };
  readonly setIntegrityStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setCredentialStatusByProvider: Dispatch<SetStateAction<Record<string, CredentialProviderStatus>>>;
  readonly setCredentialDraftByProvider: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setSecretInputVisibleByProvider: Dispatch<SetStateAction<Record<string, boolean>>>;
  readonly setCustomBaseUrlByProvider: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setKeymapBindings: Dispatch<SetStateAction<typeof DEFAULT_KEYMAP_BINDINGS>>;
  readonly setEditorPaper: Dispatch<SetStateAction<EditorPaperSettings>>;
  readonly setEditorPaperApplied: Dispatch<SetStateAction<EditorPaperSettings>>;
  readonly setDailyGoalWords: Dispatch<SetStateAction<number>>;
  readonly setDailyGoalMinutes: Dispatch<SetStateAction<number | undefined>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
}

export function useCredentialsAndSettings(deps: CredentialsAndSettingsDeps) {
  const {
    project, workspaceStore, keymapRuntimeRef,
    setIntegrityStatusText, setCredentialStatusByProvider,
    setCredentialDraftByProvider, setSecretInputVisibleByProvider,
    setCustomBaseUrlByProvider, setKeymapBindings, setEditorPaper,
    setEditorPaperApplied, setDailyGoalWords, setDailyGoalMinutes,
    setSlotStatusText,
  } = deps;

  const handleIntegrityCheckRequested = useCallback(() => {
    if (project === null) {
      setIntegrityStatusText('请先打开或创建作品再执行完整性自检');
      return;
    }
    void platformClient.checkIndexIntegrity({ projectId: project.projectId })
      .then((result) => {
        setIntegrityStatusText(result.consistent
          ? '项目目录与索引一致，正文真源无偏差'
          : `索引不一致（${result.discrepancyCount} 处）：${result.detail}`);
      })
      .catch((error: unknown) => {
        setIntegrityStatusText(`完整性自检失败：${String(error)}`);
      });
  }, [project, setIntegrityStatusText]);

  const refreshProviderSecretStatuses = useCallback(() => {
    void Promise.all(PROVIDER_IDS.map((providerId) =>
      platformClient.getProviderSecretStatus({ providerId })
        .then((result) => ({ providerId, status: result }))
        .catch(() => ({ providerId, status: null })),
    )).then((entries) => {
      const statusMap: Record<string, CredentialProviderStatus> = {};
      for (const entry of entries) {
        if (entry.status !== null) {
          statusMap[entry.providerId] = {
            providerId: entry.status.providerId,
            displayName: entry.status.providerId,
            status: entry.status.status,
            fingerprint: entry.status.fingerprint ?? undefined,
          };
        }
      }
      setCredentialStatusByProvider(statusMap);
    });
  }, [setCredentialStatusByProvider]);

  const handleCredentialManageRequested = useCallback((providerId: string) => {
    setSecretInputVisibleByProvider((previous) => ({ ...previous, [providerId]: true }));
    refreshProviderSecretStatuses();
  }, [refreshProviderSecretStatuses, setSecretInputVisibleByProvider]);

  const handleSetProviderSecret = useCallback((providerId: string, secret: string) => {
    const trimmed = secret.trim();
    if (trimmed.length === 0) return;
    // 密钥只经单次 IPC 送入主进程凭据库，不写入 React 持久化状态、日志或项目文件。
    void platformClient.setProviderSecret({ providerId, secret: trimmed })
      .then((result) => {
        setCredentialStatusByProvider((previous) => ({
          ...previous,
          [providerId]: { providerId: result.providerId, displayName: result.providerId, status: result.status },
        }));
        setCredentialDraftByProvider((previous) => {
          const next = { ...previous };
          delete next[providerId];
          return next;
        });
        setSecretInputVisibleByProvider((previous) => ({ ...previous, [providerId]: false }));
        setSlotStatusText(`provider ${providerId} 密钥已存入系统凭据库（仅指纹可见）`);
      })
      .catch((error: unknown) => {
        setSlotStatusText(`provider ${providerId} 密钥保存失败：${String(error)}`);
      });
  }, [setCredentialDraftByProvider, setCredentialStatusByProvider, setSecretInputVisibleByProvider, setSlotStatusText]);

  const handleDeleteProviderSecret = useCallback((providerId: string) => {
    void platformClient.deleteProviderSecret({ providerId })
      .then((result) => {
        setCredentialStatusByProvider((previous) => ({
          ...previous,
          [providerId]: { providerId: result.providerId, displayName: result.providerId, status: result.status },
        }));
        setSecretInputVisibleByProvider((previous) => ({ ...previous, [providerId]: false }));
        setSlotStatusText(`provider ${providerId} 密钥已从系统凭据库删除`);
      })
      .catch((error: unknown) => {
        setSlotStatusText(`provider ${providerId} 密钥删除失败：${String(error)}`);
      });
  }, [setCredentialStatusByProvider, setSecretInputVisibleByProvider, setSlotStatusText]);

  const handlePersistKeymap = useCallback((bindings: readonly KeymapBindingView[]) => {
    const nextBindings: typeof DEFAULT_KEYMAP_BINDINGS = bindings.map((binding) => ({
      commandId: binding.commandId,
      label: binding.label,
      hotkey: binding.hotkey,
      enabled: binding.enabled,
    }));
    setKeymapBindings(nextBindings);
    keymapRuntimeRef.current = createKeymapRuntime(nextBindings);
    try {
      window.localStorage.setItem(KEYMAP_STORAGE_KEY, JSON.stringify(nextBindings));
      workspaceStore.saveToStorage();
    } catch {
      setSlotStatusText('快捷键绑定持久化失败：本地存储不可用');
    }
    setSlotStatusText(`快捷键运行时已更新：${keymapRuntimeRef.current.bindings.length} 条绑定（中文 IME composition 期间自动跳过）`);
  }, [keymapRuntimeRef, setKeymapBindings, setSlotStatusText, workspaceStore]);

  const handlePersistEditorPaper = useCallback((paper: EditorPaperSettings) => {
    setEditorPaper(paper);
    setEditorPaperApplied(paper);
  }, [setEditorPaper, setEditorPaperApplied]);

  const handleEditorPaperChange = useCallback((paper: EditorPaperSettings) => {
    setEditorPaper(paper);
    setEditorPaperApplied(paper);
    workspaceStore.setEditorPaper(paper);
  }, [setEditorPaper, setEditorPaperApplied, workspaceStore]);

  const handleTestProviderConnection = useCallback((providerId: string, baseUrl?: string) => {
    if (baseUrl !== undefined && !baseUrl.startsWith('https://')) {
      setSlotStatusText(`provider ${providerId} 的自定义 Base URL 必须为 https`);
      return;
    }
    void platformClient.testProviderConnection({
      providerId,
      customBaseUrl: baseUrl === undefined || baseUrl.length === 0 ? undefined : baseUrl,
    }).then((result) => {
      setSlotStatusText(
        `provider ${result.providerId} ${result.connected ? '已连接' : '未连接'}：${result.statusMessage}` +
        (result.latencyMs === null ? '' : ` · ${result.latencyMs}ms`),
      );
    }).catch((error: unknown) => {
      setSlotStatusText(`provider ${providerId} 连通性测试失败：${String(error)}`);
    });
  }, [setSlotStatusText]);

  const handleCustomBaseUrlChange = useCallback((providerId: string, baseUrl: string) => {
    if (baseUrl.length > 0 && !baseUrl.startsWith('https://')) {
      setSlotStatusText(`provider ${providerId} 的自定义 Base URL 必须为 https`);
      return;
    }
    setCustomBaseUrlByProvider((previous) => {
      const next = { ...previous };
      if (baseUrl.length === 0) delete next[providerId];
      else next[providerId] = baseUrl;
      return next;
    });
    setSlotStatusText(`provider ${providerId} 自定义 Base URL 已记录于当前会话`);
  }, [setCustomBaseUrlByProvider, setSlotStatusText]);

  const handleDailyGoalChange = useCallback((goal: { words: number; minutes?: number }) => {
    setDailyGoalWords(goal.words);
    setDailyGoalMinutes(goal.minutes);
    workspaceStore.setDailyGoal(goal);
  }, [setDailyGoalMinutes, setDailyGoalWords, workspaceStore]);

  return {
    handleIntegrityCheckRequested,
    refreshProviderSecretStatuses,
    handleCredentialManageRequested,
    handleSetProviderSecret,
    handleDeleteProviderSecret,
    handlePersistKeymap,
    handlePersistEditorPaper,
    handleEditorPaperChange,
    handleTestProviderConnection,
    handleCustomBaseUrlChange,
    handleDailyGoalChange,
  };
}
