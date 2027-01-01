export { StructureTree } from './StructureTree';
export type { StructureTreeActions, StructureTreeProps } from './StructureTree';
export { WorkspacePanel } from './WorkspacePanel';
export type { WorkspacePanelProps, WorkspaceProjectOption } from './WorkspacePanel';
export { SmartViewManager } from './SmartViewManager';
export type { SmartViewManagerProps } from './SmartViewManager';
export {
  EMPTY_SMART_VIEW_DRAFT,
  EMPTY_TAG_GROUP_DRAFT,
  buildSmartViewFromDraft,
  buildTagGroupFromDraft,
  createSmartViewDraft,
  createTagGroupDraft,
  formatConflictMessages,
  listCurrentConflicts,
  parseTagInput,
  removeSmartView,
  removeTagGroup,
  saveSmartViewDraft,
  saveTagGroupDraft,
} from './smart-view-manager-ui';
export type { SmartViewDraft, TagGroupDraft } from './smart-view-manager-ui';
export {
  NODE_STATUS_LABELS,
  NODE_STATUS_ORDER,
  filterNodesBySmartView,
  filterNodesByStatus,
  formatChineseProjectPath,
  getDescendantNodeIds,
  getLevelDisplayName,
  getLevelLabelsFromPreset,
  getProjectDirectoryTitle,
  getStatusColor,
  getStatusLabel,
  matchesSmartView,
  resolveDropTarget,
  splitChinesePathSegments,
  wouldCreateCycle,
} from './structure-helpers';
export type {
  DropPosition,
  DropTarget,
  ResolvedDropTarget,
  SmartViewDefinition,
} from './structure-helpers';
