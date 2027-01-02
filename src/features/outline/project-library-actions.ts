import { z } from 'zod';

const NonEmptyTextSchema = z.string().trim().min(1);

export const ProjectLibraryActionKindSchema = z.enum(['duplicate', 'archive', 'soft_delete']);
export type ProjectLibraryActionKind = z.infer<typeof ProjectLibraryActionKindSchema>;

export const ProjectLibraryEntrySchema = z.object({
  projectId: NonEmptyTextSchema,
  title: NonEmptyTextSchema,
  projectPath: NonEmptyTextSchema,
  formatPresetId: NonEmptyTextSchema,
  archived: z.boolean().prefault(false),
  deletedAt: z.string().nullable().prefault(null),
});
export type ProjectLibraryEntry = z.infer<typeof ProjectLibraryEntrySchema>;

export type ProjectLibraryFilter = 'active' | 'archived' | 'trash';

export interface ProjectLibraryActionDescriptor {
  readonly kind: ProjectLibraryActionKind;
  readonly label: string;
  readonly disabled: boolean;
  readonly reason: string | null;
}

export function filterProjectLibraryEntries(
  entries: readonly ProjectLibraryEntry[],
  filter: ProjectLibraryFilter,
): ProjectLibraryEntry[] {
  return entries.filter((entry) => {
    if (filter === 'archived') {
      return entry.archived && entry.deletedAt === null;
    }
    if (filter === 'trash') {
      return entry.deletedAt !== null;
    }
    return !entry.archived && entry.deletedAt === null;
  });
}

export function buildProjectLibraryRow(
  entry: ProjectLibraryEntry,
  filter: ProjectLibraryFilter,
): ProjectLibraryActionDescriptor[] {
  const descriptors: ProjectLibraryActionDescriptor[] = [
    {
      kind: 'duplicate',
      label: '复制作品',
      disabled: entry.deletedAt !== null,
      reason: entry.deletedAt !== null ? '回收站中的作品需先恢复才能复制' : null,
    },
    {
      kind: 'archive',
      label: entry.archived ? '取消归档' : '归档作品',
      disabled: entry.deletedAt !== null,
      reason: entry.deletedAt !== null ? '回收站中的作品不可归档' : null,
    },
    {
      kind: 'soft_delete',
      label: '软删除',
      disabled: filter === 'trash' || entry.deletedAt !== null,
      reason: filter === 'trash' || entry.deletedAt !== null ? '作品已在回收站中' : null,
    },
  ];
  return descriptors;
}
