import { describe, expect, it } from "vitest";
import { SmartViewFilterSchema } from "./smart-view";
import {
  combineSmartViewFilters,
  createEmptySmartViewStoreDocument,
  deduplicateSmartViewFilter,
  deduplicateTags,
  deleteSmartView,
  deleteTagGroup,
  detectSmartViewStoreConflicts,
  parseSmartViewStoreDocument,
  resolveTagGroupTags,
  upsertSmartView,
  upsertTagGroup,
} from "./smart-view-store";
import type { TagGroup } from "./smart-view-store";

const GROUP_ID = "01900000-0000-7000-8000-000000000601";
const OTHER_GROUP_ID = "01900000-0000-7000-8000-000000000602";
const VIEW_ID = "01900000-0000-7000-8000-000000000611";
const OTHER_VIEW_ID = "01900000-0000-7000-8000-000000000612";
const CHARACTER_ID = "01900000-0000-7000-8000-000000000621";

function createTagGroup(groupId: string, name: string, tags: string[]): TagGroup {
  return { groupId, name, tags, color: "" };
}

describe("smart-view-store", () => {
  it("持久化 schema 接受合法标签组、智能视图与组合筛选", () => {
    const document = createEmptySmartViewStoreDocument();
    const withGroup = upsertTagGroup(document, createTagGroup(GROUP_ID, "夜雨线", ["沈砚", "林舟"]));
    expect(withGroup.ok).toBe(true);
    if (!withGroup.ok) {
      return;
    }
    const withView = upsertSmartView(
      withGroup.value,
      {
        viewId: VIEW_ID,
        name: "夜雨修订",
        filter: SmartViewFilterSchema.parse({
          statuses: ["revising"],
          tags: ["夜雨线"],
          tagMatchMode: "all",
          characterIds: [CHARACTER_ID],
          wordCountRange: { min: 1000, max: 5000 },
        }),
      },
    );
    expect(withView.ok).toBe(true);
    if (!withView.ok) {
      return;
    }
    const parsed = parseSmartViewStoreDocument(withView.value);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.tagGroups[0].name).toBe("夜雨线");
      expect(parsed.value.smartViews[0].name).toBe("夜雨修订");
    }
  });

  it("检测名称重复、稳定 ID 重复与组内标签重复", () => {
    const document = {
      ...createEmptySmartViewStoreDocument(),
      tagGroups: [
        createTagGroup(GROUP_ID, "夜雨线", ["沈砚"]),
        createTagGroup(OTHER_GROUP_ID, "夜雨线", ["林舟"]),
      ],
      smartViews: [
        { viewId: VIEW_ID, name: "待修订", filter: SmartViewFilterSchema.parse({}) },
        { viewId: OTHER_VIEW_ID, name: "待修订", filter: SmartViewFilterSchema.parse({}) },
      ],
    };
    const kinds = detectSmartViewStoreConflicts(document).map((conflict) => conflict.kind);
    expect(kinds).toContain("duplicate_tag_group_name");
    expect(kinds).toContain("duplicate_view_name");

    const duplicateIdKinds = detectSmartViewStoreConflicts({
      ...createEmptySmartViewStoreDocument(),
      tagGroups: [
        createTagGroup(GROUP_ID, "甲组", ["沈砚"]),
        createTagGroup(GROUP_ID, "乙组", ["林舟"]),
      ],
    }).map((conflict) => conflict.kind);
    expect(duplicateIdKinds).toContain("duplicate_tag_group_id");

    const duplicateTag = upsertTagGroup(
      createEmptySmartViewStoreDocument(),
      createTagGroup(GROUP_ID, "夜雨线", ["沈砚", "沈砚"]),
    );
    expect(duplicateTag.ok).toBe(true);
    if (duplicateTag.ok) {
      expect(duplicateTag.value.tagGroups[0].tags).toEqual(["沈砚"]);
    }
  });

  it("编辑与删除视图、标签组时按稳定 ID 定位，不因改名断裂", () => {
    const document = createEmptySmartViewStoreDocument();
    const withGroup = upsertTagGroup(document, createTagGroup(GROUP_ID, "旧组名", ["沈砚"]));
    expect(withGroup.ok).toBe(true);
    if (!withGroup.ok) {
      return;
    }
    const renamed = upsertTagGroup(withGroup.value, createTagGroup(GROUP_ID, "新组名", ["沈砚", "林舟"]));
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.value.tagGroups).toHaveLength(1);
      expect(renamed.value.tagGroups[0].name).toBe("新组名");
      const deleted = deleteTagGroup(renamed.value, GROUP_ID);
      expect(deleted.ok).toBe(true);
      if (deleted.ok) {
        expect(deleted.value.tagGroups).toHaveLength(0);
      }
    }
    expect(deleteTagGroup(document, GROUP_ID).ok).toBe(false);

    const withView = upsertSmartView(document, {
      viewId: VIEW_ID,
      name: "初稿",
      filter: SmartViewFilterSchema.parse({ statuses: ["draft"] }),
    });
    expect(withView.ok).toBe(true);
    if (!withView.ok) {
      return;
    }
    const renamedView = upsertSmartView(withView.value, {
      viewId: VIEW_ID,
      name: "修订中",
      filter: SmartViewFilterSchema.parse({ statuses: ["revising"] }),
    });
    expect(renamedView.ok).toBe(true);
    if (renamedView.ok) {
      expect(renamedView.value.smartViews).toHaveLength(1);
      expect(renamedView.value.smartViews[0].filter.statuses).toEqual(["revising"]);
    }
    expect(deleteSmartView(document, VIEW_ID).ok).toBe(false);
  });

  it("组合筛选对标签、状态与角色去重，标签组展开为具体标签", () => {
    const filter = deduplicateSmartViewFilter(
      SmartViewFilterSchema.parse({
        statuses: ["draft", "draft"],
        tags: ["夜雨", "夜雨"],
        characterIds: [CHARACTER_ID, CHARACTER_ID],
      }),
    );
    expect(filter.statuses).toEqual(["draft"]);
    expect(filter.tags).toEqual(["夜雨"]);
    expect(filter.characterIds).toEqual([CHARACTER_ID]);
    expect(deduplicateTags(["沈砚", "沈砚", "  "])).toEqual(["沈砚"]);

    const tagGroups = [createTagGroup(GROUP_ID, "夜雨线", ["沈砚", "林舟"])];
    expect(resolveTagGroupTags(["夜雨线", "悬疑"], tagGroups)).toEqual(["沈砚", "林舟", "悬疑"]);

    const combined = combineSmartViewFilters(
      SmartViewFilterSchema.parse({ tags: ["夜雨线"], statuses: ["draft"] }),
      SmartViewFilterSchema.parse({ tags: ["悬疑"], statuses: ["revising"] }),
      tagGroups,
    );
    expect(combined.tags).toEqual(["沈砚", "林舟", "悬疑"]);
    expect(combined.statuses).toEqual(["draft", "revising"]);
  });

  it("非法持久化输入返回校验冲突而不是抛异常", () => {
    const invalid = parseSmartViewStoreDocument({ version: 2, tagGroups: [], smartViews: [] });
    expect(invalid.ok).toBe(false);
  });
});
