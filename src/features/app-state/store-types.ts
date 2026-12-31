import { z } from "zod";
import { AUTONOMY_LEVEL_ORDER, type AutonomyLevel } from "../../core/automation/autonomy-policy";
import { LIGHT_TOKENS } from "../theme/design-tokens";

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

export const ThemeNameSchema = z.enum(["light", "dark"]);
export type ThemeName = z.infer<typeof ThemeNameSchema>;

export const EditorPaperSchema = z.object({
  fontSize: z.number().finite().min(12).max(24).catch(Number.parseFloat(LIGHT_TOKENS.typography.fontSizeEditor)),
  lineHeight: z.number().finite().min(1.2).max(3).catch(Number.parseFloat(LIGHT_TOKENS.typography.lineHeightEditor)),
  paperColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).catch(LIGHT_TOKENS.colors.editorPaper),
  pageWidth: z.number().int().min(480).max(1400).catch(820),
});
export type EditorPaper = z.infer<typeof EditorPaperSchema>;

export const ActiveViewSchema = z.enum([
  "writing",
  "outline",
  "characters",
  "world",
  "review",
  "history",
  "stats",
  "export",
  "settings",
]);
export type ActiveView = z.infer<typeof ActiveViewSchema>;

export interface PanelVisibility {
  structureTree: boolean;
  characterCard: boolean;
  contextSnapshot: boolean;
  aiAssistant: boolean;
  reviewQueue: boolean;
}

export interface PanelCollapsed {
  left: boolean;
  right: boolean;
}

/** 每日打卡按 YYYY-MM-DD 本地日期去重，只存字数与时长，不存正文或密钥。 */
export interface DailyCheckInRecord {
  readonly date: string;
  readonly words: number;
  readonly minutes: number;
}

/**
 * 持久化白名单只含外观布局与打卡目标；当前作品/场景、保存状态与自主度仅存内存，
 * 避免把正文路径或运行状态泄漏到平台无关存储。
 */
export const PersistedWorkspaceSchema = z.object({
  version: z.literal(1).catch(1),
  themeName: ThemeNameSchema.catch("light"),
  editorPaper: EditorPaperSchema.catch(EditorPaperSchema.parse({})),
  panelCollapsed: z.object({
    left: z.boolean().catch(false),
    right: z.boolean().catch(false),
  }).catch({ left: false, right: false }),
  activeView: ActiveViewSchema.catch("writing"),
  dailyGoalWords: z.number().int().min(1).max(1000000).catch(2000),
  dailyGoalMinutes: z.number().int().min(1).max(1440).nullable().catch(null),
  dailyRecords: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    words: z.number().int().min(0),
    minutes: z.number().int().min(0),
  })).max(400).catch([]),
});
export type PersistedWorkspace = z.infer<typeof PersistedWorkspaceSchema>;

export interface WorkspaceState {
  currentProjectId: string | null;
  currentSceneId: string | null;
  openSceneIds: readonly string[];
  panels: PanelVisibility;
  panelCollapsed: PanelCollapsed;
  activeView: ActiveView;
  saveStatus: SaveStatus;
  autonomyLevel: AutonomyLevel;
  themeName: ThemeName;
  editorPaper: EditorPaper;
  dailyGoalWords: number;
  dailyGoalMinutes: number | null;
  dailyRecords: readonly DailyCheckInRecord[];
}

export type AutonomyChangeResult = "applied" | "unchanged";

export const DEFAULT_PANEL_VISIBILITY: Readonly<PanelVisibility> = {
  structureTree: true,
  characterCard: true,
  contextSnapshot: true,
  aiAssistant: true,
  reviewQueue: true,
};

export const DEFAULT_EDITOR_PAPER: Readonly<EditorPaper> = EditorPaperSchema.parse({});
export const DEFAULT_PANEL_COLLAPSED: Readonly<PanelCollapsed> = { left: false, right: false };

export const DEFAULT_WORKSPACE_STATE: Readonly<WorkspaceState> = {
  currentProjectId: null,
  currentSceneId: null,
  openSceneIds: [],
  panels: { ...DEFAULT_PANEL_VISIBILITY },
  panelCollapsed: { ...DEFAULT_PANEL_COLLAPSED },
  activeView: "writing",
  saveStatus: "saved",
  autonomyLevel: "L1",
  themeName: "light",
  editorPaper: { ...DEFAULT_EDITOR_PAPER },
  dailyGoalWords: 2000,
  dailyGoalMinutes: null,
  dailyRecords: [],
};

export const AUTONOMY_LEVEL_SEQUENCE: readonly AutonomyLevel[] = ["L0", "L1", "L2", "L3", "L4"];

export function panelsAfterAutonomyShutdown(panels: PanelVisibility): PanelVisibility {
  return {
    ...panels,
    aiAssistant: false,
    reviewQueue: false,
  };
}

export function canDowngradeAutonomy(from: AutonomyLevel, to: AutonomyLevel): boolean {
  return AUTONOMY_LEVEL_ORDER[to] < AUTONOMY_LEVEL_ORDER[from];
}
