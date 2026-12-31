import { describe, expect, it } from "vitest";
import { DEFAULT_WORKSPACE_STATE, PersistedWorkspaceSchema } from "./store-types";
import {
  PersistedWorkspaceEnvelopeSchema,
  WORKSPACE_STORAGE_KEY,
  createMemoryStorageAdapter,
  extractPersistedWorkspace,
  loadFromStorage,
  saveToStorage,
} from "./workspace-persistence";

describe("工作区外观与打卡持久化边界", () => {
  it("往返保存只落外观布局与目标打卡白名单，绝不含正文、密钥与运行态场景", () => {
    const storage = createMemoryStorageAdapter();
    const saved = saveToStorage(storage, {
      ...extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE),
      themeName: "dark",
      editorPaper: { fontSize: 18, lineHeight: 2, paperColor: "#1c1f25", pageWidth: 900 },
      activeView: "stats",
      dailyGoalWords: 3000,
      dailyGoalMinutes: 60,
      dailyRecords: [{ date: "2027-01-01", words: 1200, minutes: 35 }],
    });

    const rawJson = storage.getItem(WORKSPACE_STORAGE_KEY);
    expect(rawJson).not.toBeNull();
    expect(rawJson).not.toContain("019b5f2c");
    expect(rawJson).not.toContain("L4");
    expect(rawJson).not.toContain("authorization");
    expect(saved.themeName).toBe("dark");
    expect(saved.activeView).toBe("stats");

    const loaded = loadFromStorage(storage);
    expect(loaded).toEqual(saved);
    expect(loaded.dailyRecords).toEqual([{ date: "2027-01-01", words: 1200, minutes: 35 }]);
  });

  it("旧版无 envelope 的扁平数据可兼容读取，未知字段与安全令牌字符串被丢弃", () => {
    const storage = createMemoryStorageAdapter();
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
      themeName: "dark",
      activeView: "characters",
      dailyGoalWords: 1500,
      dailyGoalMinutes: 25,
      dailyRecords: [{ date: "2026-12-31", words: 800, minutes: 20 }],
      sceneText: "这是正文真源，禁止写入本地存储",
      apiKey: "sk-should-never-be-persisted",
    }));

    const loaded = loadFromStorage(storage);
    expect(loaded.themeName).toBe("dark");
    expect(loaded.activeView).toBe("characters");
    expect(loaded.dailyGoalWords).toBe(1500);
    expect(loaded.dailyGoalMinutes).toBe(25);
    expect(loaded.dailyRecords).toEqual([{ date: "2026-12-31", words: 800, minutes: 20 }]);
    expect(JSON.stringify(loaded)).not.toContain("正文真源");
    expect(JSON.stringify(loaded)).not.toContain("sk-should-never-be-persisted");
  });

  it("损坏 JSON、未来版本与非法枚举安全回退到默认外观与目标", () => {
    const storage = createMemoryStorageAdapter();
    storage.setItem(WORKSPACE_STORAGE_KEY, "{not-json");
    expect(loadFromStorage(storage)).toEqual(extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE));

    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ schemaVersion: 99, payload: {} }));
    expect(loadFromStorage(storage)).toEqual(extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE));

    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      themeName: "neon",
      activeView: "unknown-view",
      dailyGoalWords: -5,
      dailyRecords: [{ date: "2027-01-01", words: -1, minutes: 0 }],
    }));
    expect(PersistedWorkspaceEnvelopeSchema.safeParse(JSON.parse(storage.getItem(WORKSPACE_STORAGE_KEY)!)).success).toBe(false);
    expect(loadFromStorage(storage)).toEqual(extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE));
  });

  it("超长记录与非法日期记录在 Zod 校验边界被过滤", () => {
    const invalidRecords = Array.from({ length: 401 }, (_, index) => ({
      date: `2027-01-${String((index % 28) + 1).padStart(2, "0")}`,
      words: 10,
      minutes: 1,
    }));
    const parsed = PersistedWorkspaceSchema.safeParse({
      ...extractPersistedWorkspace(DEFAULT_WORKSPACE_STATE),
      dailyRecords: [...invalidRecords, { date: "2027/01/01", words: 5, minutes: 1 }],
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    expect(parsed.data.dailyRecords.length).toBeLessThanOrEqual(400);
    expect(parsed.data.dailyRecords.every((record) => /^\d{4}-\d{2}-\d{2}$/.test(record.date))).toBe(true);
  });
});
