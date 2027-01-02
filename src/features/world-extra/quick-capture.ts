import { z } from "zod";
import {
  buildScrapbookEntry,
  buildScrapbookInsertText,
  normalizeScrapbookCaptureDraft,
  parseScrapbookTags,
  validateScrapbookRelativePath,
  type ScrapbookEntry,
} from "../../core/world/scrapbook-capture";
import { generateHighEntropyDelimiter, neutralizeRoleMarkers } from "../../core/context";

export const QUICK_CAPTURE_HOTKEY = "Control+Shift+K";
export const QUICK_CAPTURE_DROP_MIME = "application/x-xiopus-scrapbook-entry";

export const QuickCaptureHotkeyEventSchema = z.strictObject({
  key: z.string().min(1),
  ctrlKey: z.boolean().prefault(false),
  metaKey: z.boolean().prefault(false),
  shiftKey: z.boolean().prefault(false),
  altKey: z.boolean().prefault(false),
  editableTarget: z.boolean().prefault(false),
});
export type QuickCaptureHotkeyEvent = z.input<typeof QuickCaptureHotkeyEventSchema>;

export const QuickCaptureHotkeyResultSchema = z.strictObject({
  shouldCapture: z.boolean(),
  reason: z.string(),
});
export type QuickCaptureHotkeyResult = z.infer<typeof QuickCaptureHotkeyResultSchema>;

export const QuickCaptureDragPayloadSchema = z.strictObject({
  entryId: z.uuidv7(),
  text: z.string().trim().min(1),
  sourceSceneId: z.uuidv7().nullable().prefault(null),
  sourceScenePath: z.string().nullable().prefault(null),
  tags: z.array(z.string().trim().min(1)).prefault([]),
  createdAt: z.iso.datetime(),
});
export type QuickCaptureDragPayload = z.infer<typeof QuickCaptureDragPayloadSchema>;

export const QuickCaptureDropTargetSchema = z.strictObject({
  sceneRelativePath: z.string().trim().min(1),
  sceneText: z.string(),
  utf16InsertOffset: z.number().int().nonnegative(),
  nodeId: z.uuidv7().nullable().prefault(null),
});
export type QuickCaptureDropTarget = z.infer<typeof QuickCaptureDropTargetSchema>;

export const QuickCaptureSceneWritePlanSchema = z.strictObject({
  kind: z.literal("quick-capture-scene-write-plan"),
  entryId: z.uuidv7(),
  sceneRelativePath: z.string().min(1),
  nodeId: z.uuidv7().nullable(),
  utf16InsertOffset: z.number().int().nonnegative(),
  resultingText: z.string(),
  resultingUtf16Length: z.number().int().nonnegative(),
  delimiter: z.string().min(1),
  requiresSnapshotBeforeWrite: z.literal(true),
  canWriteSourceOfTruth: z.literal(false),
});
export type QuickCaptureSceneWritePlan = z.infer<typeof QuickCaptureSceneWritePlanSchema>;

export const QuickCaptureHotkeyPlanSchema = z.strictObject({
  kind: z.literal("quick-capture-hotkey-plan"),
  entry: z.object({
    entryId: z.uuidv7(),
    text: z.string().min(1),
    sourceSceneId: z.uuidv7().nullable(),
    sourceScenePath: z.string().nullable(),
    tags: z.array(z.string().min(1)),
    createdAt: z.iso.datetime(),
  }),
  normalizedText: z.string(),
  tags: z.array(z.string().min(1)),
  delimiter: z.string().min(1),
  canWriteSourceOfTruth: z.literal(false),
});
export type QuickCaptureHotkeyPlan = z.infer<typeof QuickCaptureHotkeyPlanSchema>;

export function shouldOpenQuickCapture(
  rawEvent: QuickCaptureHotkeyEvent,
  enabled: boolean = true,
): QuickCaptureHotkeyResult {
  const event = QuickCaptureHotkeyEventSchema.parse(rawEvent);
  if (!enabled) {
    return QuickCaptureHotkeyResultSchema.parse({ shouldCapture: false, reason: "快捷键捕获已关闭" });
  }
  const isControlCombination = event.ctrlKey && !event.metaKey && !event.altKey && event.shiftKey;
  if (!isControlCombination || event.key.toLowerCase() !== "k") {
    return QuickCaptureHotkeyResultSchema.parse({ shouldCapture: false, reason: "非素材箱全局快捷键" });
  }
  if (event.editableTarget) {
    return QuickCaptureHotkeyResultSchema.parse({
      shouldCapture: false,
      reason: "编辑区内保留浏览器原生快捷键，不打断输入",
    });
  }
  return QuickCaptureHotkeyResultSchema.parse({ shouldCapture: true, reason: "" });
}

export function buildQuickCaptureFromHotkey(
  rawDraft: unknown,
  options: { readonly entryId: string; readonly createdAt?: string },
): { ok: true; plan: QuickCaptureHotkeyPlan } | { ok: false; issues: string[] } {
  const built = buildScrapbookEntry(rawDraft, options);
  if (!built.ok) {
    return built;
  }
  const normalized = normalizeScrapbookCaptureDraft(rawDraft, options.createdAt);
  return {
    ok: true,
    plan: QuickCaptureHotkeyPlanSchema.parse({
      kind: "quick-capture-hotkey-plan",
      entry: built.entry,
      normalizedText: normalized.text,
      tags: parseScrapbookTags(normalized.tags.join("、")),
      delimiter: generateHighEntropyDelimiter(),
      canWriteSourceOfTruth: false,
    }),
  };
}

export function buildQuickCaptureDropWritePlan(
  rawPayload: unknown,
  rawTarget: unknown,
): { ok: true; plan: QuickCaptureSceneWritePlan } | { ok: false; issues: string[] } {
  const parsedPayload = QuickCaptureDragPayloadSchema.safeParse(rawPayload);
  const parsedTarget = QuickCaptureDropTargetSchema.safeParse(rawTarget);
  const issues: string[] = [];
  if (!parsedPayload.success) {
    issues.push(...parsedPayload.error.issues.map((issue) => issue.message));
  }
  if (!parsedTarget.success) {
    issues.push(...parsedTarget.error.issues.map((issue) => issue.message));
  }
  if (issues.length > 0 || !parsedPayload.success || !parsedTarget.success) {
    return { ok: false, issues };
  }
  const payload = parsedPayload.data;
  const target = parsedTarget.data;
  if (!validateScrapbookRelativePath(target.sceneRelativePath)) {
    return { ok: false, issues: ["目标场景须为不含 .. 的 UTF-8 相对路径"] };
  }
  const offset = target.utf16InsertOffset;
  if (offset > target.sceneText.length) {
    return { ok: false, issues: ["拖入位置 UTF-16 偏移越界"] };
  }

  const entry: ScrapbookEntry = {
    entryId: payload.entryId,
    text: payload.text,
    sourceSceneId: payload.sourceSceneId,
    sourceScenePath: payload.sourceScenePath !== null && validateScrapbookRelativePath(payload.sourceScenePath)
      ? payload.sourceScenePath
      : null,
    tags: payload.tags,
    createdAt: payload.createdAt,
  };
  const delimiter = generateHighEntropyDelimiter();
  const insertText = buildScrapbookInsertText(entry, { delimiter });
  const resultingText =
    target.sceneText.slice(0, offset) + insertText.text + target.sceneText.slice(offset);

  return {
    ok: true,
    plan: QuickCaptureSceneWritePlanSchema.parse({
      kind: "quick-capture-scene-write-plan",
      entryId: entry.entryId,
      sceneRelativePath: target.sceneRelativePath,
      nodeId: target.nodeId,
      utf16InsertOffset: offset,
      resultingText,
      resultingUtf16Length: resultingText.length,
      delimiter,
      requiresSnapshotBeforeWrite: true,
      canWriteSourceOfTruth: false,
    }),
  };
}

export function serializeQuickCaptureDragPayload(entry: ScrapbookEntry): string {
  return JSON.stringify(QuickCaptureDragPayloadSchema.parse(entry));
}

export function parseQuickCaptureDragPayload(rawText: string): {
  ok: true;
  payload: QuickCaptureDragPayload;
} | { ok: false; issues: string[] } {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return { ok: false, issues: ["拖入数据不是合法 JSON"] };
  }
  const parsed = QuickCaptureDragPayloadSchema.safeParse(parsedJson);
  return parsed.success
    ? { ok: true, payload: parsed.data }
    : { ok: false, issues: parsed.error.issues.map((issue) => issue.message) };
}

/** 素材文字仅作为数据经高熵分隔符写入计划；角色标记中性化后仍保留原文供审阅。 */
export function buildQuickCaptureBodyPreview(text: string): string {
  return neutralizeRoleMarkers(text);
}
