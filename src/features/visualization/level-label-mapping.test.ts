import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FormatPresetSchema, type LevelLabels } from "../../core/manuscript/format-preset";
import type { StructureLevelKind } from "../../core/workspace/project-model";
import {
  BRANCH_LEVEL_LABEL,
  buildLevelLabelMap,
  describeStructureNode,
  formatStructureDisplayName,
  getLevelLabel,
} from "./level-label-mapping";

function loadPresetLevelLabels(presetFileName: string): LevelLabels {
  const presetPath = resolve(process.cwd(), "presets/formats", presetFileName);
  return FormatPresetSchema.parse(JSON.parse(readFileSync(presetPath, "utf8"))).levelLabels;
}

describe("level-label-mapping", () => {
  it("按 film/stage/storyboard 预设映射幕、场次、场景显示名", () => {
    for (const presetFileName of ["film-screenplay.json", "stage-play.json", "storyboard.json"]) {
      const levelLabels = loadPresetLevelLabels(presetFileName);
      expect(getLevelLabel("act", levelLabels)).toBe("幕");
      expect(getLevelLabel("sequence", levelLabels)).toBe("场次");
      expect(getLevelLabel("scene", levelLabels)).toBe("场景");
      expect(formatStructureDisplayName("夜谈", "sequence", levelLabels)).toBe("场次 · 夜谈");
    }
  });

  it("interactive 预设的 act/sequence 与中文小说卷/章显示名不同，branch 保持分支节点", () => {
    const interactiveLabels = loadPresetLevelLabels("interactive-narrative.json");
    expect(interactiveLabels).toEqual({ act: "章", sequence: "节点", scene: "场景" });
    expect(buildLevelLabelMap(interactiveLabels)).toEqual({
      act: "章",
      sequence: "节点",
      scene: "场景",
      branch: BRANCH_LEVEL_LABEL,
    });
    expect(formatStructureDisplayName("城门抉择", "branch", interactiveLabels)).toBe(
      "分支节点 · 城门抉择",
    );

    const novelLabels: LevelLabels = { act: "卷", sequence: "章", scene: "场景" };
    expect(formatStructureDisplayName("卷 · 第一卷·起步", "act", novelLabels)).toBe("卷 · 第一卷·起步");
    expect(describeStructureNode("雨夜", "sequence", novelLabels)).toEqual({
      levelKind: "sequence",
      levelLabel: "章",
      displayName: "章 · 雨夜",
    });
  });

  it("缺省或空标签回退到通用卷/幕、章/集/场次与场景", () => {
    const allKinds: StructureLevelKind[] = ["act", "sequence", "scene", "branch"];
    expect(allKinds.map((kind) => getLevelLabel(kind))).toEqual([
      "卷/幕",
      "章/集/场次",
      "场景",
      BRANCH_LEVEL_LABEL,
    ]);
    expect(formatStructureDisplayName("  ", "scene")).toBe("场景");
    expect(formatStructureDisplayName("  开端  ", "scene", { scene: "  " })).toBe("场景 · 开端");
  });
});
