import { create } from "zustand";
import type { AutonomyLevel } from "../../core/automation/autonomy-policy";
import {
  DEFAULT_PANEL_VISIBILITY,
  DEFAULT_WORKSPACE_STATE,
  canDowngradeAutonomy,
  panelsAfterAutonomyShutdown,
  type ActiveView,
  type AutonomyChangeResult,
  type DailyCheckInRecord,
  type EditorPaper,
  type PanelCollapsed,
  type PanelVisibility,
  type SaveStatus,
  type ThemeName,
  type WorkspaceState,
} from "./store-types";
import {
  createLocalStorageAdapter,
  loadFromStorage,
  saveToStorage,
  type WorkspaceStorageAdapter,
} from "./workspace-persistence";

export interface WorkspaceActions {
  selectProject: (projectId: string | null) => void;
  selectScene: (sceneId: string | null) => void;
  openScene: (sceneId: string) => void;
  closeScene: (sceneId: string) => void;
  setPanelVisible: (panelName: keyof PanelVisibility, visible: boolean) => void;
  togglePanel: (panelName: keyof PanelVisibility) => void;
  setSaveStatus: (status: SaveStatus) => void;
  setAutonomyLevel: (level: AutonomyLevel) => AutonomyChangeResult;
  downgradeAutonomy: (level: AutonomyLevel) => AutonomyChangeResult;
  shutdownAutonomy: () => void;
  setThemeName: (themeName: ThemeName) => void;
  setEditorPaper: (editorPaper: EditorPaper) => void;
  setPanelCollapsed: (side: keyof PanelCollapsed, collapsed: boolean) => void;
  setActiveView: (activeView: ActiveView) => void;
  setDailyGoal: (goal: { words: number; minutes?: number | null }) => void;
  recordDailyCheckIn: (record: DailyCheckInRecord) => void;
  loadFromStorage: () => void;
  saveToStorage: () => void;
  resetWorkspace: () => void;
}

export type WorkspaceStore = WorkspaceState & WorkspaceActions;

export interface CreateWorkspaceStoreOptions {
  readonly storage?: WorkspaceStorageAdapter | null;
}

const uniqueSceneIds = (sceneIds: readonly string[]): readonly string[] => [...new Set(sceneIds)];

/** 同一天多次打卡累加字数与时长，保证热力图按日历日唯一。 */
function mergeDailyRecords(
  records: readonly DailyCheckInRecord[],
  incoming: DailyCheckInRecord,
): readonly DailyCheckInRecord[] {
  const existingIndex = records.findIndex((record) => record.date === incoming.date);
  if (existingIndex === -1) {
    return [...records, incoming].slice(-400);
  }
  const merged = records.map((record, index) =>
    index === existingIndex
      ? {
          date: record.date,
          words: record.words + incoming.words,
          minutes: record.minutes + incoming.minutes,
        }
      : record,
  );
  return merged;
}

export function createWorkspaceStore(options: CreateWorkspaceStoreOptions = {}) {
  const storage = options.storage === undefined ? createLocalStorageAdapter() : options.storage;

  return create<WorkspaceStore>((set, get) => ({
    ...DEFAULT_WORKSPACE_STATE,
    panels: { ...DEFAULT_PANEL_VISIBILITY },
    panelCollapsed: { ...DEFAULT_WORKSPACE_STATE.panelCollapsed },
    editorPaper: { ...DEFAULT_WORKSPACE_STATE.editorPaper },

    selectProject(projectId) {
      set({
        currentProjectId: projectId,
        currentSceneId: null,
        openSceneIds: [],
        saveStatus: "saved",
      });
    },

    selectScene(sceneId) {
      set((state) => ({
        currentSceneId: sceneId,
        openSceneIds:
          sceneId === null ? state.openSceneIds : uniqueSceneIds([...state.openSceneIds, sceneId]),
      }));
    },

    openScene(sceneId) {
      set((state) => {
        const openSceneIds = uniqueSceneIds([...state.openSceneIds, sceneId]);
        return {
          openSceneIds,
          currentSceneId: state.currentSceneId ?? sceneId,
        };
      });
    },

    closeScene(sceneId) {
      set((state) => {
        const openSceneIds = state.openSceneIds.filter((openedId) => openedId !== sceneId);
        const currentSceneId =
          state.currentSceneId === sceneId
            ? (openSceneIds[openSceneIds.length - 1] ?? null)
            : state.currentSceneId;
        return { openSceneIds, currentSceneId };
      });
    },

    setPanelVisible(panelName, visible) {
      set((state) => ({ panels: { ...state.panels, [panelName]: visible } }));
    },

    togglePanel(panelName) {
      set((state) => ({ panels: { ...state.panels, [panelName]: !state.panels[panelName] } }));
    },

    setSaveStatus(status) {
      set({ saveStatus: status });
    },

    setAutonomyLevel(level) {
      if (get().autonomyLevel === level) {
        return "unchanged";
      }
      set({ autonomyLevel: level });
      return "applied";
    },

    downgradeAutonomy(level) {
      const currentLevel = get().autonomyLevel;
      if (!canDowngradeAutonomy(currentLevel, level)) {
        return "unchanged";
      }
      set({
        autonomyLevel: level,
        panels: level === "L0" ? panelsAfterAutonomyShutdown(get().panels) : get().panels,
      });
      return "applied";
    },

    shutdownAutonomy() {
      set((state) => ({
        autonomyLevel: "L0",
        panels: panelsAfterAutonomyShutdown(state.panels),
      }));
    },

    setThemeName(themeName) {
      set({ themeName });
    },

    setEditorPaper(editorPaper) {
      set({ editorPaper: { ...editorPaper } });
    },

    setPanelCollapsed(side, collapsed) {
      set((state) => ({ panelCollapsed: { ...state.panelCollapsed, [side]: collapsed } }));
    },

    setActiveView(activeView) {
      set({ activeView });
    },

    setDailyGoal(goal) {
      set((state) => ({
        dailyGoalWords: Math.max(1, Math.round(goal.words)),
        dailyGoalMinutes:
          goal.minutes === undefined || goal.minutes === null
            ? null
            : Math.max(1, Math.round(goal.minutes)),
        dailyRecords: state.dailyRecords,
      }));
    },

    recordDailyCheckIn(record) {
      set((state) => ({
        dailyRecords: mergeDailyRecords(state.dailyRecords, {
          date: record.date,
          words: Math.max(0, Math.round(record.words)),
          minutes: Math.max(0, Math.round(record.minutes)),
        }),
      }));
    },

    loadFromStorage() {
      if (storage === null) {
        return;
      }
      const persisted = loadFromStorage(storage);
      set({
        themeName: persisted.themeName,
        editorPaper: { ...persisted.editorPaper },
        panelCollapsed: { ...persisted.panelCollapsed },
        activeView: persisted.activeView,
        dailyGoalWords: persisted.dailyGoalWords,
        dailyGoalMinutes: persisted.dailyGoalMinutes,
        dailyRecords: persisted.dailyRecords,
      });
    },

    saveToStorage() {
      if (storage === null) {
        return;
      }
      const state = get();
      saveToStorage(storage, state);
    },

    resetWorkspace() {
      set({
        ...DEFAULT_WORKSPACE_STATE,
        panels: { ...DEFAULT_WORKSPACE_STATE.panels },
        panelCollapsed: { ...DEFAULT_WORKSPACE_STATE.panelCollapsed },
        editorPaper: { ...DEFAULT_WORKSPACE_STATE.editorPaper },
        dailyRecords: [],
      });
    },
  }));
}

export const useWorkspaceStore = createWorkspaceStore();
