import type { SaveStatus, ThemeMode } from './AppShell';

export interface ShellToolbarProps {
  readonly projectTitle: string;
  readonly currentSceneTitle: string;
  readonly saveStatus: SaveStatus;
  readonly activeTheme: ThemeMode;
  readonly isLeftCollapsed: boolean;
  readonly isRightCollapsed: boolean;
  readonly onToggleLeftCollapsed: () => void;
  readonly onToggleRightCollapsed: () => void;
  readonly onThemeToggle: () => void;
}

const saveStatusLabels: Record<SaveStatus, string> = {
  saved: '已保存',
  saving: '保存中',
  unsaved: '未保存',
  error: '保存失败',
};

export function ShellToolbar({
  projectTitle,
  currentSceneTitle,
  saveStatus,
  activeTheme,
  isLeftCollapsed,
  isRightCollapsed,
  onToggleLeftCollapsed,
  onToggleRightCollapsed,
  onThemeToggle,
}: ShellToolbarProps) {
  return (
    <header className="app-shell__toolbar">
      <div className="app-shell__toolbar-group">
        <button
          className="app-shell__button"
          type="button"
          aria-label={isLeftCollapsed ? '展开结构树' : '折叠结构树'}
          aria-expanded={!isLeftCollapsed}
          onClick={onToggleLeftCollapsed}
        >
          {isLeftCollapsed ? '展开结构树' : '折叠结构树'}
        </button>
        <span className="app-shell__brand">XiOpus</span>
        <span className="app-shell__project-title">{projectTitle}</span>
      </div>
      <div className="app-shell__toolbar-group">
        <span className="app-shell__scene">当前场景：{currentSceneTitle}</span>
        <span className={`app-shell__save-status app-shell__save-status--${saveStatus}`} role="status">
          {saveStatusLabels[saveStatus]}
        </span>
        <button
          className="app-shell__button"
          type="button"
          onClick={onThemeToggle}
        >
          {activeTheme === 'light' ? '深色主题' : '浅色主题'}
        </button>
        <button
          className="app-shell__button"
          type="button"
          aria-label={isRightCollapsed ? '展开侧栏' : '折叠侧栏'}
          aria-expanded={!isRightCollapsed}
          onClick={onToggleRightCollapsed}
        >
          {isRightCollapsed ? '展开侧栏' : '折叠侧栏'}
        </button>
      </div>
    </header>
  );
}
