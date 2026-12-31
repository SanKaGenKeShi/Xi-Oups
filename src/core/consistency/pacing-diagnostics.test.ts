import { describe, expect, it } from "vitest";
import {
  computeDialogueRatio,
  countDialogueLines,
  countNarrativeWords,
  countSceneChanges,
  diagnosePacing,
  type PacingSceneInput,
} from "./pacing-diagnostics";

function fixtureScenes(): PacingSceneInput[] {
  return [
    {
      sceneId: "scene-01",
      chapterLabel: "第一章·茶馆",
      narrativeOrder: 1,
      text: "沈砚端起茶杯。\n\n林晚推门进来。\n林晚：茶杯是谁的？\n沈砚：是我的。",
      tension: 2,
      viewpointCharacterId: "char-shen-yan",
    },
    {
      sceneId: "scene-02",
      chapterLabel: "第二章·旧宅",
      narrativeOrder: 2,
      text: "沈砚走进旧宅。\n\n林晚跟在身后。\n\n沈砚：别出声。\n林晚：茶杯还在桌上。",
      tension: 5,
      viewpointCharacterId: "char-shen-yan",
    },
    {
      sceneId: "scene-03",
      chapterLabel: "第三章·密库",
      narrativeOrder: 3,
      text: "林晚打开密库，取出茶杯。",
      tension: 5,
      viewpointCharacterId: "char-lin-wan",
    },
  ];
}

describe("F7.4 节奏诊断", () => {
  it("按中文 2 字人名与茶杯正文统计字数、对白行数与场景切换密度", () => {
    expect(countNarrativeWords("沈砚端起茶杯，林晚推门。")).toBe(10);
    expect(countDialogueLines("沈砚：茶杯是我的。\n林晚点头。")).toBe(1);
    expect(computeDialogueRatio("沈砚：茶杯是我的。\n林晚点头。")).toBeCloseTo(0.5);
    expect(countSceneChanges("沈砚端起茶杯。\n\n林晚推门。\n\n茶杯碎了。")).toBe(2);
  });

  it("产出可供 PacingCurveChart 直接消费的 pacingPoints 与诊断结论", () => {
    const report = diagnosePacing(fixtureScenes());
    expect(report.chapterCount).toBe(3);
    expect(report.sceneCount).toBe(3);
    expect(report.pacingPoints.map((point) => point.label)).toEqual([
      "第一章·茶馆",
      "第二章·旧宅",
      "第三章·密库",
    ]);
    for (const point of report.pacingPoints) {
      expect(point.wordCount).toBeGreaterThan(0);
      expect(point.tension).toBeGreaterThanOrEqual(1);
      expect(point.tension).toBeLessThanOrEqual(5);
      expect(point.sceneChanges).toBeGreaterThanOrEqual(0);
      expect(point.dialogueRatio).toBeGreaterThanOrEqual(0);
      expect(point.dialogueRatio).toBeLessThanOrEqual(100);
    }
    expect(report.diagnostics.some((entry) => entry.code === "chapter_too_short")).toBe(true);
    expect(report.diagnostics.some((entry) => entry.code === "dialogue_ratio_low")).toBe(true);
    expect(report.averageWordsPerChapter).toBeGreaterThan(0);
  });

  it("零场景输入返回空曲线与空诊断", () => {
    const report = diagnosePacing([]);
    expect(report.pacingPoints).toEqual([]);
    expect(report.diagnostics).toEqual([]);
    expect(report.averageWordsPerChapter).toBe(0);
    expect(report.climaxIntervals).toEqual([]);
  });

  it("高密度场景切换与长高潮间隔触发对应告警", () => {
    const denseChapterScenes: PacingSceneInput[] = ["茶馆", "旧宅", "密库", "长街", "渡口"].map(
      (location, index) => ({
        sceneId: `dense-${index + 1}`,
        chapterLabel: "高密度章",
        narrativeOrder: index + 1,
        text: `沈砚走进${location}，林晚紧随其后。`,
        tension: 3,
      }),
    );
    const spacedClimaxScenes: PacingSceneInput[] = Array.from({ length: 8 }, (_, index) => ({
      sceneId: `climax-${index + 1}`,
      chapterLabel: `第${index + 1}章`,
      narrativeOrder: 10 + index,
      text: "沈砚端起茶杯，林晚推门进来。",
      tension: index === 0 || index === 7 ? 5 : 2,
    }));
    const report = diagnosePacing([...denseChapterScenes, ...spacedClimaxScenes]);
    expect(report.diagnostics.some((entry) => entry.code === "scene_switch_dense")).toBe(true);
    expect(report.diagnostics.some((entry) => entry.code === "climax_gap_long")).toBe(true);
    expect(report.climaxIntervals).toEqual([7]);
  });
});
