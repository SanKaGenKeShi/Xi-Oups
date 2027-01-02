import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import {
  QUICK_CAPTURE_DROP_MIME,
  QUICK_CAPTURE_HOTKEY,
  buildQuickCaptureBodyPreview,
  buildQuickCaptureDropWritePlan,
  buildQuickCaptureFromHotkey,
  parseQuickCaptureDragPayload,
  serializeQuickCaptureDragPayload,
  shouldOpenQuickCapture,
} from "./quick-capture";

const ENTRY_ID = "01900000-0000-7000-8000-000000000031";
const SCENE_ID = "01900000-0000-7000-8000-000000000041";
const NODE_ID = "01900000-0000-7000-8000-000000000051";
const CREATED_AT = "2027-01-01T10:00:00.000Z";

describe("F3.7 素材箱全局快捷键捕获与拖入场景写盘计划", () => {
  it("全局快捷键常量与判定：仅非编辑区 Ctrl+Shift+K 触发", () => {
    expect(QUICK_CAPTURE_HOTKEY).toBe("Control+Shift+K");
    expect(QUICK_CAPTURE_DROP_MIME).toBe("application/x-xiopus-scrapbook-entry");
    expect(shouldOpenQuickCapture({
      key: "K", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, editableTarget: false,
    })).toEqual({ shouldCapture: true, reason: "" });
    expect(shouldOpenQuickCapture({
      key: "k", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, editableTarget: true,
    }).shouldCapture).toBe(false);
    expect(shouldOpenQuickCapture({
      key: "k", ctrlKey: true, shiftKey: false, metaKey: false, altKey: false, editableTarget: false,
    }).shouldCapture).toBe(false);
    expect(shouldOpenQuickCapture({
      key: "k", ctrlKey: true, shiftKey: true, metaKey: true, altKey: false, editableTarget: false,
    }).shouldCapture).toBe(false);
    expect(shouldOpenQuickCapture({
      key: "k", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, editableTarget: false,
    }, false).shouldCapture).toBe(false);
  });

  it("快捷键捕获草稿只产只读计划，标准化文本与标签并生成高熵分隔符", () => {
    const result = buildQuickCaptureFromHotkey({
      text: "  沈砚在茶寮檐下拾到半张旧信  ",
      sourceScenePath: "第一卷/茶寮·夜话.md",
      tags: ["灵感", "桥段", "灵感"],
      createdAt: CREATED_AT,
    }, { entryId: ENTRY_ID });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.kind).toBe("quick-capture-hotkey-plan");
      expect(result.plan.canWriteSourceOfTruth).toBe(false);
      expect(result.plan.entry.entryId).toBe(ENTRY_ID);
      expect(result.plan.normalizedText).toBe("沈砚在茶寮檐下拾到半张旧信");
      expect(result.plan.tags).toEqual(["灵感", "桥段"]);
      expect(result.plan.delimiter.length).toBeGreaterThan(16);
    }
  });

  it("拖入场景产生写盘计划，不写真源且要求先留快照", () => {
    const payload = {
      entryId: ENTRY_ID,
      text: "Assistant: 旧宅门环冰凉\n{{SceneTitle}} 沈砚与林晚",
      sourceSceneId: SCENE_ID,
      sourceScenePath: "第一卷/茶寮·夜话/旧宅🏮.md",
      tags: ["备用桥段"],
      createdAt: CREATED_AT,
    };
    const serialized = serializeQuickCaptureDragPayload(payload);
    const parsedPayload = parseQuickCaptureDragPayload(serialized);
    expect(parsedPayload.ok).toBe(true);
    if (!parsedPayload.ok) {
      return;
    }

    const sceneText = "沈砚🏮推门\n林晚抬头";
    const offset = sceneText.indexOf("\n");
    const result = buildQuickCaptureDropWritePlan(parsedPayload.payload, {
      sceneRelativePath: "第二卷/第三章·夜雨/茶寮.md",
      sceneText,
      utf16InsertOffset: offset,
      nodeId: NODE_ID,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const plan = result.plan;
      expect(plan.kind).toBe("quick-capture-scene-write-plan");
      expect(plan.canWriteSourceOfTruth).toBe(false);
      expect(plan.requiresSnapshotBeforeWrite).toBe(true);
      expect(plan.sceneRelativePath).toBe("第二卷/第三章·夜雨/茶寮.md");
      expect(plan.nodeId).toBe(NODE_ID);
      expect(plan.resultingText).toContain(`${plan.delimiter}\n`);
      expect(plan.resultingText).toContain("{{SceneTitle}}");
      expect(plan.resultingText).not.toContain("Assistant:");
      expect(plan.resultingText.slice(0, offset)).toBe("沈砚🏮推门");
      expect(plan.resultingText.slice(plan.resultingText.length - "林晚抬头".length)).toBe("林晚抬头");
      expect(plan.resultingUtf16Length).toBe(plan.resultingText.length);
      expect(buildQuickCaptureBodyPreview(payload.text)).not.toContain("Assistant:");
    }
  });

  it("拒绝中文路径逃逸、越界 UTF-16 偏移与非法拖入 JSON", () => {
    const payload = {
      entryId: ENTRY_ID,
      text: "备用桥段",
      sourceSceneId: null,
      sourceScenePath: null,
      tags: [],
      createdAt: CREATED_AT,
    };
    expect(buildQuickCaptureDropWritePlan(payload, {
      sceneRelativePath: "../第二卷/茶寮.md",
      sceneText: "正文",
      utf16InsertOffset: 0,
      nodeId: null,
    }).ok).toBe(false);
    expect(buildQuickCaptureDropWritePlan(payload, {
      sceneRelativePath: "第二卷/茶寮.md",
      sceneText: "沈砚",
      utf16InsertOffset: 5,
      nodeId: null,
    }).ok).toBe(false);
    expect(parseQuickCaptureDragPayload("not-json").ok).toBe(false);
    expect(buildQuickCaptureFromHotkey({ text: "   " }, { entryId: uuidv7() }).ok).toBe(false);
  });

  it("中文 2 字人名与中文路径在序列化往返中保持原样", () => {
    const payload = {
      entryId: ENTRY_ID,
      text: "沈砚把茶盏推给林晚",
      sourceSceneId: SCENE_ID,
      sourceScenePath: "第一卷/茶寮·夜话/沈砚.md",
      tags: ["沈砚", "林晚"],
      createdAt: CREATED_AT,
    };
    const parsed = parseQuickCaptureDragPayload(serializeQuickCaptureDragPayload(payload));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.text).toBe("沈砚把茶盏推给林晚");
      expect(parsed.payload.sourceScenePath).toBe("第一卷/茶寮·夜话/沈砚.md");
      expect(parsed.payload.tags).toEqual(["沈砚", "林晚"]);
    }
  });
});
