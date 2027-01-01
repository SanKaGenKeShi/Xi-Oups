import { useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { NODE_STATUS_LABELS, NODE_STATUS_ORDER } from './structure-helpers';
import type { SmartViewFilter } from '../../core/workspace/smart-view';
import type { NodeStatus } from '../../core/workspace/project-model';
import type {
  SmartViewStoreConflict,
  SmartViewStoreDocument,
} from '../../core/workspace/smart-view-store';
import {
  EMPTY_SMART_VIEW_DRAFT,
  EMPTY_TAG_GROUP_DRAFT,
  createSmartViewDraft,
  createTagGroupDraft,
  formatConflictMessages,
  listCurrentConflicts,
  removeSmartView,
  removeTagGroup,
  saveSmartViewDraft,
  saveTagGroupDraft,
  type SmartViewDraft,
  type TagGroupDraft,
} from './smart-view-manager-ui';
import '../editor/feature-ui.css';

export interface SmartViewManagerProps {
  readonly storeDocument?: SmartViewStoreDocument | null;
  readonly onStoreChange?: (nextDocument: SmartViewStoreDocument) => void;
  readonly onActiveFilterChange?: (nextFilter: SmartViewFilter | null) => void;
  readonly disabled?: boolean;
}

export function SmartViewManager({
  storeDocument = null,
  onStoreChange,
  onActiveFilterChange,
  disabled = false,
}: SmartViewManagerProps) {
  const [section, setSection] = useState<'tag-groups' | 'smart-views'>('smart-views');
  const [tagGroupDraft, setTagGroupDraft] = useState<TagGroupDraft>(EMPTY_TAG_GROUP_DRAFT);
  const [smartViewDraft, setSmartViewDraft] = useState<SmartViewDraft>(EMPTY_SMART_VIEW_DRAFT);
  const [messages, setMessages] = useState<string[]>([]);

  const document = storeDocument ?? undefined;
  const conflictMessages = [
    ...formatConflictMessages(listCurrentConflicts(document)),
    ...messages,
  ];

  const commit = (
    result:
      | { ok: true; value: SmartViewStoreDocument }
      | { ok: false; conflicts: readonly SmartViewStoreConflict[] },
  ) => {
    if (!result.ok) {
      setMessages(result.conflicts.map((conflict) => conflict.message));
      return;
    }
    setMessages([]);
    onStoreChange?.(result.value);
  };

  const submitTagGroup = () => {
    const result = saveTagGroupDraft(document, tagGroupDraft, uuidv7);
    if (result.ok) {
      setTagGroupDraft(EMPTY_TAG_GROUP_DRAFT);
    }
    commit(result);
  };

  const submitSmartView = () => {
    const result = saveSmartViewDraft(document, smartViewDraft, uuidv7);
    if (result.ok) {
      setSmartViewDraft(EMPTY_SMART_VIEW_DRAFT);
    }
    commit(result);
  };

  const toggleDraftStatus = (status: NodeStatus) => {
    setSmartViewDraft((previous) => ({
      ...previous,
      statuses: previous.statuses.includes(status)
        ? previous.statuses.filter((candidate) => candidate !== status)
        : [...previous.statuses, status],
    }));
  };

  const conflictsText = conflictMessages;

  return (
    <section className="feature-panel" aria-label="标签与智能视图管理">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">标签与智能视图</h2>
        <p className="feature-panel__scope">F1.5 标签组与保存视图</p>
      </header>

      <div className="workspace-panel__smart-views" role="tablist" aria-label="管理分区">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'smart-views'}
          onClick={() => setSection('smart-views')}
        >
          智能视图
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'tag-groups'}
          onClick={() => setSection('tag-groups')}
        >
          标签分组
        </button>
      </div>

      {conflictsText.length > 0 && (
        <p className="feature-panel__error" role="alert">
          {conflictsText.join('；')}
        </p>
      )}

      {section === 'tag-groups' ? (
        <>
          <ul aria-label="标签分组列表">
            {(document?.tagGroups ?? []).map((group) => (
              <li key={group.groupId}>
                <span>{group.name}：{group.tags.join('、')}</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setTagGroupDraft(createTagGroupDraft(group))}
                >
                  编辑
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => commit(removeTagGroup(document, group.groupId))}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
          <div aria-label="标签分组表单">
            <label>
              分组名称
              <input
                value={tagGroupDraft.name}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setTagGroupDraft((previous) => ({ ...previous, name: changeEvent.target.value }))
                }
              />
            </label>
            <label>
              标签（用逗号或顿号分隔）
              <input
                value={tagGroupDraft.tagsText}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setTagGroupDraft((previous) => ({ ...previous, tagsText: changeEvent.target.value }))
                }
              />
            </label>
            <label>
              色标
              <input
                value={tagGroupDraft.color}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setTagGroupDraft((previous) => ({ ...previous, color: changeEvent.target.value }))
                }
              />
            </label>
            <button type="button" disabled={disabled} onClick={submitTagGroup}>
              保存标签分组
            </button>
            <button type="button" disabled={disabled} onClick={() => setTagGroupDraft(EMPTY_TAG_GROUP_DRAFT)}>
              清空
            </button>
          </div>
        </>
      ) : (
        <>
          <ul aria-label="智能视图列表">
            {(document?.smartViews ?? []).map((view) => (
              <li key={view.viewId}>
                <span>{view.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    setSmartViewDraft(createSmartViewDraft(view));
                    onActiveFilterChange?.(view.filter);
                  }}
                >
                  应用
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setSmartViewDraft(createSmartViewDraft(view))}
                >
                  编辑
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => commit(removeSmartView(document, view.viewId))}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
          <div aria-label="智能视图表单">
            <label>
              视图名称
              <input
                value={smartViewDraft.name}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setSmartViewDraft((previous) => ({ ...previous, name: changeEvent.target.value }))
                }
              />
            </label>
            <div aria-label="状态条件">
              {NODE_STATUS_ORDER.map((status) => (
                <label key={status}>
                  <input
                    type="checkbox"
                    checked={smartViewDraft.statuses.includes(status)}
                    disabled={disabled}
                    onChange={() => toggleDraftStatus(status)}
                  />
                  {NODE_STATUS_LABELS[status]}
                </label>
              ))}
            </div>
            <label>
              标签（用逗号或顿号分隔）
              <input
                value={smartViewDraft.tagsText}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setSmartViewDraft((previous) => ({ ...previous, tagsText: changeEvent.target.value }))
                }
              />
            </label>
            <label>
              标签匹配方式
              <select
                value={smartViewDraft.tagMatchMode}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setSmartViewDraft((previous) => ({
                    ...previous,
                    tagMatchMode: changeEvent.target.value === 'all' ? 'all' : 'any',
                  }))
                }
              >
                <option value="any">任一标签</option>
                <option value="all">全部标签</option>
              </select>
            </label>
            <label>
              字数下限
              <input
                value={smartViewDraft.wordCountMin}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setSmartViewDraft((previous) => ({
                    ...previous,
                    wordCountMin: changeEvent.target.value,
                  }))
                }
              />
            </label>
            <label>
              字数上限
              <input
                value={smartViewDraft.wordCountMax}
                disabled={disabled}
                onChange={(changeEvent) =>
                  setSmartViewDraft((previous) => ({
                    ...previous,
                    wordCountMax: changeEvent.target.value,
                  }))
                }
              />
            </label>
            <button type="button" disabled={disabled} onClick={submitSmartView}>
              保存智能视图
            </button>
            <button type="button" disabled={disabled} onClick={() => setSmartViewDraft(EMPTY_SMART_VIEW_DRAFT)}>
              清空
            </button>
          </div>
        </>
      )}
    </section>
  );
}
