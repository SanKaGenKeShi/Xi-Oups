import { describe, expect, it } from "vitest";
import {
  assertValidFormatPreset,
  findTransitionCycles,
  FormatPresetSchema,
  validateTransitions,
  type FormatPreset,
} from "./format-preset";

function loadPreset(presetJson: unknown): FormatPreset {
  return assertValidFormatPreset(presetJson);
}

const filmPreset = loadPreset(await import("../../../presets/formats/film-screenplay.json"));
const stagePreset = loadPreset(await import("../../../presets/formats/stage-play.json"));
const storyboardPreset = loadPreset(await import("../../../presets/formats/storyboard.json"));
const allPresets = [filmPreset, stagePreset, storyboardPreset];

describe("剧本格式预设 schema", () => {
  it("三份首批预设均通过 FormatPresetSchema 与语义校验", () => {
    for (const preset of allPresets) {
      expect(FormatPresetSchema.safeParse(preset).success).toBe(true);
      expect(validateTransitions(preset)).toEqual([]);
      expect(preset.lineElements.length).toBeGreaterThan(0);
      expect(Object.keys(preset.duration).sort()).toEqual(
        preset.lineElements.map((element) => element.elementId).sort(),
      );
    }
  });

  it("三份预设的 mode 与结构树层级显示名符合契约", () => {
    expect(allPresets.map((preset) => preset.mode)).toEqual(["screenplay", "stage", "storyboard"]);
    for (const preset of allPresets) {
      expect(preset.levelLabels).toEqual({ act: "幕", sequence: "场次", scene: "场景" });
    }
  });

  it("拒绝未知 mode 与缺失字段", () => {
    expect(
      FormatPresetSchema.safeParse({ ...filmPreset, mode: "novel" }).success,
    ).toBe(false);
    const { lineElements: _omittedLineElements, ...withoutElements } = filmPreset;
    expect(FormatPresetSchema.safeParse(withoutElements).success).toBe(false);
  });

  it("拒绝重复 elementId", () => {
    const duplicated: FormatPreset = {
      ...filmPreset,
      lineElements: [...filmPreset.lineElements, filmPreset.lineElements[0]],
    };
    expect(() => assertValidFormatPreset(duplicated)).toThrow("重复 elementId");
  });
});

describe("流转表防环校验", () => {
  it("三份预设的 Enter / Tab / Shift+Enter 流转图均无环", () => {
    for (const preset of allPresets) {
      expect(findTransitionCycles(preset)).toEqual([]);
    }
  });

  it("检测单个触发键内的流转环", () => {
    const cyclicPreset: FormatPreset = {
      ...filmPreset,
      transitions: {
        ...filmPreset.transitions,
        Tab: [
          { fromElementId: "action", toElementId: "character" },
          { fromElementId: "character", toElementId: "action" },
        ],
      },
    };
    const cycles = findTransitionCycles(cyclicPreset);
    expect(cycles).toHaveLength(1);
    expect(cycles[0].key).toBe("Tab");
    expect(cycles[0].elementIds.sort()).toEqual(["action", "character"]);
    expect(validateTransitions(cyclicPreset).some((message) => message.includes("流转成环"))).toBe(true);
  });

  it("检测指向未知元素的流转边", () => {
    const invalidPreset: FormatPreset = {
      ...filmPreset,
      transitions: {
        ...filmPreset.transitions,
        Enter: [...filmPreset.transitions.Enter, { fromElementId: "action", toElementId: "ghost" }],
      },
    };
    expect(validateTransitions(invalidPreset).some((message) => message.includes("未知目标元素"))).toBe(true);
  });
});
