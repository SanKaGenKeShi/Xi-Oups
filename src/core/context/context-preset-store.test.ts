import { describe, expect, it } from "vitest";
import {
  applyContextPresetToSegments,
  ContextPresetSchema,
  createEmptyContextPresetStore,
  deleteContextPreset,
  loadContextPresetStore,
  saveContextPresetStore,
  selectContextPresetByName,
  upsertContextPreset,
} from "./context-preset-store";
import type { ContextSegment } from "./context-snapshot";

const PRESET_ONE = "01900000-0000-7000-8000-000000000101";
const PRESET_TWO = "01900000-0000-7000-8000-000000000102";

function createPreset(overrides: Record<string, unknown> = {}) {
  return ContextPresetSchema.parse({
    presetId: PRESET_ONE,
    name: "沈砚视点全卡优先",
    fixedSegmentIds: ["viewpoint-full-card"],
    excludedSegmentIds: ["surrounding-context"],
    tokenBudget: 2000,
    ...overrides,
  });
}

const SEGMENTS: ContextSegment[] = [
  {
    segmentId: "viewpoint-full-card",
    sourceLabel: "视点人物全卡",
    priority: 100,
    text: "沈砚，长安旧吏，正在追查三年前旧案。",
    indivisible: false,
  },
  {
    segmentId: "scene-card",
    sourceLabel: "场景卡",
    priority: 82,
    text: "场景卡：雨夜叩门，目标是拿到卷宗。",
    indivisible: false,
  },
  {
    segmentId: "surrounding-context",
    sourceLabel: "前后文正文",
    priority: 60,
    text: "雨点打在门环上，沈砚抬手敲门。",
    indivisible: false,
  },
];

describe("ContextPresetSchema", () => {
  it("接受中文预设名并拒绝固定段与排除段重叠", () => {
    const preset = createPreset();
    expect(preset.name).toBe("沈砚视点全卡优先");
    expect(
      ContextPresetSchema.safeParse({
        ...preset,
        excludedSegmentIds: ["viewpoint-full-card"],
      }).success,
    ).toBe(false);
  });
});

describe("context preset store", () => {
  it("中文名称重复时拒绝 upsert，按稳定 ID 可改名与删除", () => {
    const empty = createEmptyContextPresetStore();
    const first = upsertContextPreset(empty, createPreset());
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const duplicateName = upsertContextPreset(
      first.store,
      createPreset({ presetId: PRESET_TWO }),
    );
    expect(duplicateName).toEqual({ ok: false, reason: "duplicate_preset_name" });

    const renamed = upsertContextPreset(first.store, createPreset({ name: "雨夜审稿" }));
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.store.presets).toHaveLength(1);
      expect(renamed.store.presets[0].name).toBe("雨夜审稿");
      expect(deleteContextPreset(renamed.store, PRESET_ONE).ok).toBe(true);
    }
  });
});

describe("applyContextPresetToSegments", () => {
  it("固定段转为不可分，排除段不进入快照且预算裁剪沿用 assembleContextSnapshot", () => {
    const snapshot = applyContextPresetToSegments({
      snapshotId: "snapshot-preset-001",
      modelId: "gpt-test",
      tokenBudget: 2000,
      segments: SEGMENTS,
      preset: createPreset(),
    });
    const includedIds = snapshot.includedSegments.map((segment) => segment.segmentId);
    expect(includedIds).toContain("viewpoint-full-card");
    expect(includedIds).not.toContain("surrounding-context");
    expect(snapshot.excludedSegmentIds).toContain("surrounding-context");
    expect(
      snapshot.includedSegments.find((segment) => segment.segmentId === "viewpoint-full-card")
        ?.indivisible,
    ).toBe(true);
  });

  it("已保存预设经 load/save 往返后仍作用于固定段与排除段", () => {
    let persisted: unknown = createEmptyContextPresetStore();
    const persistence = {
      load: () => persisted as ReturnType<typeof createEmptyContextPresetStore>,
      save: (store: ReturnType<typeof createEmptyContextPresetStore>) => {
        persisted = store;
      },
    };
    const created = upsertContextPreset(loadContextPresetStore(persistence), createPreset());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(saveContextPresetStore(persistence, created.store).ok).toBe(true);

    const reloaded = loadContextPresetStore(persistence);
    const selected = selectContextPresetByName(reloaded, "沈砚视点全卡优先");
    expect(selected?.fixedSegmentIds).toEqual(["viewpoint-full-card"]);
    expect(selected?.excludedSegmentIds).toEqual(["surrounding-context"]);

    const snapshot = applyContextPresetToSegments({
      snapshotId: "snapshot-preset-002",
      modelId: "gpt-test",
      tokenBudget: 2000,
      reservedOutputTokens: 100,
      segments: SEGMENTS,
      preset: selected!,
    });
    expect(snapshot.includedSegments.map((segment) => segment.segmentId)).toContain("viewpoint-full-card");
    expect(snapshot.excludedSegmentIds).toContain("surrounding-context");
  });

  it("非法持久化内容与非法仓库均被拒绝或回退空仓库", () => {
    expect(loadContextPresetStore({ load: () => ({ presets: [{ name: "缺字段" }] }) as never })).toEqual(
      createEmptyContextPresetStore(),
    );
    expect(
      saveContextPresetStore({ save: () => undefined }, { presets: [{ name: "坏数据" }] } as never).ok,
    ).toBe(false);
  });
});
