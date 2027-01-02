import { useMemo, useState } from 'react';
import type { ProjectLibraryEntry, ProjectLibraryFilter, ProjectLibraryActionKind } from './project-library-actions';
import { buildProjectLibraryRow, filterProjectLibraryEntries } from './project-library-actions';
import './outline-ui.css';

export interface ProjectLibraryActionsProps {
  readonly entries: readonly ProjectLibraryEntry[];
  readonly activeProjectId: string | null;
  readonly onDuplicate: (projectId: string) => void;
  readonly onArchiveToggle: (projectId: string, archived: boolean) => void;
  readonly onSoftDelete: (projectId: string) => void;
}

const FILTER_LABELS: Readonly<Record<ProjectLibraryFilter, string>> = {
  active: '在架作品',
  archived: '已归档',
  trash: '回收站',
};

/** 作品列表的复制/归档/软删除纯 UI：只向上层发动作，绝不直接写盘或改真源。 */
export function ProjectLibraryActions({
  entries,
  activeProjectId,
  onDuplicate,
  onArchiveToggle,
  onSoftDelete,
}: ProjectLibraryActionsProps) {
  const [filter, setFilter] = useState<ProjectLibraryFilter>('active');
  const rows = useMemo(() => filterProjectLibraryEntries(entries, filter), [entries, filter]);

  const handleAction = (entry: ProjectLibraryEntry, kind: ProjectLibraryActionKind) => {
    if (kind === 'duplicate') {
      onDuplicate(entry.projectId);
      return;
    }
    if (kind === 'archive') {
      onArchiveToggle(entry.projectId, !entry.archived);
      return;
    }
    onSoftDelete(entry.projectId);
  };

  return (
    <section className="outline-pane project-library-actions" aria-label="作品列表操作">
      <header className="outline-pane__header">
        <h3 className="outline-pane__title">作品管理</h3>
        <span className="outline-pane__hint">仅发出操作请求，由上层确认并落盘</span>
      </header>

      <div className="outline-pane__tab-bar" role="group" aria-label="作品筛选">
        {(['active', 'archived', 'trash'] as const).map((candidate) => (
          <button
            key={candidate}
            type="button"
            aria-pressed={filter === candidate}
            onClick={() => setFilter(candidate)}
          >
            {FILTER_LABELS[candidate]}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="outline-pane__hint">暂无{FILTER_LABELS[filter]}</p>
      ) : (
        <ul className="project-library-actions__list" data-testid="project-library-rows">
          {rows.map((entry) => (
            <li
              key={entry.projectId}
              className="project-library-actions__row"
              data-project-id={entry.projectId}
              data-active={entry.projectId === activeProjectId ? 'true' : 'false'}
            >
              <div className="project-library-actions__meta">
                <span className="project-library-actions__title">{entry.title}</span>
                <span className="outline-pane__hint">{entry.projectPath}</span>
              </div>
              <div className="outline-pane__actions">
                {buildProjectLibraryRow(entry, filter).map((descriptor) => (
                  <button
                    key={descriptor.kind}
                    type="button"
                    disabled={descriptor.disabled}
                    title={descriptor.reason ?? undefined}
                    data-action-kind={descriptor.kind}
                    onClick={() => handleAction(entry, descriptor.kind)}
                  >
                    {descriptor.label}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
