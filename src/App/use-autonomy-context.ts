import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { AutonomyLevel } from '../core/automation/autonomy-policy';
import type { PanelVisibility } from '../features/app-state/store-types';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { ContextSegment } from '../core/context/context-snapshot';

export interface AutonomyContextDeps {
  readonly workspaceStore: WorkspaceStore;
  readonly setContextPresetSettings: Dispatch<SetStateAction<{ readonly selectedPresetName: string | null; readonly excludedSegmentIds: readonly string[]; readonly excludedSourceLabels: readonly string[] }>>;
  readonly setManualContextSegments: Dispatch<SetStateAction<readonly ContextSegment[]>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
}

export function useAutonomyContext(deps: AutonomyContextDeps) {
  const { workspaceStore, setContextPresetSettings, setManualContextSegments, setSlotStatusText } = deps;

  const handleAutonomyLevelChange = useCallback((level: AutonomyLevel) => {
    workspaceStore.setAutonomyLevel(level);
  }, [workspaceStore]);

  const handleShutdownAi = useCallback((next: { readonly level: AutonomyLevel; readonly panels: PanelVisibility }) => {
    workspaceStore.setAutonomyLevel(next.level);
    (Object.keys(next.panels) as Array<keyof PanelVisibility>).forEach((panelName) => {
      workspaceStore.setPanelVisible(panelName, next.panels[panelName]);
    });
  }, [workspaceStore]);

  const handleToggleContextSegment = useCallback((segmentId: string, included: boolean) => {
    // 排除项记入预设设置，预览快照与生成 prompt 才能共用同一份过滤结果。
    setContextPresetSettings((previous) => ({
      ...previous,
      excludedSegmentIds: included
        ? previous.excludedSegmentIds.filter((entry) => entry !== segmentId)
        : [...new Set([...previous.excludedSegmentIds, segmentId])],
    }));
    setSlotStatusText(included ? `已恢复上下文段 ${segmentId}` : `已从上下文快照排除 ${segmentId}`);
  }, [setContextPresetSettings, setSlotStatusText]);

  const handleAddManualContextSegment = useCallback((segment: ContextSegment) => {
    setManualContextSegments((previous) => [...previous, segment]);
  }, [setManualContextSegments]);

  return {
    handleAutonomyLevelChange,
    handleShutdownAi,
    handleToggleContextSegment,
    handleAddManualContextSegment,
  };
}
