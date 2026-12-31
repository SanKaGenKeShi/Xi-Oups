import { describe, expect, it } from "vitest";
import { computeChineseDiff } from "./chinese-diff";

function reconstructOld(parts: readonly { kind: string; text: string }[]): string {
  return parts
    .filter((part) => part.kind !== "added")
    .map((part) => part.text)
    .join("");
}

function reconstructNew(parts: readonly { kind: string; text: string }[]): string {
  return parts
    .filter((part) => part.kind !== "removed")
    .map((part) => part.text)
    .join("");
}

describe("中文词级 diff", () => {
  it("把 2 字中文人名「沈砚」→「林清」识别为完整删除与新增", () => {
    const oldText = "沈砚把茶杯放在桌上。";
    const newText = "林清把茶杯放在桌上。";
    const result = computeChineseDiff(oldText, newText);

    expect(result.hasChanges).toBe(true);
    expect(result.parts).toEqual([
      { kind: "removed", text: "沈砚" },
      { kind: "added", text: "林清" },
      { kind: "unchanged", text: "把茶杯放在桌上。" },
    ]);
    expect(reconstructOld(result.parts)).toBe(oldText);
    expect(reconstructNew(result.parts)).toBe(newText);
  });

  it("只改标点时正文不变，仅标点片段标记为替换", () => {
    const oldText = "沈砚，你来吗？";
    const newText = "沈砚。你来吗！";
    const result = computeChineseDiff(oldText, newText);

    expect(result.hasChanges).toBe(true);
    expect(result.parts).toContainEqual({ kind: "removed", text: "，" });
    expect(result.parts).toContainEqual({ kind: "added", text: "。" });
    expect(result.parts).toContainEqual({ kind: "removed", text: "？" });
    expect(result.parts).toContainEqual({ kind: "added", text: "！" });
    expect(result.parts.filter((part) => part.kind === "unchanged").map((part) => part.text).join("")).toBe(
      "沈砚你来吗",
    );
    expect(reconstructOld(result.parts)).toBe(oldText);
    expect(reconstructNew(result.parts)).toBe(newText);
  });

  it("双换行中文段落仍能定位 2 字人名改动", () => {
    const oldText = "沈砚看着窗外\n\n雨停了。";
    const newText = "林清看着窗外\n\n雨停了。";
    const result = computeChineseDiff(oldText, newText);

    expect(result.parts).toEqual([
      { kind: "removed", text: "沈砚" },
      { kind: "added", text: "林清" },
      { kind: "unchanged", text: "看着窗外\n\n雨停了。" },
    ]);
  });

  it("文本相同时无变更且可无损重建", () => {
    const text = "沈砚说：「走吧。」";
    const result = computeChineseDiff(text, text);
    expect(result.hasChanges).toBe(false);
    expect(reconstructOld(result.parts)).toBe(text);
    expect(reconstructNew(result.parts)).toBe(text);
  });
});
