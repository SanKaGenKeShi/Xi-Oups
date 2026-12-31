import { describe, expect, it } from "vitest";
import { assertValidFormatPreset } from "./format-preset";
import {
  numberScreenplayScenes,
  renumberScreenplayScenes,
  validateSceneHeadings,
} from "./screenplay-numbering";

const filmPreset = assertValidFormatPreset(
  await import("../../../presets/formats/film-screenplay.json"),
);
const stagePreset = assertValidFormatPreset(
  await import("../../../presets/formats/stage-play.json"),
);
const storyboardPreset = assertValidFormatPreset(
  await import("../../../presets/formats/storyboard.json"),
);

describe("F6.3 场次自动编号与重排", () => {
  it("按影视预设模板重排场景标题并保留正文行", () => {
    const lines = [
      "内景 · 旧茶馆 · 夜",
      "沈砚放下茶杯。",
      "外景 · 长街 · 雨夜",
      "林清撑伞而来。",
    ];
    const report = numberScreenplayScenes(lines, filmPreset, ["s1", "", "s2", ""]);
    expect(report.numberedScenes.map((item) => item.label)).toEqual(["1.1", "1.2"]);
    expect(report.renumberedLines[0]).toBe("1.1 内景 · 旧茶馆 · 夜");
    expect(report.renumberedLines[2]).toBe("1.2 外景 · 长街 · 雨夜");
    expect(report.renumberedLines[1]).toBe(lines[1]);
    expect(report.numberedScenes[0].sceneId).toBe("s1");
    expect(report.numberedScenes[1].sceneId).toBe("s2");
  });

  it("重排时剥离旧编号，避免出现双层编号", () => {
    const lines = ["1.1 内景 · 旧茶馆 · 夜", "2.3 外景 · 长街 · 夜"];
    expect(renumberScreenplayScenes(lines, filmPreset)).toEqual([
      "1.1 内景 · 旧茶馆 · 夜",
      "1.2 外景 · 长街 · 夜",
    ]);
  });

  it("按舞台剧预设模板以幕次行作为场次边界并重排场次", () => {
    const lines = ["第二幕 夜谈", "外景 · 庭院 · 晨", "外景 · 茶馆 · 晨", "第三幕 破晓", "内景 · 书房 · 夜"];
    expect(renumberScreenplayScenes(lines, stagePreset)).toEqual([
      "第1场 夜谈",
      "外景 · 庭院 · 晨",
      "外景 · 茶馆 · 晨",
      "第1场 破晓",
      "内景 · 书房 · 夜",
    ]);
  });

  it("按分镜表预设对 shotNumber 目标编号", () => {
    const lines = ["场次 1 茶馆", "镜号 1", "画面：沈砚放下茶杯。", "镜号 2"];
    const report = numberScreenplayScenes(lines, storyboardPreset);
    expect(report.numberedScenes).toHaveLength(2);
    expect(report.renumberedLines[1]).toBe("场次 1 / 镜 1");
    expect(report.renumberedLines[3]).toBe("场次 1 / 镜 2");
  });

  it("autoNumber 为 false 时不改写正文行", () => {
    const readonlyPreset = { ...filmPreset, numbering: { ...filmPreset.numbering, autoNumber: false } };
    const lines = ["内景 · 旧茶馆 · 夜"];
    expect(renumberScreenplayScenes(lines, readonlyPreset)).toEqual(lines);
  });
});

describe("F6.3 场景标题三要素与疑似同名地点", () => {
  it("中文场景标题缺少内外景、地点或时间时逐项报告", () => {
    const result = validateSceneHeadings(
      [
        { sceneId: "s1", text: "1.1 内景 · 旧茶馆 · 夜" },
        { sceneId: "s2", text: "1.2 旧茶馆" },
        { sceneId: "s3", text: "1.3 内景 ·  · 夜" },
      ],
      filmPreset,
    );
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0].sceneId).toBe("s2");
    expect(result.issues[0].missingParts).toEqual(["interiorExterior", "time"]);
    expect(result.issues[1].sceneId).toBe("s3");
    expect(result.issues[1].missingParts).toEqual(["location"]);
  });

  it("中文地点同名与高度相似时给出提醒", () => {
    const result = validateSceneHeadings(
      [
        { sceneId: "s1", text: "内景 · 沈砚书房 · 夜" },
        { sceneId: "s2", text: "内景 · 沈砚书房 · 晨" },
        { sceneId: "s3", text: "外景 · 长街 · 雨" },
      ],
      filmPreset,
    );
    expect(result.issues).toEqual([]);
    expect(result.duplicateLocations).toHaveLength(1);
    expect(result.duplicateLocations[0].sceneId).toBe("s2");
    expect(result.duplicateLocations[0].similarToSceneIds).toEqual(["s1"]);
  });

  it("编号报告同时携带标题问题与同名地点提醒", () => {
    const report = numberScreenplayScenes(
      ["内景 · 旧茶馆 · 夜", "内景 · 旧茶馆 · 晨"],
      filmPreset,
      ["s1", "s2"],
    );
    expect(report.headingIssues).toEqual([]);
    expect(report.duplicateLocations[0].sceneId).toBe("s2");
  });

  it("UTF-8 中文路径与含生僻字标题不影响三要素判定", () => {
    const result = validateSceneHeadings(
      [{ sceneId: "s1", text: "内景 · 第一卷/第三章·夜雨/沈砚与𠮷茶杯.md · 深夜" }],
      filmPreset,
    );
    expect(result.issues).toEqual([]);
    expect(result.duplicateLocations).toEqual([]);
  });
});
