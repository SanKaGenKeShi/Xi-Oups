import { describe, expect, it } from "vitest";
import {
  findDuplicateLocations,
  findDuplicateLocationsInNumberedScenes,
} from "./duplicate-location-check";
import { assertValidFormatPreset, type FormatPreset } from "./format-preset";
import { numberScreenplayScenes } from "./screenplay-numbering";

const filmPreset = assertValidFormatPreset(
  await import("../../../presets/formats/film-screenplay.json"),
) as FormatPreset;
const storyboardPreset = assertValidFormatPreset(
  await import("../../../presets/formats/storyboard.json"),
) as FormatPreset;

describe("F6.3 同名与高度相似地点提醒", () => {
  it("中文 2 字地点「茶寮」「茶馆」编辑距离为 1 时给出可定位提醒", () => {
    const result = findDuplicateLocations(
      [
        { sceneId: "s1", text: "内景 · 茶寮 · 夜" },
        { sceneId: "s2", text: "外景 · 长街 · 晨" },
        { sceneId: "s3", text: "内景 · 茶馆 · 夜" },
      ],
      filmPreset,
    );
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0]).toMatchObject({
      sceneId: "s3",
      location: "茶馆",
      matchedLocation: "茶寮",
      lineIndex: 2,
      reason: "edit-distance-1",
      similarToSceneIds: ["s1"],
    });
    expect(result.locationBySceneId).toEqual({ s1: "茶寮", s2: "长街", s3: "茶馆" });
  });

  it("完全同名地点标记为 exact 并保留所有相似场景 ID", () => {
    const result = findDuplicateLocations(
      [
        { sceneId: "s1", text: "内景 · 茶馆 · 夜" },
        { sceneId: "s2", text: "外景 · 茶馆 · 晨" },
      ],
      filmPreset,
    );
    expect(result.notices).toHaveLength(1);
    expect(result.notices[0].reason).toBe("exact");
    expect(result.notices[0].lineIndex).toBe(1);
    expect(result.notices[0].similarToSceneIds).toEqual(["s1"]);
  });

  it("无关地点不误报", () => {
    const result = findDuplicateLocations(
      [
        { sceneId: "s1", text: "内景 · 茶馆 · 夜" },
        { sceneId: "s2", text: "外景 · 长街 · 雨" },
        { sceneId: "s3", text: "内景 · 沈砚书房 · 晨" },
      ],
      filmPreset,
    );
    expect(result.notices).toEqual([]);
  });

  it("按预设区分中文场景路径与镜号格式的地点来源", () => {
    const filmResult = findDuplicateLocations(
      [
        { sceneId: "s1", text: "第一卷/第三章·夜雨/茶馆.md" },
        { sceneId: "s2", text: "第一卷/第四章/茶寮.md" },
      ],
      filmPreset,
    );
    expect(filmResult.notices).toHaveLength(1);
    expect(filmResult.notices[0].location).toBe("茶寮");

    const storyboardResult = findDuplicateLocations(
      [
        { sceneId: "s1", text: "镜号 1 茶馆" },
        { sceneId: "s2", text: "镜号 2 茶寮" },
      ],
      storyboardPreset,
    );
    expect(storyboardResult.notices).toHaveLength(1);
    expect(storyboardResult.notices[0].reason).toBe("edit-distance-1");
  });

  it("编号重排后提醒仍指向正确行位置", () => {
    const lines = ["内景 · 茶馆 · 夜", "动作行", "内景 · 茶寮 · 晨"];
    const report = numberScreenplayScenes(lines, filmPreset);
    const notices = findDuplicateLocationsInNumberedScenes(report.numberedScenes, filmPreset);
    expect(notices).toHaveLength(1);
    expect(notices[0].sceneId).toBe(report.numberedScenes[1].sceneId);
    expect(notices[0].lineIndex).toBe(2);
  });
});
