import { z } from "zod";
import { assembleContextSnapshot } from "./context-assembler-base";
import type { AssembleContextInput } from "./context-assembler-base";
import { ContextSegmentSchema, ContextSnapshotSchema } from "./context-snapshot";
import type { ContextSegment, ContextSnapshot } from "./context-snapshot";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

/** 固定段 ID 与排除段 ID 互斥，避免预设同时要求保留和排除同一段。 */
export const ContextPresetSchema = z
  .strictObject({
    presetId: StableIdSchema,
    name: NonEmptyTextSchema,
    fixedSegmentIds: z.array(z.string().min(1)).prefault([]),
    excludedSegmentIds: z.array(z.string().min(1)).prefault([]),
    tokenBudget: z.number().int().positive(),
    reservedOutputTokens: z.number().int().nonnegative().optional(),
  })
  .refine(
    (preset) =>
      preset.fixedSegmentIds.every(
        (fixedId) => !preset.excludedSegmentIds.includes(fixedId),
      ),
    { message: "固定段与排除段不能重叠", path: ["excludedSegmentIds"] },
  )
  .refine(
    (preset) =>
      new Set(preset.fixedSegmentIds).size === preset.fixedSegmentIds.length &&
      new Set(preset.excludedSegmentIds).size === preset.excludedSegmentIds.length,
    { message: "段 ID 不能重复", path: ["fixedSegmentIds"] },
  );
export type ContextPreset = z.infer<typeof ContextPresetSchema>;

export const ContextPresetStoreSchema = z.strictObject({
  presets: z.array(ContextPresetSchema).prefault([]),
});
export type ContextPresetStore = z.infer<typeof ContextPresetStoreSchema>;

export type ContextPresetStoreResult =
  | { ok: true; store: ContextPresetStore; preset?: ContextPreset }
  | { ok: false; reason: "duplicate_preset_name" | "invalid_preset" | "preset_not_found" };

export type ContextPresetPersistence = {
  readonly load: () => ContextPresetStore;
  readonly save: (store: ContextPresetStore) => void;
};

/**
 * 已保存预设经注入的 load/save 读写，核心层不接触平台 API；
 * 传入非法持久化内容时回退空仓库，避免坏数据卡住编辑界面。
 */
export function loadContextPresetStore(
  persistence: Pick<ContextPresetPersistence, "load">,
): ContextPresetStore {
  const parsed = ContextPresetStoreSchema.safeParse(persistence.load());
  return parsed.success ? parsed.data : createEmptyContextPresetStore();
}

export function saveContextPresetStore(
  persistence: Pick<ContextPresetPersistence, "save">,
  store: ContextPresetStore,
): ContextPresetStoreResult {
  const parsed = ContextPresetStoreSchema.safeParse(store);
  if (!parsed.success) {
    return { ok: false, reason: "invalid_preset" };
  }
  persistence.save(parsed.data);
  return { ok: true, store: parsed.data };
}

export function selectContextPresetByName(
  store: ContextPresetStore,
  presetName: string,
): ContextPreset | undefined {
  return store.presets.find((preset) => preset.name === presetName);
}

export function createEmptyContextPresetStore(): ContextPresetStore {
  return ContextPresetStoreSchema.parse({ presets: [] });
}

export function upsertContextPreset(
  store: ContextPresetStore,
  preset: ContextPreset,
): ContextPresetStoreResult {
  const parsedPreset = ContextPresetSchema.safeParse(preset);
  if (!parsedPreset.success) {
    return { ok: false, reason: "invalid_preset" };
  }
  const normalizedPreset = parsedPreset.data;
  const existingIndex = store.presets.findIndex(
    (item) => item.presetId === normalizedPreset.presetId,
  );
  if (
    store.presets.some(
      (item, index) =>
        index !== existingIndex && item.name === normalizedPreset.name,
    )
  ) {
    return { ok: false, reason: "duplicate_preset_name" };
  }
  const presets = [...store.presets];
  if (existingIndex >= 0) {
    presets[existingIndex] = normalizedPreset;
  } else {
    presets.push(normalizedPreset);
  }
  return { ok: true, store: ContextPresetStoreSchema.parse({ presets }) };
}

export function deleteContextPreset(
  store: ContextPresetStore,
  presetId: string,
): ContextPresetStoreResult {
  if (!store.presets.some((item) => item.presetId === presetId)) {
    return { ok: false, reason: "invalid_preset" };
  }
  return {
    ok: true,
    store: ContextPresetStoreSchema.parse({
      presets: store.presets.filter((item) => item.presetId !== presetId),
    }),
  };
}

export interface ApplyContextPresetInput extends Omit<AssembleContextInput, "segments"> {
  segments: readonly ContextSegment[];
  preset: ContextPreset;
}

/**
 * 预设只改段落的 fixed/排除属性，并形成不可分前缀 + 排除掩码；
 * 最终纳排与 token 预算裁剪完全交给 assembleContextSnapshot，避免双份预算语义。
 */
export function applyContextPresetToSegments(
  input: ApplyContextPresetInput,
): ContextSnapshot {
  const fixedIds = new Set(input.preset.fixedSegmentIds);
  const excludedIds = new Set(input.preset.excludedSegmentIds);
  const segments: ContextSegment[] = input.segments.map((segment) =>
    ContextSegmentSchema.parse({
      ...segment,
      indivisible: fixedIds.has(segment.segmentId) ? true : segment.indivisible,
    }),
  );

  const snapshot = assembleContextSnapshot({
    snapshotId: input.snapshotId,
    modelId: input.modelId,
    tokenBudget: input.preset.tokenBudget,
    reservedOutputTokens:
      input.preset.reservedOutputTokens ?? input.reservedOutputTokens,
    segments,
  });

  // 排除掩码由预设显式决定，与预算裁剪产生的排除段合并并保持去重。
  const excludedSegmentIds = [...new Set([...snapshot.excludedSegmentIds, ...excludedIds])];
  const excludedSegmentIdSet = new Set(excludedSegmentIds);
  const includedSegments = snapshot.includedSegments.filter(
    (segment) => !excludedSegmentIdSet.has(segment.segmentId),
  );
  const excludedSegments = [...snapshot.excludedSegments];
  for (const segment of segments) {
    if (
      excludedIds.has(segment.segmentId) &&
      !excludedSegments.some((item) => item.segmentId === segment.segmentId)
    ) {
      excludedSegments.push(segment);
    }
  }
  return ContextSnapshotSchema.parse({
    ...snapshot,
    includedSegments,
    excludedSegmentIds,
    excludedSegments,
  });
}
