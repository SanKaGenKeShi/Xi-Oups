import { describe, expect, it } from "vitest";
import { FreeNotesSchema } from "./character-card";
import {
  FreeNotesMoodBoardSchema,
  MoodBoardColorSchema,
  MoodBoardImageReferenceSchema,
  normalizeFreeNotesMoodBoard,
} from "./free-notes";

describe("F2.9 情绪板配色与参考图校验", () => {
  it("宽松 FreeNotesSchema 接受任意字符串，情绪板 schema 拒绝非法颜色与图片路径", () => {
    const loose = FreeNotesSchema.parse({
      referenceImages: ["javascript:alert(1)"],
      colorPalette: ["red; background:url(x)"],
    });
    expect(loose.referenceImages).toHaveLength(1);

    expect(
      MoodBoardImageReferenceSchema.safeParse("javascript:alert(1)").success,
    ).toBe(false);
    expect(MoodBoardColorSchema.safeParse("red; background:url(x)").success).toBe(false);
    expect(FreeNotesMoodBoardSchema.safeParse(loose).success).toBe(false);
  });

  it("归一化参考图、配色与氛围词的空白、大小写与重复项", () => {
    const normalized = normalizeFreeNotesMoodBoard({
      text: "  冷色调  ",
      referenceImages: [
        "  assets/shen-yan.png  ",
        "assets/shen-yan.png",
        "https://example.com/mood.jpg",
      ],
      colorPalette: [" #2c3e50 ", "#2C3E50", "#abc"],
      moodWords: [" 克制 ", "克制", "旧纸"],
    });
    expect(normalized.text).toBe("冷色调");
    expect(normalized.referenceImages).toEqual([
      "assets/shen-yan.png",
      "https://example.com/mood.jpg",
    ]);
    expect(normalized.colorPalette).toEqual(["#2C3E50", "#ABC"]);
    expect(normalized.moodWords).toEqual(["克制", "旧纸"]);
  });

  it("接受中文项目内相对路径与 #RRGGBBAA 配色，拒绝含脚本或越界路径的图片引用", () => {
    const valid = normalizeFreeNotesMoodBoard({
      referenceImages: ["设定/人物/沈砚.png", "./mood/夜雨.webp"],
      colorPalette: ["#2c3e50cc"],
    });
    expect(valid.referenceImages).toEqual(["设定/人物/沈砚.png", "./mood/夜雨.webp"]);
    expect(valid.colorPalette).toEqual(["#2C3E50CC"]);

    expect(() =>
      normalizeFreeNotesMoodBoard({ referenceImages: ["../../etc/passwd"] }),
    ).toThrow();
    expect(() =>
      normalizeFreeNotesMoodBoard({ colorPalette: ["#12345"] }),
    ).toThrow();
  });
});
