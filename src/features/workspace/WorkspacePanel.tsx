import { useState } from 'react';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import { StructureTree, type StructureTreeActions } from './StructureTree';
import {
  NODE_STATUS_LABELS,
  NODE_STATUS_ORDER,
  formatChineseProjectPath,
  getLevelLabelsFromPreset,
  getStatusColor,
  type SmartViewDefinition,
} from './structure-helpers';

export interface WorkspaceProjectOption {
  readonly projectId: string;
  readonly title: string;
  readonly projectPath: string;
  readonly formatPresetId: string;
}

export interface WorkspacePanelProps {
  readonly projects: readonly WorkspaceProjectOption[];
  readonly currentProjectId: string | null;
  readonly formatPresets: readonly FormatPreset[];
  readonly nodes: readonly StructureNode[];
  readonly selectedNodeId?: string | null;
  readonly smartViews?: readonly SmartViewDefinition[];
  readonly actions: StructureTreeActions;
  readonly onSelectProject: (projectId: string) => void;
  readonly onStatusFilterChange?: (statuses: readonly NodeStatus[]) => void;
  readonly disabled?: boolean;
}

export function WorkspacePanel({
  projects,
  currentProjectId,
  formatPresets,
  nodes,
  selectedNodeId = null,
  smartViews = [],
  actions,
  onSelectProject,
  onStatusFilterChange,
  disabled = false,
}: WorkspacePanelProps) {
  const [selectedStatuses, setSelectedStatuses] = useState<readonly NodeStatus[]>([]);
  const [activeSmartViewId, setActiveSmartViewId] = useState<string | null>(null);

  const activeProject = projects.find((project) => project.projectId === currentProjectId) ?? null;
  const activePreset = formatPresets.find(
    (preset) => preset.presetId === activeProject?.formatPresetId,
  ) ?? null;
  const levelLabels = getLevelLabelsFromPreset(activePreset);
  const activeSmartView = smartViews.find((view) => view.viewId === activeSmartViewId) ?? null;

  const updateStatuses = (nextStatuses: readonly NodeStatus[]) => {
    setSelectedStatuses(nextStatuses);
    onStatusFilterChange?.(nextStatuses);
  };

  const toggleStatus = (status: NodeStatus) => {
    updateStatuses(
      selectedStatuses.includes(status)
        ? selectedStatuses.filter((candidate) => candidate !== status)
        : [...selectedStatuses, status],
    );
  };

  return (
    <section className="feature-panel workspace-panel" aria-label="作品与结构树">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">作品与结构树</h2>
        <p className="feature-panel__scope">F1 项目与内容组织</p>
      </header>

      <div className="workspace-panel__toolbar">
        <label>
          作品
          <select
            value={currentProjectId ?? ''}
            disabled={disabled || projects.length === 0}
            onChange={(changeEvent) => onSelectProject(changeEvent.target.value)}
          >
            {projects.length === 0 && <option value="">暂无作品</option>}
            {projects.map((project) => (
              <option key={project.projectId} value={project.projectId}>
                {project.title}
              </option>
            ))}
          </select>
        </label>
        {activePreset !== null && (
          <span className="workspace-panel__path">格式预设：{activePreset.displayName}</span>
        )}
      </div>

      {activeProject !== null && (
        <p className="workspace-panel__path">
          作品目录：{formatChineseProjectPath(activeProject.projectPath)}
        </p>
      )}

      <div className="workspace-panel__smart-views" aria-label="智能视图">
        <button
          type="button"
          aria-pressed={activeSmartViewId === null}
          onClick={() => setActiveSmartViewId(null)}
        >
          全部单元
        </button>
        {smartViews.map((view) => (
          <button
            key={view.viewId}
            type="button"
            aria-pressed={activeSmartViewId === view.viewId}
            onClick={() =>
              setActiveSmartViewId((previous) => (previous === view.viewId ? null : view.viewId))
            }
          >
            {view.label}
          </button>
        ))}
      </div>

      <div className="workspace-panel__status-filters" aria-label="状态筛选">
        {NODE_STATUS_ORDER.map((status) => (
          <label key={status}>
            <input
              type="checkbox"
              checked={selectedStatuses.includes(status)}
              disabled={disabled}
              onChange={() => toggleStatus(status)}
            />
            <span
              className="structure-tree__status"
              style={{ backgroundColor: getStatusColor(status) }}
            >
              {NODE_STATUS_LABELS[status]}
            </span>
          </label>
        ))}
        {selectedStatuses.length > 0 && (
          <button type="button" onClick={() => updateStatuses([])}>
            清除筛选
          </button>
        )}
      </div>

      <StructureTree
        nodes={nodes}
        levelLabels={levelLabels}
        selectedNodeId={selectedNodeId}
        statusFilter={selectedStatuses}
        smartView={activeSmartView}
        actions={actions}
        disabled={disabled}
      />
    </section>
  );
}
