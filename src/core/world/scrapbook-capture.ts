import { z } from "zod";
import { generateHighEntropyDelimiter, neutralizeRoleMarkers } from "../context/prompt-guard";

const StableIdSchema = z.uuidv7();
const SafeRelativePathSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (candidate) =>
      !candidate.includes("\\") &&
      !candidate.startsWith("/") &&
      !candidate.includes("\u0000") &&
      candidate.split("/").every((segment) => segment.length > 0 && segment !== "." && segment !== ".."),
    { message: "来源场景须为不含 .. 的 UTF-8 相对路径" },
  );

export const ScrapbookEntrySchema = z.strictObject({
  entryId: StableIdSchema,
  text: z.string().trim().min(1),
  sourceSceneId: StableIdSchema.nullable().prefault(null),
  sourceScenePath: SafeRelativePathSchema.nullable().prefault(null),
  tags: z.array(z.string().trim().min(1)).prefault([]),
  createdAt: z.iso.datetime(),
});
export type ScrapbookEntry = z.infer<typeof ScrapbookEntrySchema>;

export const ScrapbookCaptureDraftSchema = z.strictObject({
  text: z.string().prefault(""),
  sourceSceneId: StableIdSchema.nullable().prefault(null),
  sourceScenePath: SafeRelativePathSchema.nullable().prefault(null),
  tags: z.array(z.string().trim().min(1)).prefault([]),
  createdAt: z.iso.datetime().optional(),
});
export type ScrapbookCaptureDraft = z.infer<typeof ScrapbookCaptureDraftSchema>;

export const ScrapbookCaptureNormalizationSchema = z.strictObject({
  text: z.string(),
  sourceSceneId: StableIdSchema.nullable(),
  sourceScenePath: SafeRelativePathSchema.nullable(),
  tags: z.array(z.string().trim().min(1)),
  createdAt: z.iso.datetime(),
});
export type ScrapbookCaptureNormalization = z.infer<typeof ScrapbookCaptureNormalizationSchema>;

export interface ScrapbookInsertText {
  readonly delimiter: string;
  readonly text: string;
  readonly utf16Length: number;
}

export function normalizeScrapbookCaptureDraft(
  rawDraft: unknown,
  createdAt?: string,
): ScrapbookCaptureNormalization {
  const parsed = ScrapbookCaptureDraftSchema.safeParse(rawDraft ?? {});
  const candidates = parsed.success ? parsed.data : ScrapbookCaptureDraftSchema.parse({});
  const resolvedCreatedAt = createdAt ?? candidates.createdAt ?? new Date().toISOString();
  return {
    text: candidates.text.trim(),
    sourceSceneId: candidates.sourceSceneId,
    sourceScenePath: candidates.sourceScenePath,
    tags: [...new Set(candidates.tags.map((tag) => tag.trim()))].filter((tag) => tag.length > 0),
    createdAt: resolvedCreatedAt,
  };
}

export function buildScrapbookEntry(
  rawDraft: unknown,
  options: { readonly entryId: string; readonly createdAt?: string },
): { ok: true; entry: ScrapbookEntry } | { ok: false; issues: string[] } {
  const normalized = normalizeScrapbookCaptureDraft(rawDraft, options.createdAt);
  const parsed = ScrapbookEntrySchema.safeParse({
    entryId: options.entryId,
    text: normalized.text,
    sourceSceneId: normalized.sourceSceneId,
    sourceScenePath: normalized.sourceScenePath,
    tags: normalized.tags,
    createdAt: normalized.createdAt,
  });
  return parsed.success
    ? { ok: true, entry: parsed.data }
    : { ok: false, issues: parsed.error.issues.map((issue) => issue.message) };
}

export function parseScrapbookTags(text: string): string[] {
  return [...new Set(
    text
      .split(/[,，、\n]/)
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0),
  )];
}

export function buildScrapbookInsertText(
  entry: Pick<ScrapbookEntry, "text"> | string,
  options: { readonly delimiter?: string } = {},
): ScrapbookInsertText {
  // 用户素材只作为数据经高熵分隔符包裹，不参与模板变量解析；角色标记中性化后仍可原文审阅。
  const rawText = typeof entry === "string" ? entry : entry.text;
  const delimiter = options.delimiter ?? generateHighEntropyDelimiter();
  const safeText = neutralizeRoleMarkers(rawText);
  const text = `${delimiter}\n${safeText}\n${delimiter}`;
  return { delimiter, text, utf16Length: text.length };
}

export function validateScrapbookRelativePath(candidate: string): boolean {
  return SafeRelativePathSchema.safeParse(candidate).success;
}

export interface ScrapbookCaptureWritePlan {
  readonly entryId: string;
  readonly insertText: ScrapbookInsertText;
  readonly sceneRelativePath: string;
  readonly utf16InsertOffset: number;
  readonly utf16InsertLength: number;
  readonly resultingText: string;
  readonly resultingUtf16Length: number;
  readonly requiresSnapshotBeforeWrite: true;
  readonly overwritesSourceOfTruth: false;
}

export function buildScrapbookSceneWritePlan(
  entry: ScrapbookEntry,
  options: {
    readonly sceneRelativePath: string;
    readonly sceneText: string;
    readonly utf16InsertOffset: number;
    readonly delimiter?: string;
  },
): { ok: true; plan: ScrapbookCaptureWritePlan } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!validateScrapbookRelativePath(options.sceneRelativePath)) {
    issues.push("目标场景须为不含 .. 的 UTF-8 相对路径");
  }
  const offset = options.utf16InsertOffset;
  if (!Number.isInteger(offset) || offset < 0 || offset > options.sceneText.length) {
    issues.push("插入位置 UTF-16 偏移越界或不在码元边界");
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  const insertText = buildScrapbookInsertText(entry, { delimiter: options.delimiter });
  const resultingText =
    options.sceneText.slice(0, offset) + insertText.text + options.sceneText.slice(offset);
  return {
    ok: true,
    plan: {
      entryId: entry.entryId,
      insertText,
      sceneRelativePath: options.sceneRelativePath,
      utf16InsertOffset: offset,
      utf16InsertLength: insertText.utf16Length,
      resultingText,
      resultingUtf16Length: resultingText.length,
      requiresSnapshotBeforeWrite: true,
      overwritesSourceOfTruth: false,
    },
  };
}

export interface ScrapbookHotkeyCapturePlan {
  readonly entry: ScrapbookEntry;
  readonly requestedInsert: boolean;
  readonly sceneRelativePath: string | null;
  readonly delimiter: string | null;
}

export function buildScrapbookHotkeyCapturePlan(
  rawDraft: unknown,
  options: { readonly entryId: string; readonly createdAt?: string },
): { ok: true; plan: ScrapbookHotkeyCapturePlan } | { ok: false; issues: string[] } {
  const built = buildScrapbookEntry(rawDraft, options);
  if (!built.ok) {
    return built;
  }
  const entry = built.entry;
  return {
    ok: true,
    plan: {
      entry,
      requestedInsert: entry.sourceScenePath !== null,
      sceneRelativePath: entry.sourceScenePath,
      delimiter: entry.sourceScenePath === null ? null : generateHighEntropyDelimiter(),
    },
  };
}
