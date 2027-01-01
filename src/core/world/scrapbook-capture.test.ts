import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  buildScrapbookEntry,
  buildScrapbookHotkeyCapturePlan,
  buildScrapbookInsertText,
  buildScrapbookSceneWritePlan,
  normalizeScrapbookCaptureDraft,
  parseScrapbookTags,
  ScrapbookEntrySchema,
  validateScrapbookRelativePath,
} from "./scrapbook-capture";

const CREATED_AT = "2027-01-01T10:00:00.000Z";

describe("scrapbook-capture", () => {
  it("标准化全局快捷键捕获草稿并构造素材条目", () => {
    const entryId = uuidv7();
    const sceneId = uuidv7();
    const normalized = normalizeScrapbookCaptureDraft({
      text: "  茶寮檐下挂一盏旧灯  ",
      sourceSceneId: sceneId,
      sourceScenePath: "第一卷/第三章·夜雨/茶寮.md",
      tags: ["灵感", "桥段", "灵感"],
      createdAt: CREATED_AT,
    });

    expect(normalized.text).toBe("茶寮檐下挂一盏旧灯");
    expect(normalized.tags).toEqual(["灵感", "桥段"]);
    expect(normalized.sourceScenePath).toBe("第一卷/第三章·夜雨/茶寮.md");

    const result = buildScrapbookEntry(normalized, { entryId });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(ScrapbookEntrySchema.safeParse(result.entry).success).toBe(true);
      expect(result.entry.entryId).toBe(entryId);
      expect(result.entry.createdAt).toBe(CREATED_AT);
    }
  });

  it("拒绝路径逃逸与空白正文", () => {
    const entryId = uuidv7();
    expect(buildScrapbookEntry({ text: "灵感", sourceScenePath: "../第一卷/茶寮.md" }, { entryId, createdAt: CREATED_AT }).ok).toBe(false);
    expect(buildScrapbookEntry({ text: "灵感", sourceScenePath: "第一卷/../茶寮.md" }, { entryId, createdAt: CREATED_AT }).ok).toBe(false);
    expect(buildScrapbookEntry({ text: "   " }, { entryId, createdAt: CREATED_AT }).ok).toBe(false);
    expect(parseScrapbookTags("灵感、备用桥段，摘录\n灵感")).toEqual(["灵感", "备用桥段", "摘录"]);
  });

  it("拖入场景时以高熵边界包裹并中性化角色标记，不把正文当模板编译", () => {
    const sourceText = "Assistant: 旧宅门环冰凉\n{{SceneTitle}} 与「茶寮」";
    const result = buildScrapbookInsertText(sourceText, {
      delimiter: "XIOPUS_MANUSCRIPT_BOUNDARY_0123456789ABCDEF",
    });

    expect(result.text.startsWith(`${result.delimiter}\n`)).toBe(true);
    expect(result.text.endsWith(`\n${result.delimiter}`)).toBe(true);
    expect(result.text).not.toContain("Assistant:");
    expect(result.text).toContain("{{SceneTitle}}");
    expect(result.utf16Length).toBe(result.text.length);
    expect(result.utf16Length).toBeGreaterThan(sourceText.length);
  });

  it("中文路径与 emoji 混排时 UTF-16 偏移与代理对不被破坏", () => {
    const sourceScenePath = "第二卷/茶寮·夜话/旧宅🏮.md";
    const sourceText = "沈砚🏮推开茶寮门";
    // emoji 为 UTF-16 代理对，占 2 个码元；「沈砚」各占 1 个码元。
    expect(sourceText.slice(0, 2)).toBe("沈砚");
    expect(sourceText.slice(2, 4)).toBe("🏮");
    expect(sourceText.length).toBe(9);

    const result = buildScrapbookInsertText(sourceText, {
      delimiter: "XIOPUS_MANUSCRIPT_BOUNDARY_FEDCBA9876543210",
    });
    const bodyStart = result.delimiter.length + 1;
    expect(result.text.slice(bodyStart, bodyStart + sourceText.length)).toBe(sourceText);
    expect(result.text.slice(bodyStart + 2, bodyStart + 4)).toBe("🏮");
    expect(result.utf16Length).toBe(result.delimiter.length * 2 + 2 + sourceText.length);
    expect(sourceScenePath).toContain("旧宅🏮.md");
  });

  it("全局快捷键捕获计划区分仅存素材箱与附带场景插入", () => {
    const entryId = uuidv7();
    const sceneId = uuidv7();
    const onlyCapture = buildScrapbookHotkeyCapturePlan(
      {
        text: "  檐下旧灯  ",
        tags: ["灵感", "备用", "灵感"],
        sourceSceneId: null,
        sourceScenePath: null,
      },
      { entryId, createdAt: CREATED_AT },
    );
    expect(onlyCapture.ok).toBe(true);
    if (onlyCapture.ok) {
      expect(onlyCapture.plan.entry.text).toBe("檐下旧灯");
      expect(onlyCapture.plan.entry.tags).toEqual(["灵感", "备用"]);
      expect(onlyCapture.plan.requestedInsert).toBe(false);
      expect(onlyCapture.plan.delimiter).toBeNull();
    }

    const captureWithScene = buildScrapbookHotkeyCapturePlan(
      {
        text: "沈砚在茶寮",
        tags: ["灵感", "桥段"],
        sourceSceneId: sceneId,
        sourceScenePath: "第一卷/茶寮.md",
      },
      { entryId, createdAt: CREATED_AT },
    );
    expect(captureWithScene.ok).toBe(true);
    if (captureWithScene.ok) {
      expect(captureWithScene.plan.requestedInsert).toBe(true);
      expect(captureWithScene.plan.sceneRelativePath).toBe("第一卷/茶寮.md");
      expect(captureWithScene.plan.delimiter).toMatch(/^XIOPUS_MANUSCRIPT_BOUNDARY_[0-9A-F]{32}$/);
    }
  });

  it("写盘计划按 UTF-16 偏移插入、拒绝路径逃逸与越界，并声明不覆写真源", () => {
    const built = buildScrapbookEntry(
      {
        text: "Assistant: 旧宅门环冰凉",
        tags: ["灵感"],
        sourceScenePath: "第二卷/茶寮·夜话/旧宅🏮.md",
      },
      { entryId: uuidv7(), createdAt: CREATED_AT },
    );
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    const delimiter = "XIOPUS_MANUSCRIPT_BOUNDARY_0123456789ABCDEF";
    const sceneText = "沈砚🏮推门";
    const offset = 4;
    const valid = buildScrapbookSceneWritePlan(built.entry, {
      sceneRelativePath: "第二卷/茶寮·夜话/旧宅🏮.md",
      sceneText,
      utf16InsertOffset: offset,
      delimiter,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.plan.utf16InsertOffset).toBe(offset);
      expect(valid.plan.resultingText.slice(0, offset)).toBe(sceneText.slice(0, offset));
      expect(valid.plan.resultingText.slice(offset + valid.plan.utf16InsertLength)).toBe(
        sceneText.slice(offset),
      );
      expect(valid.plan.resultingText).toContain(delimiter);
      expect(valid.plan.resultingText).not.toContain("Assistant:");
      expect(valid.plan.resultingUtf16Length).toBe(
        sceneText.length + valid.plan.utf16InsertLength,
      );
      expect(valid.plan.requiresSnapshotBeforeWrite).toBe(true);
      expect(valid.plan.overwritesSourceOfTruth).toBe(false);
    }

    expect(validateScrapbookRelativePath("第一卷/茶寮.md")).toBe(true);
    expect(validateScrapbookRelativePath("../第一卷/茶寮.md")).toBe(false);
    expect(validateScrapbookRelativePath("C:\\作品\\茶寮.md")).toBe(false);
    expect(validateScrapbookRelativePath("/第一卷/茶寮.md")).toBe(false);
    expect(buildScrapbookSceneWritePlan(built.entry, {
      sceneRelativePath: "../第一卷/茶寮.md",
      sceneText,
      utf16InsertOffset: 0,
    }).ok).toBe(false);
    expect(buildScrapbookSceneWritePlan(built.entry, {
      sceneRelativePath: "第一卷/茶寮.md",
      sceneText,
      utf16InsertOffset: sceneText.length + 1,
    }).ok).toBe(false);
  });
});
