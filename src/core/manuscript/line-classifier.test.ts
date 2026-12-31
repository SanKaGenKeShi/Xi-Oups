import { describe, expect, it } from "vitest";
import { assertValidFormatPreset, type FormatPreset } from "./format-preset";
import { classifyScreenplayLine, classifyScreenplayLines } from "./line-classifier";

const filmPreset = assertValidFormatPreset(
  await import("../../../presets/formats/film-screenplay.json"),
) as FormatPreset;
const stagePreset = assertValidFormatPreset(
  await import("../../../presets/formats/stage-play.json"),
) as FormatPreset;
const storyboardPreset = assertValidFormatPreset(
  await import("../../../presets/formats/storyboard.json"),
) as FormatPreset;

describe("中文场景标题与角色名分类", () => {
  it("影视预设识别带前缀与中文路径提示的中文场景标题", () => {
    expect(
      classifyScreenplayLine("内景 · 沈砚书房 · 夜", "action", filmPreset, {
        previousLineBlank: true,
        followingLines: ["桌上摆着一只茶杯。"],
      }),
    ).toBe("sceneHeading");

    expect(
      classifyScreenplayLine(
        "第一卷/第三章·夜雨.md",
        "action",
        filmPreset,
        {
          previousLineBlank: true,
          followingLines: ["雨敲在窗上。"],
          scenePathHint: "第一卷/第三章·夜雨.md",
        },
      ),
    ).toBe("sceneHeading");
  });

  it("中文 2 字角色名「沈砚」与「林清」不依赖全大写判定", () => {
    const lines = [
      "内景 · 旧茶馆 · 夜",
      "",
      "沈砚推门进来。",
      "",
      "沈砚",
      "茶放这边。",
      "",
      "林清",
      "(轻声)",
      "你终于来了。",
    ];
    const elementIds = classifyScreenplayLines(lines, filmPreset);
    expect(elementIds[0]).toBe("sceneHeading");
    expect(elementIds[2]).toBe("action");
    expect(elementIds[4]).toBe("character");
    expect(elementIds[5]).toBe("dialogue");
    expect(elementIds[7]).toBe("character");
    expect(elementIds[8]).toBe("parenthetical");
    expect(elementIds[9]).toBe("dialogue");
  });

  it("Fountain 角色名必须空行加下文对白，不能只凭正则", () => {
    const isolatedName = classifyScreenplayLine("沈砚", "action", filmPreset, {
      previousLineBlank: true,
      followingLines: [""],
    });
    expect(isolatedName).toBe("action");

    const followedByAction = classifyScreenplayLine("沈砚", "action", filmPreset, {
      previousLineBlank: true,
      followingLines: ["沈砚推门进来。"],
    });
    expect(followedByAction).toBe("action");

    const followedByDialogue = classifyScreenplayLine("沈砚", "action", filmPreset, {
      previousLineBlank: true,
      followingLines: ["茶放这边。"],
    });
    expect(followedByDialogue).toBe("character");

    const noBlankBefore = classifyScreenplayLine("沈砚", "action", filmPreset, {
      previousLineBlank: false,
      followingLines: ["茶放这边。"],
    });
    expect(noBlankBefore).toBe("action");
  });

  it("舞台剧预设识别「第二幕」中文场次标题与中文角色台词", () => {
    const lines = [
      "第二幕 雨夜",
      "[灯光渐暗]",
      "",
      "林清",
      "这出戏该收场了。",
    ];
    const elementIds = classifyScreenplayLines(lines, stagePreset);
    expect(elementIds[0]).toBe("sceneHeading");
    expect(elementIds[1]).toBe("stageDirection");
    expect(elementIds[3]).toBe("character");
    expect(elementIds[4]).toBe("dialogue");
  });

  it("分镜表预设识别中文镜号、景别与画面描述", () => {
    const lines = [
      "场次 3 茶馆",
      "镜号 01",
      "特写 · 茶杯上的水汽",
      "画面：沈砚的手停在半空。",
      "台词：等一下。",
      "音效：雨声渐急",
      "时长：3.5 秒",
    ];
    const elementIds = classifyScreenplayLines(lines, storyboardPreset);
    expect(elementIds).toEqual([
      "sceneHeading",
      "shotNumber",
      "shotSize",
      "visualDescription",
      "dialogue",
      "sound",
      "duration",
    ]);
  });
});

describe("UTF-8 中文路径与特殊字符不影响判定", () => {
  it("含中文目录、项目名称、emoji 与生僻字的路径提示不破坏角色与场景分类", () => {
    const chinesePath = "第一卷/第三章·夜雨/沈砚与𠮷茶杯 🎬.md";
    const lines = [
      "第一卷/第三章·夜雨/沈砚与𠮷茶杯 🎬.md",
      "",
      "沈砚放下茶杯。",
      "",
      "沈砚",
      "这茶是𠮷字窑烧的。",
      "",
      "林清",
      "我尝尝。",
    ];
    const elementIds = classifyScreenplayLines(lines, filmPreset, chinesePath);
    expect(elementIds[0]).toBe("sceneHeading");
    expect(elementIds[2]).toBe("action");
    expect(elementIds[4]).toBe("character");
    expect(elementIds[5]).toBe("dialogue");
    expect(elementIds[7]).toBe("character");
    expect(elementIds[8]).toBe("dialogue");
    expect(new TextEncoder().encode(chinesePath).length).toBeGreaterThan(chinesePath.length);
  });
});
