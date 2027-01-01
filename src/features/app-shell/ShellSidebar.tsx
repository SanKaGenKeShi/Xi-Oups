import type { ReactNode } from 'react';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import type { NodeStatus, StructureNode } from '../../core/workspace/project-model';
import type { StoryTimeResolutionContext } from '../../core/workspace/dual-view';
import type { SidebarTab } from './AppShell';
import { StructureBatchActions } from '../workspace/structure-batch-actions';
import { WorkspacePanel, type WorkspaceProjectOption } from '../workspace';
import type { StructureTreeActions } from '../workspace/StructureTree';
import type { SmartViewDefinition } from '../workspace/structure-helpers';

const sidebarTabs: ReadonlyArray<{ id: SidebarTab; label: string }> = [
  { id: 'context', label: '上下文' },
  { id: 'characters', label: '角色卡' },
  { id: 'ai', label: 'AI' },
];

export interface ShellSidebarProps {
  readonly structure?: ReactNode;
  readonly sidebarContent: ReactNode;
  readonly projects: readonly WorkspaceProjectOption[];
  readonly currentProjectId: string | null;
  readonly formatPresets: readonly FormatPreset[];
  readonly nodes: readonly StructureNode[];
  readonly selectedNodeId: string | null;
  readonly smartViews: readonly SmartViewDefinition[];
  readonly structureActions: StructureTreeActions;
  readonly storyTimeContext: StoryTimeResolutionContext;
  readonly onSelectProject?: (projectId: string) => void;
  readonly onStatusFilterChange?: (statuses: readonly NodeStatus[]) => void;
  readonly onSaveStructure: (updatedNodes: readonly StructureNode[]) => void;
  readonly isLeftCollapsed: boolean;
  readonly isRightCollapsed: boolean;
  readonly activeSidebarTab: SidebarTab;
  readonly onSidebarTabChange: (tab: SidebarTab) => void;
}

export function ShellLeftPane({
  structure,
  projects,
  currentProjectId,
  formatPresets,
  nodes,
  selectedNodeId,
  smartViews,
  structureActions,
  storyTimeContext,
  onSelectProject,
  onStatusFilterChange,
  onSaveStructure,
}: Omit<ShellSidebarProps, 'sidebarContent' | 'isLeftCollapsed' | 'isRightCollapsed' | 'activeSidebarTab' | 'onSidebarTabChange'>) {
  return (
    <aside className="app-shell__pane app-shell__pane--left" aria-label="结构树">
      {structure ?? (
        <>
          <WorkspacePanel
            projects={projects}
            currentProjectId={currentProjectId}
            formatPresets={formatPresets}
            nodes={nodes}
            selectedNodeId={selectedNodeId}
            smartViews={smartViews}
            actions={structureActions}
            onSelectProject={(projectId) => onSelectProject?.(projectId)}
            onStatusFilterChange={onStatusFilterChange}
          />
          <StructureBatchActions
            mode="standalone"
            nodes={nodes}
            storyTimeContext={storyTimeContext}
            onBatchUpdateNodes={onSaveStructure}
            onDuplicateNodes={onSaveStructure}
          />
        </>
      )}
    </aside>
  );
}

export function ShellRightPane({
  sidebarContent,
  activeSidebarTab,
  onSidebarTabChange,
}: Pick<ShellSidebarProps, 'sidebarContent' | 'activeSidebarTab' | 'onSidebarTabChange'>) {
  return (
    <aside className="app-shell__pane app-shell__pane--right" aria-label="上下文与角色卡侧栏">
      <nav className="app-shell__tabs" role="tablist" aria-label="侧栏视图">
        {sidebarTabs.map((tab) => (
          <button
            className="app-shell__tab"
            type="button"
            role="tab"
            key={tab.id}
            aria-selected={activeSidebarTab === tab.id}
            onClick={() => onSidebarTabChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="app-shell__tab-content" role="tabpanel">
        {sidebarContent}
      </div>
    </aside>
  );
}
