import { z } from "zod";
import {
  DEFAULT_WORKSPACE_STATE,
  PersistedWorkspaceSchema,
  type PersistedWorkspace,
} from "./store-types";

export const WORKSPACE_STORAGE_KEY = "xiopus.workspace.preferences.v1";

/** 平台无关的键值存储接口；宿主注入 localStorage 适配器或内存适配器，不承载业务判断。 */
export interface WorkspaceStorageAdapter {
  readonly getItem: (key: string) => string | null;
  readonly setItem: (key: string, value: string) => void;
  readonly removeItem?: (key: string) => void;
}

export function createLocalStorageAdapter(): WorkspaceStorageAdapter | null {
  try {
    const globalStorage = globalThis.localStorage;
    if (globalStorage === undefined || globalStorage === null) {
      return null;
    }
    const testKey = `${WORKSPACE_STORAGE_KEY}.availability-check`;
    globalStorage.setItem(testKey, "1");
    globalStorage.removeItem(testKey);
    return {
      getItem: (key) => globalStorage.getItem(key),
      setItem: (key, value) => globalStorage.setItem(key, value),
      removeItem: (key) => globalStorage.removeItem(key),
    };
  } catch {
    // 隐私模式或禁用存储时回退到内存状态，不影响编辑与统计功能。
    return null;
  }
}

export function createMemoryStorageAdapter(): WorkspaceStorageAdapter {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

export const PersistedWorkspaceEnvelopeSchema = z.strictObject({
  schemaVersion: z.literal(1),
  payload: PersistedWorkspaceSchema,
});

export function extractPersistedWorkspace(state: {
  readonly themeName: PersistedWorkspace["themeName"];
  readonly editorPaper: PersistedWorkspace["editorPaper"];
  readonly panelCollapsed: PersistedWorkspace["panelCollapsed"];
  readonly activeView: PersistedWorkspace["activeView"];
  readonly dailyGoalWords: number;
  readonly dailyGoalMinutes: number | null;
  readonly dailyRecords: readonly PersistedWorkspace["dailyRecords"][number][];
}): PersistedWorkspace {
  return {
    version: 1,
    themeName: state.themeName,
    editorPaper: { ...state.editorPaper },
    panelCollapsed: { ...state.panelCollapsed },
    activeView: state.activeView,
    dailyGoalWords: state.dailyGoalWords,
    dailyGoalMinutes: state.dailyGoalMinutes,
    dailyRecords: state.dailyRecords.map((record) => ({ ...record })),
  };
}

/** 旧数据与该白名单无关的外来字段均在 safeParse 时丢弃，绝不写入或读回正文与密钥。 */
export function loadFromStorage(
  storage: WorkspaceStorageAdapter,
  key: string = WORKSPACE_STORAGE_KEY,
): PersistedWorkspace {
  const rawText = storage.getItem(key);
  if (rawText === null) {
    return extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE);
  }
  const parsedEnvelope = PersistedWorkspaceEnvelopeSchema.safeParse(safeParseJson(rawText));
  if (parsedEnvelope.success) {
    return parsedEnvelope.data.payload;
  }
  const parsedLegacy = PersistedWorkspaceSchema.safeParse(safeParseJson(rawText));
  if (parsedLegacy.success) {
    return parsedLegacy.data;
  }
  return extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE);
}

export function saveToStorage(
  storage: WorkspaceStorageAdapter,
  state: Parameters<typeof extractPersistedWorkspace>[0],
  key: string = WORKSPACE_STORAGE_KEY,
): PersistedWorkspace {
  const payload = extractPersistedWorkspace(state);
  storage.setItem(key, JSON.stringify({ schemaVersion: 1, payload }));
  return payload;
}

function safeParseJson(rawText: string): unknown {
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}
