import { SmartViewFilterSchema } from '../../core/workspace/smart-view';
import type { SmartView, SmartViewFilter } from '../../core/workspace/smart-view';
import {
  createEmptySmartViewStoreDocument,
  deleteSmartView,
  deleteTagGroup,
  detectSmartViewStoreConflicts,
  upsertSmartView,
  upsertTagGroup,
} from '../../core/workspace/smart-view-store';
import type {
  SmartViewStoreConflict,
  SmartViewStoreDocument,
  SmartViewStoreResult,
  TagGroup,
} from '../../core/workspace/smart-view-store';

export interface TagGroupDraft {
  readonly groupId: string;
  readonly name: string;
  readonly tagsText: string;
  readonly color: string;
}

export interface SmartViewDraft {
  readonly viewId: string;
  readonly name: string;
  readonly statuses: readonly SmartViewFilter['statuses'][number][];
  readonly tagsText: string;
  readonly tagMatchMode: SmartViewFilter['tagMatchMode'];
  readonly wordCountMin: string;
  readonly wordCountMax: string;
}

export const EMPTY_TAG_GROUP_DRAFT: TagGroupDraft = {
  groupId: '',
  name: '',
  tagsText: '',
  color: '',
};

export const EMPTY_SMART_VIEW_DRAFT: SmartViewDraft = {
  viewId: '',
  name: '',
  statuses: [],
  tagsText: '',
  tagMatchMode: 'any',
  wordCountMin: '',
  wordCountMax: '',
};

export function parseTagInput(tagsText: string): string[] {
  return tagsText
    .split(/[,，、\n]+/)
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

export function createTagGroupDraft(group: TagGroup): TagGroupDraft {
  return {
    groupId: group.groupId,
    name: group.name,
    tagsText: group.tags.join('、'),
    color: group.color,
  };
}

export function createSmartViewDraft(view: SmartView): SmartViewDraft {
  return {
    viewId: view.viewId,
    name: view.name,
    statuses: view.filter.statuses,
    tagsText: view.filter.tags.join('、'),
    tagMatchMode: view.filter.tagMatchMode,
    wordCountMin: view.filter.wordCountRange?.min?.toString() ?? '',
    wordCountMax: view.filter.wordCountRange?.max?.toString() ?? '',
  };
}

function parseOptionalWordCount(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function buildWordCountRange(minText: string, maxText: string): SmartViewFilter['wordCountRange'] {
  const min = parseOptionalWordCount(minText);
  const max = parseOptionalWordCount(maxText);
  return min === null && max === null ? null : { min, max };
}

export function buildTagGroupFromDraft(
  draft: TagGroupDraft,
  provideGroupId: () => string,
): TagGroup {
  return {
    groupId: draft.groupId || provideGroupId(),
    name: draft.name.trim(),
    tags: parseTagInput(draft.tagsText),
    color: draft.color.trim(),
  };
}

export function buildSmartViewFromDraft(
  draft: SmartViewDraft,
  provideViewId: () => string,
): SmartView {
  return {
    viewId: draft.viewId || provideViewId(),
    name: draft.name.trim(),
    filter: SmartViewFilterSchema.parse({
      statuses: draft.statuses,
      tags: parseTagInput(draft.tagsText),
      tagMatchMode: draft.tagMatchMode,
      wordCountRange: buildWordCountRange(draft.wordCountMin, draft.wordCountMax),
    }),
  };
}

export function formatConflictMessages(
  conflicts: readonly SmartViewStoreConflict[],
): string[] {
  return conflicts.map((conflict) => conflict.message);
}

export function saveTagGroupDraft(
  document: SmartViewStoreDocument | undefined,
  draft: TagGroupDraft,
  provideGroupId: () => string,
): SmartViewStoreResult<SmartViewStoreDocument> {
  const currentDocument = document ?? createEmptySmartViewStoreDocument();
  return upsertTagGroup(currentDocument, buildTagGroupFromDraft(draft, provideGroupId));
}

export function saveSmartViewDraft(
  document: SmartViewStoreDocument | undefined,
  draft: SmartViewDraft,
  provideViewId: () => string,
): SmartViewStoreResult<SmartViewStoreDocument> {
  const currentDocument = document ?? createEmptySmartViewStoreDocument();
  return upsertSmartView(currentDocument, buildSmartViewFromDraft(draft, provideViewId));
}

export function removeTagGroup(
  document: SmartViewStoreDocument | undefined,
  groupId: string,
): SmartViewStoreResult<SmartViewStoreDocument> {
  return deleteTagGroup(document ?? createEmptySmartViewStoreDocument(), groupId);
}

export function removeSmartView(
  document: SmartViewStoreDocument | undefined,
  viewId: string,
): SmartViewStoreResult<SmartViewStoreDocument> {
  return deleteSmartView(document ?? createEmptySmartViewStoreDocument(), viewId);
}

export function listCurrentConflicts(
  document: SmartViewStoreDocument | undefined,
): SmartViewStoreConflict[] {
  return detectSmartViewStoreConflicts(document ?? createEmptySmartViewStoreDocument());
}
