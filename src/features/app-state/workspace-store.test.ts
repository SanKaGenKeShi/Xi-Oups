import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_WORKSPACE_STATE } from "./store-types";
import { createWorkspaceStore } from "./workspace-store";

const PROJECT_FIRST = "019b5f2c-0000-7000-8000-000000000001";
const PROJECT_SECOND = "019b5f2c-0000-7000-8000-000000000002";
const SCENE_OPENING = "019b5f2c-0000-7000-8000-000000000011";
const SCENE_CONFLICT = "019b5f2c-0000-7000-8000-000000000012";
const SCENE_ENDING = "019b5f2c-0000-7000-8000-000000000013";

describe("工作区界面状态", () => {
  let store: ReturnType<typeof createWorkspaceStore>;

  beforeEach(() => {
    store = createWorkspaceStore();
  });

  it("初始状态不含作品与场景，默认保存状态为已保存", () => {
    const state = store.getState();
    expect(state.currentProjectId).toBeNull();
    expect(state.currentSceneId).toBeNull();
    expect(state.openSceneIds).toEqual([]);
    expect(state.saveStatus).toBe("saved");
    expect(state.autonomyLevel).toBe(DEFAULT_WORKSPACE_STATE.autonomyLevel);
    expect(state.panels).toEqual(DEFAULT_WORKSPACE_STATE.panels);
  });

  it("切换作品会清空上一部作品的场景与标签，切换场景则加入打开列表且不重复", () => {
    const actions = store.getState();
    actions.selectProject(PROJECT_FIRST);
    actions.selectScene(SCENE_OPENING);
    actions.selectScene(SCENE_CONFLICT);
    actions.selectScene(SCENE_OPENING);
    actions.openScene(SCENE_ENDING);

    expect(store.getState().currentProjectId).toBe(PROJECT_FIRST);
    expect(store.getState().currentSceneId).toBe(SCENE_OPENING);
    expect(store.getState().openSceneIds).toEqual([SCENE_OPENING, SCENE_CONFLICT, SCENE_ENDING]);

    store.getState().selectProject(PROJECT_SECOND);
    expect(store.getState().currentProjectId).toBe(PROJECT_SECOND);
    expect(store.getState().currentSceneId).toBeNull();
    expect(store.getState().openSceneIds).toEqual([]);
  });

  it("关闭当前场景后回退到最近打开的另一个场景，关闭末个场景则清空当前场景", () => {
    store.getState().selectScene(SCENE_OPENING);
    store.getState().selectScene(SCENE_CONFLICT);
    store.getState().selectScene(SCENE_ENDING);

    store.getState().closeScene(SCENE_ENDING);
    expect(store.getState().currentSceneId).toBe(SCENE_CONFLICT);
    expect(store.getState().openSceneIds).toEqual([SCENE_OPENING, SCENE_CONFLICT]);

    store.getState().closeScene(SCENE_CONFLICT);
    store.getState().closeScene(SCENE_OPENING);
    expect(store.getState().currentSceneId).toBeNull();
    expect(store.getState().openSceneIds).toEqual([]);
  });

  it("各面板可独立开关，互不影响", () => {
    store.getState().togglePanel("structureTree");
    store.getState().setPanelVisible("characterCard", false);
    store.getState().setPanelVisible("aiAssistant", false);

    expect(store.getState().panels.structureTree).toBe(false);
    expect(store.getState().panels.characterCard).toBe(false);
    expect(store.getState().panels.aiAssistant).toBe(false);
    expect(store.getState().panels.contextSnapshot).toBe(true);
    expect(store.getState().panels.reviewQueue).toBe(true);

    store.getState().togglePanel("characterCard");
    expect(store.getState().panels.characterCard).toBe(true);
  });

  it("保存状态按有未保存更改 → 保存中 → 已保存流转，失败可显式标记", () => {
    store.getState().setSaveStatus("unsaved");
    expect(store.getState().saveStatus).toBe("unsaved");

    store.getState().setSaveStatus("saving");
    expect(store.getState().saveStatus).toBe("saving");

    store.getState().setSaveStatus("saved");
    expect(store.getState().saveStatus).toBe("saved");

    store.getState().setSaveStatus("error");
    expect(store.getState().saveStatus).toBe("error");
  });

  it("自主度可升降档，降级只允许往更低档位走", () => {
    expect(store.getState().setAutonomyLevel("L3")).toBe("applied");
    expect(store.getState().autonomyLevel).toBe("L3");
    expect(store.getState().setAutonomyLevel("L3")).toBe("unchanged");

    expect(store.getState().downgradeAutonomy("L2")).toBe("applied");
    expect(store.getState().autonomyLevel).toBe("L2");
    expect(store.getState().downgradeAutonomy("L4")).toBe("unchanged");
    expect(store.getState().autonomyLevel).toBe("L2");
    expect(store.getState().setAutonomyLevel("L1")).toBe("applied");
  });

  it("一键关闭降到 L0 纯手写并收起 AI 侧栏与待确认队列，保留结构树与角色卡", () => {
    store.getState().setAutonomyLevel("L4");
    store.getState().setPanelVisible("structureTree", false);
    store.getState().shutdownAutonomy();

    const state = store.getState();
    expect(state.autonomyLevel).toBe("L0");
    expect(state.panels.aiAssistant).toBe(false);
    expect(state.panels.reviewQueue).toBe(false);
    expect(state.panels.structureTree).toBe(false);
    expect(state.panels.characterCard).toBe(true);
    expect(state.panels.contextSnapshot).toBe(true);
  });

  it("降到 L0 同样收起 AI 相关面板，主题切换与重置回到默认状态", () => {
    store.getState().setAutonomyLevel("L3");
    expect(store.getState().downgradeAutonomy("L0")).toBe("applied");
    expect(store.getState().panels.aiAssistant).toBe(false);
    expect(store.getState().panels.reviewQueue).toBe(false);

    store.getState().setThemeName("dark");
    expect(store.getState().themeName).toBe("dark");

    store.getState().resetWorkspace();
    expect(store.getState()).toMatchObject(DEFAULT_WORKSPACE_STATE);
    expect(store.getState().panels).not.toBe(DEFAULT_WORKSPACE_STATE.panels);
  });

  it("外观与布局状态可切换并一键复位到默认纸色与面板折叠状态", () => {
    store.getState().setThemeName("dark");
    store.getState().setEditorPaper({
      fontSize: 18,
      lineHeight: 2,
      paperColor: "#1c1f25",
      pageWidth: 960,
    });
    store.getState().setPanelCollapsed("left", true);
    store.getState().setPanelCollapsed("right", true);
    store.getState().setActiveView("stats");

    expect(store.getState().themeName).toBe("dark");
    expect(store.getState().editorPaper.fontSize).toBe(18);
    expect(store.getState().panelCollapsed).toEqual({ left: true, right: true });
    expect(store.getState().activeView).toBe("stats");

    store.getState().resetWorkspace();
    expect(store.getState().themeName).toBe("light");
    expect(store.getState().editorPaper).toEqual(DEFAULT_WORKSPACE_STATE.editorPaper);
    expect(store.getState().panelCollapsed).toEqual({ left: false, right: false });
    expect(store.getState().activeView).toBe("writing");
  });

  it("每日目标与打卡同日累加，按日期去重", () => {
    store.getState().setDailyGoal({ words: 3000, minutes: 45 });
    store.getState().recordDailyCheckIn({ date: "2027-01-01", words: 500, minutes: 15 });
    store.getState().recordDailyCheckIn({ date: "2027-01-01", words: 700, minutes: 20 });
    store.getState().recordDailyCheckIn({ date: "2027-01-02", words: 900, minutes: 30 });

    expect(store.getState().dailyGoalWords).toBe(3000);
    expect(store.getState().dailyGoalMinutes).toBe(45);
    expect(store.getState().dailyRecords).toEqual([
      { date: "2027-01-01", words: 1200, minutes: 35 },
      { date: "2027-01-02", words: 900, minutes: 30 },
    ]);

    store.getState().setDailyGoal({ words: 2500 });
    expect(store.getState().dailyGoalMinutes).toBeNull();
  });

  it("loadFromStorage / saveToStorage 往返持久化外观布局与打卡，不落场景或密钥", () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        entries.set(key, value);
      },
    };
    const persistedStore = createWorkspaceStore({ storage });

    persistedStore.getState().selectScene(SCENE_OPENING);
    persistedStore.getState().setThemeName("dark");
    persistedStore.getState().setActiveView("stats");
    persistedStore.getState().setDailyGoal({ words: 2400, minutes: 30 });
    persistedStore.getState().recordDailyCheckIn({ date: "2027-01-01", words: 600, minutes: 20 });
    persistedStore.getState().saveToStorage();

    const rawJson = entries.get("xiopus.workspace.preferences.v1") ?? "";
    expect(rawJson).not.toContain(SCENE_OPENING);

    const restoredStore = createWorkspaceStore({ storage });
    restoredStore.getState().loadFromStorage();
    expect(restoredStore.getState().themeName).toBe("dark");
    expect(restoredStore.getState().activeView).toBe("stats");
    expect(restoredStore.getState().dailyGoalWords).toBe(2400);
    expect(restoredStore.getState().dailyRecords).toEqual([
      { date: "2027-01-01", words: 600, minutes: 20 },
    ]);
    expect(restoredStore.getState().currentSceneId).toBeNull();
  });
});
