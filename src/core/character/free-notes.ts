import { z } from "zod";
import { FreeNotesSchema } from "./character-card";

export const MoodBoardImageReferenceSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) =>
      /^https?:\/\/\S+$/i.test(value) ||
      /^(?:\.{0,2}\/)?[\w\u4e00-\u9fff-]+(?:\/[\w\u4e00-\u9fff.-]+)*$/.test(value),
    { message: "参考图需为 http(s) 链接或项目内相对路径" },
  );
export type MoodBoardImageReference = z.infer<typeof MoodBoardImageReferenceSchema>;

export const MoodBoardColorSchema = z
  .string()
  .trim()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, {
    message: "配色需为 #RGB、#RRGGBB 或 #RRGGBBAA",
  });
export type MoodBoardColor = z.infer<typeof MoodBoardColorSchema>;

export const FreeNotesMoodBoardSchema = FreeNotesSchema.extend({
  referenceImages: z.array(MoodBoardImageReferenceSchema).prefault([]),
  colorPalette: z.array(MoodBoardColorSchema).prefault([]),
});
export type FreeNotesMoodBoard = z.infer<typeof FreeNotesMoodBoardSchema>;

/**
 * 自由笔记来自卡片 JSON 与用户手工输入，先做宽松文字校验再按配色/图片规则归一化，
 * 空白与重复项在写入前收敛，非法值在边界直接拒绝而不是静默丢弃。
 */
export function normalizeFreeNotesMoodBoard(notes: unknown): FreeNotesMoodBoard {
  const base = FreeNotesSchema.parse(notes);
  return FreeNotesMoodBoardSchema.parse({
    ...base,
    text: base.text.trim(),
    referenceImages: [...new Set(base.referenceImages.map((value) => value.trim()))],
    colorPalette: [
      ...new Set(
        base.colorPalette.map((value) => {
          const normalizedColor = value.trim();
          return normalizedColor.startsWith("#")
            ? `#${normalizedColor.slice(1).toUpperCase()}`
            : normalizedColor;
        }),
      ),
    ],
    moodWords: [...new Set(base.moodWords.map((value) => value.trim()))],
  });
}
