import { z } from "zod";
import { SmartViewFilterSchema, SmartViewSchema } from "./smart-view";
import type { SmartView, SmartViewFilter } from "./smart-view";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const TagGroupSchema = z.object({
  groupId: StableIdSchema,
  name: NonEmptyTextSchema,
  tags: z.array(NonEmptyTextSchema).min(1),
  color: z.string().prefault(""),
});
export type TagGroup = z.infer<typeof TagGroupSchema>;

export const SmartViewConflictKindSchema = z.enum([
  "duplicate_view_name",
  "duplicate_view_id",
  "duplicate_tag_group_name",
  "duplicate_tag_group_id",
  "duplicate_tag_inside_group",
  "tag_group_not_found",
  "smart_view_not_found",
]);
export type SmartViewConflictKind = z.infer<typeof SmartViewConflictKindSchema>;

export interface SmartViewStoreConflict {
  kind: SmartViewConflictKind;
  entityId: string;
  relatedId?: string;
  message: string;
}

export type SmartViewStoreResult<T> =
  | { ok: true; value: T }
  | { ok: false; conflicts: SmartViewStoreConflict[] };

export const SmartViewStoreDocumentSchema = z.object({
  version: z.literal(1),
  tagGroups: z.array(TagGroupSchema).prefault([]),
  smartViews: z.array(SmartViewSchema).prefault([]),
  activeFilter: SmartViewFilterSchema.nullable().prefault(null),
});
export type SmartViewStoreDocument = z.infer<typeof SmartViewStoreDocumentSchema>;

function normalizedName(name: string): string {
  return name.trim().toLocaleLowerCase("zh-CN");
}

function normalizedTag(tag: string): string {
  return tag.trim().toLocaleLowerCase("zh-CN");
}

function hasDuplicateNames<T>(
  entries: readonly T[],
  getName: (entry: T) => string,
  getId: (entry: T) => string,
  duplicateNameKind: SmartViewConflictKind,
  duplicateIdKind: SmartViewConflictKind,
): SmartViewStoreConflict[] {
  const conflicts: SmartViewStoreConflict[] = [];
  const seenNames = new Map<string, string>();
  const seenIds = new Set<string>();
  for (const entry of entries) {
    const entryId = getId(entry);
    const nameKey = normalizedName(getName(entry));
    if (seenIds.has(entryId)) {
      conflicts.push({
        kind: duplicateIdKind,
        entityId: entryId,
        message: "稳定 ID 重复",
      });
    }
    seenIds.add(entryId);
    const existingId = seenNames.get(nameKey);
    if (existingId !== undefined) {
      conflicts.push({
        kind: duplicateNameKind,
        entityId: entryId,
        relatedId: existingId,
        message: "名称重复",
      });
    } else {
      seenNames.set(nameKey, entryId);
    }
  }
  return conflicts;
}

export function detectSmartViewStoreConflicts(
  document: SmartViewStoreDocument,
): SmartViewStoreConflict[] {
  const conflicts = [
    ...hasDuplicateNames(
      document.tagGroups,
      (group) => group.name,
      (group) => group.groupId,
      "duplicate_tag_group_name",
      "duplicate_tag_group_id",
    ),
    ...hasDuplicateNames(
      document.smartViews,
      (view) => view.name,
      (view) => view.viewId,
      "duplicate_view_name",
      "duplicate_view_id",
    ),
  ];
  for (const group of document.tagGroups) {
    const seenTags = new Set<string>();
    for (const tag of group.tags) {
      const tagKey = normalizedTag(tag);
      if (seenTags.has(tagKey)) {
        conflicts.push({
          kind: "duplicate_tag_inside_group",
          entityId: group.groupId,
          message: `标签组「${group.name}」内标签「${tag}」重复`,
        });
      }
      seenTags.add(tagKey);
    }
  }
  return conflicts;
}

export function parseSmartViewStoreDocument(input: unknown): SmartViewStoreResult<SmartViewStoreDocument> {
  const parsed = SmartViewStoreDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      conflicts: [{
        kind: "duplicate_view_name",
        entityId: "",
        message: parsed.error.issues.map((issue) => issue.message).join("；"),
      }],
    };
  }
  const conflicts = detectSmartViewStoreConflicts(parsed.data);
  if (conflicts.length > 0) {
    return { ok: false, conflicts };
  }
  return { ok: true, value: parsed.data };
}

export function createEmptySmartViewStoreDocument(): SmartViewStoreDocument {
  return { version: 1, tagGroups: [], smartViews: [], activeFilter: null };
}

export function deduplicateTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim();
    const tagKey = normalizedTag(trimmed);
    if (trimmed === "" || seen.has(tagKey)) {
      continue;
    }
    seen.add(tagKey);
    result.push(trimmed);
  }
  return result;
}

export function deduplicateSmartViewFilter(filter: SmartViewFilter): SmartViewFilter {
  return {
    ...filter,
    statuses: [...new Set(filter.statuses)],
    tags: deduplicateTags(filter.tags),
    characterIds: [...new Set(filter.characterIds)],
  };
}

export function upsertTagGroup(
  document: SmartViewStoreDocument,
  group: TagGroup,
): SmartViewStoreResult<SmartViewStoreDocument> {
  const normalizedGroup: TagGroup = {
    ...group,
    name: group.name.trim(),
    tags: deduplicateTags(group.tags),
  };
  const groupParse = TagGroupSchema.safeParse(normalizedGroup);
  if (!groupParse.success) {
    return {
      ok: false,
      conflicts: [{
        kind: "duplicate_tag_inside_group",
        entityId: group.groupId,
        message: groupParse.error.issues.map((issue) => issue.message).join("；"),
      }],
    };
  }
  const existingIndex = document.tagGroups.findIndex((entry) => entry.groupId === normalizedGroup.groupId);
  const tagGroups = [...document.tagGroups];
  if (existingIndex >= 0) {
    tagGroups[existingIndex] = normalizedGroup;
  } else {
    tagGroups.push(normalizedGroup);
  }
  const nextDocument: SmartViewStoreDocument = { ...document, tagGroups };
  const conflicts = detectSmartViewStoreConflicts(nextDocument);
  return conflicts.length > 0
    ? { ok: false, conflicts }
    : { ok: true, value: nextDocument };
}

export function deleteTagGroup(
  document: SmartViewStoreDocument,
  groupId: string,
): SmartViewStoreResult<SmartViewStoreDocument> {
  if (!document.tagGroups.some((group) => group.groupId === groupId)) {
    return {
      ok: false,
      conflicts: [{
        kind: "tag_group_not_found",
        entityId: groupId,
        message: "标签组不存在",
      }],
    };
  }
  return {
    ok: true,
    value: {
      ...document,
      tagGroups: document.tagGroups.filter((group) => group.groupId !== groupId),
    },
  };
}

export function upsertSmartView(
  document: SmartViewStoreDocument,
  view: SmartView,
): SmartViewStoreResult<SmartViewStoreDocument> {
  const normalizedView: SmartView = {
    ...view,
    name: view.name.trim(),
    filter: deduplicateSmartViewFilter(view.filter),
  };
  const viewParse = SmartViewSchema.safeParse(normalizedView);
  if (!viewParse.success) {
    return {
      ok: false,
      conflicts: [{
        kind: "duplicate_view_name",
        entityId: view.viewId,
        message: viewParse.error.issues.map((issue) => issue.message).join("；"),
      }],
    };
  }
  const existingIndex = document.smartViews.findIndex((entry) => entry.viewId === normalizedView.viewId);
  const smartViews = [...document.smartViews];
  if (existingIndex >= 0) {
    smartViews[existingIndex] = normalizedView;
  } else {
    smartViews.push(normalizedView);
  }
  const nextDocument: SmartViewStoreDocument = { ...document, smartViews };
  const conflicts = detectSmartViewStoreConflicts(nextDocument);
  return conflicts.length > 0
    ? { ok: false, conflicts }
    : { ok: true, value: nextDocument };
}

export function deleteSmartView(
  document: SmartViewStoreDocument,
  viewId: string,
): SmartViewStoreResult<SmartViewStoreDocument> {
  if (!document.smartViews.some((view) => view.viewId === viewId)) {
    return {
      ok: false,
      conflicts: [{
        kind: "smart_view_not_found",
        entityId: viewId,
        message: "智能视图不存在",
      }],
    };
  }
  return {
    ok: true,
    value: {
      ...document,
      smartViews: document.smartViews.filter((view) => view.viewId !== viewId),
    },
  };
}

/** 智能视图组合筛选与标签组标签取并集：标签组只是快捷入口，筛选语义仍由 SmartViewFilter 决定。 */
export function combineSmartViewFilters(
  primary: SmartViewFilter,
  secondary: SmartViewFilter,
  tagGroups: readonly TagGroup[] = [],
): SmartViewFilter {
  const expandTags = (tags: readonly string[]): string[] => resolveTagGroupTags(tags, tagGroups);
  return deduplicateSmartViewFilter({
    statuses: [...new Set([...primary.statuses, ...secondary.statuses])],
    tags: deduplicateTags([...expandTags(primary.tags), ...expandTags(secondary.tags)]),
    tagMatchMode: primary.tagMatchMode === "all" || secondary.tagMatchMode === "all" ? "all" : "any",
    characterIds: [...new Set([...primary.characterIds, ...secondary.characterIds])],
    wordCountRange: combineWordCountRanges(primary.wordCountRange, secondary.wordCountRange),
  });
}

function combineWordCountRanges(
  primary: SmartViewFilter["wordCountRange"],
  secondary: SmartViewFilter["wordCountRange"],
): SmartViewFilter["wordCountRange"] {
  if (primary === null) {
    return secondary;
  }
  if (secondary === null) {
    return primary;
  }
  const min = primary.min === null || secondary.min === null
    ? null
    : Math.max(primary.min, secondary.min);
  const max = primary.max === null || secondary.max === null
    ? null
    : Math.min(primary.max, secondary.max);
  return min !== null && max !== null && min > max ? null : { min, max };
}

export function resolveTagGroupTags(
  tags: readonly string[],
  tagGroups: readonly TagGroup[],
): string[] {
  return deduplicateTags(tags.flatMap((tag) => {
    const group = tagGroups.find((entry) => entry.name === tag || normalizedTag(entry.name) === normalizedTag(tag));
    return group === undefined ? [tag] : group.tags;
  }));
}
