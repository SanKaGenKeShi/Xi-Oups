import { describe, expect, it } from "vitest";
import { createEmptySmartViewStoreDocument } from "../../core/workspace/smart-view-store";
import {
  buildSmartViewFromDraft,
  buildTagGroupFromDraft,
  createSmartViewDraft,
  createTagGroupDraft,
  parseTagInput,
  removeSmartView,
  removeTagGroup,
  saveSmartViewDraft,
  saveTagGroupDraft,
  type SmartViewDraft,
  type TagGroupDraft,
} from "./smart-view-manager-ui";

const GROUP_ONE = "01900000-0000-7000-8000-000000000111";
const GROUP_TWO = "01900000-0000-7000-8000-000000000112";
const VIEW_ONE = "01900000-0000-7000-8000-000000000113";
const VIEW_TWO = "01900000-0000-7000-8000-000000000114";

const EMPTY_VIEW_DRAFT_CLEAN: SmartViewDraft = {
  viewId: '',
  name: '全部场景',
  statuses: [],
  tagsText: '',
  tagMatchMode: 'any',
  wordCountMin: '',
  wordCountMax: '',
};

describe("标签分组与智能视图表单", () => {
  it("解析中文逗号、顿号与英文逗号分隔的标签", () => {
    expect(parseTagInput("夜雨，悬疑、沈砚, 旧案\n")).toEqual(["夜雨", "悬疑", "沈砚", "旧案"]);
  });

  it("中文标签分组保存、编辑与删除闭环，同名冲突被检出", () => {
    const draft: TagGroupDraft = {
      groupId: '',
      name: '夜雨线',
      tagsText: '夜雨、悬疑、沈砚',
      color: '#4b6584',
    };
    const created = saveTagGroupDraft(undefined, draft, () => GROUP_ONE);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.value.tagGroups[0]).toEqual({
      groupId: GROUP_ONE,
      name: '夜雨线',
      tags: ['夜雨', '悬疑', '沈砚'],
      color: '#4b6584',
    });

    const duplicate = saveTagGroupDraft(
      created.value,
      { ...draft, groupId: '' },
      () => GROUP_TWO,
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.conflicts.map((conflict) => conflict.kind)).toContain(
        'duplicate_tag_group_name',
      );
    }

    const editedDraft = createTagGroupDraft(created.value.tagGroups[0]);
    const edited = saveTagGroupDraft(
      created.value,
      { ...editedDraft, tagsText: '夜雨、沈砚' },
      () => GROUP_TWO,
    );
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.value.tagGroups[0].tags).toEqual(['夜雨', '沈砚']);
      expect(removeTagGroup(edited.value, GROUP_ONE).ok).toBe(true);
    }
  });

  it("中文智能视图保存与删除闭环，重复视图名报冲突", () => {
    const draft: SmartViewDraft = {
      viewId: '',
      name: '待修订夜雨',
      statuses: ['revising', 'needs_patch'],
      tagsText: '夜雨、悬疑',
      tagMatchMode: 'all',
      wordCountMin: '1000',
      wordCountMax: '9000',
    };
    const created = saveSmartViewDraft(undefined, draft, () => VIEW_ONE);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.value.smartViews[0].filter).toEqual({
      statuses: ['revising', 'needs_patch'],
      tags: ['夜雨', '悬疑'],
      tagMatchMode: 'all',
      characterIds: [],
      wordCountRange: { min: 1000, max: 9000 },
    });

    const duplicate = saveSmartViewDraft(created.value, draft, () => VIEW_TWO);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.conflicts.map((conflict) => conflict.kind)).toContain(
        'duplicate_view_name',
      );
    }

    const editedDraft = createSmartViewDraft(created.value.smartViews[0]);
    expect(editedDraft.tagsText).toBe('夜雨、悬疑');
    const renamed = saveSmartViewDraft(
      created.value,
      { ...editedDraft, name: '修订中夜雨' },
      () => VIEW_TWO,
    );
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.value.smartViews[0].viewId).toBe(VIEW_ONE);
      expect(removeSmartView(renamed.value, VIEW_ONE).ok).toBe(true);
    }
  });

  it("从草稿构造实体时按稳定 ID 入参，不依赖随机生成", () => {
    expect(buildTagGroupFromDraft({ groupId: '', name: '沈砚', tagsText: '沈砚', color: '' }, () => GROUP_ONE).groupId).toBe(GROUP_ONE);
    expect(buildSmartViewFromDraft(EMPTY_VIEW_DRAFT_CLEAN, () => VIEW_ONE).viewId).toBe(VIEW_ONE);
    expect(createEmptySmartViewStoreDocument().version).toBe(1);
  });
});
