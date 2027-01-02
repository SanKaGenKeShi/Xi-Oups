import { describe, expect, it } from 'vitest';
import {
  ProjectLibraryEntrySchema,
  buildProjectLibraryRow,
  filterProjectLibraryEntries,
} from './project-library-actions';

const ACTIVE_ENTRY = ProjectLibraryEntrySchema.parse({
  projectId: '01900000-0000-7000-8000-000000000091',
  title: '长安夜雨',
  projectPath: 'D:/作品/长安夜雨',
  formatPresetId: 'film-screenplay',
});
const ARCHIVED_ENTRY = ProjectLibraryEntrySchema.parse({
  ...ACTIVE_ENTRY,
  projectId: '01900000-0000-7000-8000-000000000092',
  archived: true,
});
const TRASH_ENTRY = ProjectLibraryEntrySchema.parse({
  ...ACTIVE_ENTRY,
  projectId: '01900000-0000-7000-8000-000000000093',
  deletedAt: '2027-01-02T08:00:00Z',
});

describe('project library actions', () => {
  it('按在架、归档与回收站筛选作品', () => {
    const entries = [ACTIVE_ENTRY, ARCHIVED_ENTRY, TRASH_ENTRY];
    expect(filterProjectLibraryEntries(entries, 'active').map((item) => item.projectId)).toEqual([
      ACTIVE_ENTRY.projectId,
    ]);
    expect(filterProjectLibraryEntries(entries, 'archived').map((item) => item.projectId)).toEqual([
      ARCHIVED_ENTRY.projectId,
    ]);
    expect(filterProjectLibraryEntries(entries, 'trash').map((item) => item.projectId)).toEqual([
      TRASH_ENTRY.projectId,
    ]);
  });

  it('给在架作品提供复制、归档与软删除，回收站禁用写操作', () => {
    const active = buildProjectLibraryRow(ACTIVE_ENTRY, 'active');
    expect(active.map((item) => item.kind)).toEqual(['duplicate', 'archive', 'soft_delete']);
    expect(active.every((item) => !item.disabled)).toBe(true);
    const archived = buildProjectLibraryRow(ARCHIVED_ENTRY, 'archived');
    expect(archived.find((item) => item.kind === 'archive')?.label).toBe('取消归档');
    const trashed = buildProjectLibraryRow(TRASH_ENTRY, 'trash');
    expect(trashed.every((item) => item.disabled)).toBe(true);
  });
});
