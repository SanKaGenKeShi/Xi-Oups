import { describe, expect, it } from "vitest";
import { assertValidFormatPreset, type FormatPreset } from "./format-preset";
import {
  calculateEpisodeDuration,
  calculateFullScriptDuration,
  calculateSceneDuration,
  calculateScriptDuration,
} from "./screenplay-duration";

const filmPreset = assertValidFormatPreset(
  await import("../../../presets/formats/film-screenplay.json"),
) as FormatPreset;
const stagePreset = assertValidFormatPreset(
  await import("../../../presets/formats/stage-play.json"),
) as FormatPreset;
const storyboardPreset = assertValidFormatPreset(
  await import("../../../presets/formats/storyboard.json"),
) as FormatPreset;

function chineseLineClassifier(line: string): string {
  if (line.startsWith("内景") || line.startsWith("外景")) {
    return "sceneHeading";
  }
  if (line.startsWith("(")) {
    return "parenthetical";
  }
  return "dialogue";
}

describe("F6.4 按格式预设换算时长与页数", () => {
  it("按每行秒数计算中文动作与对白单场时长", () => {
    const result = calculateSceneDuration(
      {
        sceneId: "s1",
        lines: ["内景 · 茶馆 · 夜", "沈砚把茶杯推到桌沿。", "林清站在门边。"],
      },
      filmPreset,
      { classifyLine: chineseLineClassifier },
    );
    expect(result.seconds).toBe(6);
    expect(result.minutes).toBe(0.1);
    expect(result.pages).toBe(0.1);
    expect(result.lineBreakdowns.map((item) => item.elementId)).toEqual([
      "sceneHeading",
      "dialogue",
      "dialogue",
    ]);
  });

  it("按每字秒数计算舞台剧中文台词时长", () => {
    const result = calculateSceneDuration(
      { sceneId: "s1", lines: ["这出戏该收场了。"] },
      stagePreset,
      { classifyLine: () => "dialogue" },
    );
    expect(result.seconds).toBe("这出戏该收场了。".length * 0.25);
    expect(result.pages).toBeCloseTo(result.seconds / 60, 6);
  });

  it("空场景、全空白场景与未配置元素均计 0 秒", () => {
    expect(calculateSceneDuration({ sceneId: "empty", lines: [] }, filmPreset).seconds).toBe(0);
    expect(calculateSceneDuration({ sceneId: "blank", lines: ["", "   "] }, filmPreset).seconds).toBe(0);
    expect(
      calculateSceneDuration(
        { sceneId: "no-rule", lines: ["1.1 内景 · 茶馆 · 夜"] },
        filmPreset,
        { classifyLine: () => "nonexistent" },
      ).seconds,
    ).toBe(0);
  });

  it("支持按分镜表预设与自定义秒/页口径换算", () => {
    const result = calculateSceneDuration(
      {
        sceneId: "shot-1",
        lines: ["画面：沈砚放下茶杯。", "台词：等一下。", "音效：雨声渐急"],
      },
      storyboardPreset,
      {
        secondsPerPage: 30,
        classifyLine: (line) => {
          if (line.startsWith("画面：")) return "visualDescription";
          if (line.startsWith("台词：")) return "dialogue";
          return "sound";
        },
      },
    );
    expect(result.seconds).toBe(2 + "台词：等一下。".length * 0.2 + 1);
    expect(result.pages).toBeCloseTo(result.seconds / 30, 6);
  });

  it("汇总单场、分集与全片时长且保持中文正文边界正确", () => {
    const scenes = [
      { sceneId: "s1", text: "内景 · 茶馆 · 夜\n沈砚放下茶杯。" },
      { sceneId: "s2", text: "" },
    ];
    const script = calculateScriptDuration(scenes, filmPreset, {
      classifyLine: chineseLineClassifier,
    });
    expect(script.sceneResults.map((scene) => scene.seconds)).toEqual([3, 0]);
    expect(script.seconds).toBe(3);

    const episodes = [
      {
        episodeId: "ep1",
        scenes: [{ sceneId: "s1", lines: ["沈砚放下茶杯。", "沈砚抬头。"] }],
      },
      {
        episodeId: "ep2",
        scenes: [{ sceneId: "s2", lines: ["林清推门进来。"] }],
      },
    ];
    const episode = calculateEpisodeDuration(episodes[0], filmPreset, {
      classifyLine: chineseLineClassifier,
    });
    expect(episode.minutes).toBe(0.1);

    const full = calculateFullScriptDuration(episodes, filmPreset, {
      classifyLine: chineseLineClassifier,
    });
    expect(full.seconds).toBe(9);
    expect(full.minutes).toBe(0.15);
    expect(full.sceneResults).toHaveLength(2);
    expect(full.episodeResults).toHaveLength(2);
  });
});
