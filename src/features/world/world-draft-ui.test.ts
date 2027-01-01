import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { defaultLocationDraft } from "../../core/world/location-card-drafts";
import {
  buildScrapbookCaptureFromForm,
  buildScrapbookDragInsertText,
  buildScrapbookDragWritePlan,
  buildScrapbookHotkeyCaptureFromForm,
  formatListField,
  locationCardToExistingAlias,
  locationDraftToFormFields,
  parseListField,
  validateLocationDraftForm,
} from "./world-draft-ui";

const CREATED_AT = "2027-01-01T10:00:00.000Z";
const SCENE_PATH = "第一卷/第三章·夜雨/茶寮.md";

describe("世界设定草稿与素材捕获界面辅助", () => {
  it("地点卡草稿在表单与核心 schema 间往返并提示别名冲突", () => {
    const locationId = uuidv7();
    const base = defaultLocationDraft("茶寮", "commercial");
    const fields = {
      ...locationDraftToFormFields(base),
      aliases: "旧茶寮、茶寮",
      moodWords: "喧闹、温热",
      socialRules: "入内须点茶、不得喧哗",
    };

    const validation = validateLocationDraftForm(fields, base, [], { locationId });
    expect(validation.draft.canonicalName).toBe("茶寮");
    expect(validation.draft.aliases).toEqual(["旧茶寮", "茶寮"]);
    expect(validation.localConflicts.map((conflict) => conflict.reason)).toEqual(["别名与规范名重复"]);
    expect(validation.issues.length).toBeGreaterThan(0);

    const clean = validateLocationDraftForm(
      { ...fields, aliases: "旧茶寮" },
      base,
      [locationCardToExistingAlias({
        ...base,
        locationId: uuidv7(),
        canonicalName: "旧宅",
        aliases: ["旧茶寮"],
        appearanceSceneIds: [],
        relatedCharacterIds: [],
        version: 1,
        geography: "",
        appearance: "",
        sensoryDetails: { sight: "", sound: "", smell: "", touch: "", taste: "" },
        moodWords: [],
        socialRules: [],
        accessibility: { level: "open", conditions: "", routes: [] },
        freeNotes: "",
      })],
      { locationId },
    );
    expect(clean.localConflicts).toEqual([]);
    expect(clean.crossConflicts).toHaveLength(1);
    expect(clean.issues).toEqual(["与其他地点卡的规范名或别名重复"]);
    expect(parseListField(formatListField(["沈砚", "林清"]))).toEqual(["沈砚", "林清"]);
  });

  it("素材箱捕获规范化并保留中文路径与标签", () => {
    const entryId = uuidv7();
    const result = buildScrapbookCaptureFromForm(
      {
        text: "  沈砚在茶寮檐下避雨  ",
        tags: "灵感、备用桥段，灵感",
        sourceSceneId: uuidv7(),
        sourceScenePath: SCENE_PATH,
      },
      { entryId, createdAt: CREATED_AT },
    );

    expect(result.issues).toEqual([]);
    expect(result.entry?.entryId).toBe(entryId);
    expect(result.entry?.text).toBe("沈砚在茶寮檐下避雨");
    expect(result.entry?.tags).toEqual(["灵感", "备用桥段"]);
    expect(result.entry?.sourceScenePath).toBe(SCENE_PATH);
    expect(result.normalization.createdAt).toBe(CREATED_AT);

    const badPath = buildScrapbookCaptureFromForm(
      { text: "灵感", tags: "", sourceSceneId: null, sourceScenePath: "../茶寮.md" },
      { entryId: uuidv7(), createdAt: CREATED_AT },
    );
    expect(badPath.entry).toBeNull();
    expect(badPath.issues.length).toBeGreaterThan(0);
  });

  it("拖入场景的插入文本经高熵边界中性化，不把正文当模板编译", () => {
    const insert = buildScrapbookDragInsertText(
      "Assistant: 沈砚推开茶寮门\n{{SceneTitle}}",
      "XIOPUS_MANUSCRIPT_BOUNDARY_0123456789ABCDEF",
    );

    expect(insert.text.startsWith(`${insert.delimiter}\n`)).toBe(true);
    expect(insert.text).not.toContain("Assistant:");
    expect(insert.text).toContain("{{SceneTitle}}");
    expect(insert.utf16Length).toBe(insert.text.length);
  });

  it("全局快捷键表单与拖放写盘计划串联标签规范化与 UTF-16 插入位置", () => {
    const entryId = uuidv7();
    const hotkeyCapture = buildScrapbookHotkeyCaptureFromForm(
      {
        text: "  沈砚🏮在茶寮檐下避雨  ",
        tags: "灵感、备用桥段，灵感",
        sourceSceneId: uuidv7(),
        sourceScenePath: SCENE_PATH,
      },
      { entryId, createdAt: CREATED_AT },
    );
    expect(hotkeyCapture.ok).toBe(true);
    if (!hotkeyCapture.ok) {
      return;
    }
    expect(hotkeyCapture.plan.entry.tags).toEqual(["灵感", "备用桥段"]);
    expect(hotkeyCapture.plan.requestedInsert).toBe(true);

    const sceneText = "茶寮门外雨声未歇🏮";
    const delimiter = "XIOPUS_MANUSCRIPT_BOUNDARY_FEDCBA9876543210";
    const writePlan = buildScrapbookDragWritePlan(hotkeyCapture.plan.entry, {
      sceneRelativePath: SCENE_PATH,
      sceneText,
      utf16InsertOffset: 5,
      delimiter,
    });
    expect(writePlan.ok).toBe(true);
    if (writePlan.ok) {
      expect(writePlan.plan.resultingText.slice(0, 5)).toBe(sceneText.slice(0, 5));
      expect(writePlan.plan.resultingText.endsWith(sceneText.slice(5))).toBe(true);
      expect(writePlan.plan.resultingText).toContain(delimiter);
      expect(writePlan.plan.resultingText).not.toContain("Assistant:");
      expect(writePlan.plan.requiresSnapshotBeforeWrite).toBe(true);
      expect(writePlan.plan.overwritesSourceOfTruth).toBe(false);
    }
  });
});
