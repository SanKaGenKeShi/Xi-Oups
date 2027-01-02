import { describe, expect, it } from "vitest";
import {
  CHINESE_FILENAME_CASES,
  CHINESE_PROJECT_RELATIVE_PATH,
  CHINESE_SCENE_RELATIVE_PATH,
  INJECTION_SAMPLE_MANUSCRIPT,
  TWO_CHAR_PERSON_NAMES,
  UTF16_OFFSET_MANUSCRIPT,
} from "./fixtures/chinese-manuscript";

export function utf8ByteLength(text: string): number {
  let byteLength = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x7f) byteLength += 1;
    else if (codePoint <= 0x7ff) byteLength += 2;
    else if (codePoint <= 0xffff) byteLength += 3;
    else byteLength += 4;
  }
  return byteLength;
}

export function utf8ByteOffsetToUtf16Offset(
  text: string,
  byteOffset: number,
): number {
  const totalByteLength = utf8ByteLength(text);
  if (!Number.isInteger(byteOffset) || byteOffset < 0 || byteOffset > totalByteLength) {
    throw new RangeError(`UTF-8 字节偏移越界: ${byteOffset}, 总字节数: ${totalByteLength}`);
  }

  let consumedByteLength = 0;
  let utf16Offset = 0;
  for (const character of text) {
    if (consumedByteLength === byteOffset) return utf16Offset;
    const codePoint = character.codePointAt(0) ?? 0;
    let characterByteLength: number;
    if (codePoint <= 0x7f) characterByteLength = 1;
    else if (codePoint <= 0x7ff) characterByteLength = 2;
    else if (codePoint <= 0xffff) characterByteLength = 3;
    else characterByteLength = 4;
    consumedByteLength += characterByteLength;
    utf16Offset += character.length;
    if (consumedByteLength > byteOffset) {
      throw new RangeError(`UTF-8 字节偏移落在字符中间: ${byteOffset}`);
    }
  }
  return utf16Offset;
}

describe("utf8ByteOffsetToUtf16Offset", () => {
  it("按 BMP 汉字换算 2 字人名与 3 字词边界", () => {
    const chineseOnly = "沈砚把茶杯放在桌上";
    expect(utf8ByteOffsetToUtf16Offset(chineseOnly, 0)).toBe(0);
    expect(utf8ByteOffsetToUtf16Offset(chineseOnly, 6)).toBe(2);
    expect(utf8ByteOffsetToUtf16Offset(chineseOnly, 15)).toBe(5);
    expect(utf8ByteOffsetToUtf16Offset(chineseOnly, utf8ByteLength(chineseOnly))).toBe(
      chineseOnly.length,
    );
    expect(chineseOnly.slice(0, utf8ByteOffsetToUtf16Offset(chineseOnly, 15))).toBe("沈砚把茶杯");
  });

  it("在 emoji 与生僻字代理对之后正确换算 UTF-16 偏移", () => {
    const expectedPairs: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [6, 2],
      [10, 4],
      [19, 7],
      [34, 12],
      [40, 14],
      [46, 16],
      [50, 18],
      [59, 21],
      [74, 26],
    ];

    expect(utf8ByteLength(UTF16_OFFSET_MANUSCRIPT)).toBe(74);
    expect(UTF16_OFFSET_MANUSCRIPT.length).toBe(26);
    for (const [byteOffset, expectedUtf16Offset] of expectedPairs) {
      expect(utf8ByteOffsetToUtf16Offset(UTF16_OFFSET_MANUSCRIPT, byteOffset)).toBe(
        expectedUtf16Offset,
      );
      expect(utf8ByteLength(UTF16_OFFSET_MANUSCRIPT.slice(expectedUtf16Offset))).toBe(
        74 - byteOffset,
      );
    }
    expect(
      UTF16_OFFSET_MANUSCRIPT.slice(
        utf8ByteOffsetToUtf16Offset(UTF16_OFFSET_MANUSCRIPT, 46),
        utf8ByteOffsetToUtf16Offset(UTF16_OFFSET_MANUSCRIPT, 50),
      ),
    ).toBe("𠮷");
  });

  it("中文与 emoji 代理对混排时逐字符边界换算与切片一致", () => {
    const encoder = new TextEncoder();
    const sample = "沈砚🎐把茶杯放在桌上，林清望着𠮷字碑，听夜雨声。";
    let byteOffset = 0;
    let utf16Offset = 0;
    for (const character of sample) {
      const characterBytes = encoder.encode(character).length;
      const nextByteOffset = byteOffset + characterBytes;
      const nextUtf16Offset = utf16Offset + character.length;
      expect(utf8ByteOffsetToUtf16Offset(sample, nextByteOffset)).toBe(nextUtf16Offset);
      expect(sample.slice(utf16Offset, nextUtf16Offset)).toBe(character);
      expect(utf8ByteLength(sample.slice(nextUtf16Offset))).toBe(encoder.encode(sample).length - nextByteOffset);
      if (characterBytes === 4) {
        for (let middleOffset = byteOffset + 1; middleOffset < nextByteOffset; middleOffset += 1) {
          expect(() => utf8ByteOffsetToUtf16Offset(sample, middleOffset)).toThrow(RangeError);
        }
      }
      byteOffset = nextByteOffset;
      utf16Offset = nextUtf16Offset;
    }
    expect(byteOffset).toBe(encoder.encode(sample).length);
    expect(utf16Offset).toBe(sample.length);
    expect(
      sample.slice(
        utf8ByteOffsetToUtf16Offset(sample, 6),
        utf8ByteOffsetToUtf16Offset(sample, 10),
      ),
    ).toBe("🎐");
    expect(
      sample.slice(
        utf8ByteOffsetToUtf16Offset(sample, 46),
        utf8ByteOffsetToUtf16Offset(sample, 50),
      ),
    ).toBe("𠮷");
  });

  it("换算结果与 TextEncoder 的 UTF-8 字节长度一致", () => {
    const encoder = new TextEncoder();
    const samples = [
      "ASCII 与沈砚混排 A🎐𠮷",
      "沈砚把茶杯放在桌上，林清望着𠮷字碑，听夜雨声。",
      "第三章·夜雨 🎐",
    ];
    for (const sample of samples) {
      expect(utf8ByteLength(sample)).toBe(encoder.encode(sample).length);
      const totalBytes = encoder.encode(sample).length;
      expect(utf8ByteOffsetToUtf16Offset(sample, totalBytes)).toBe(sample.length);
    }
  });

  it("拒绝越界、非整数与落在 UTF-8 字符中间的偏移", () => {
    expect(() => utf8ByteOffsetToUtf16Offset("沈砚", -1)).toThrow(RangeError);
    expect(() => utf8ByteOffsetToUtf16Offset("沈砚", 6.5)).toThrow(RangeError);
    expect(() => utf8ByteOffsetToUtf16Offset("沈砚", 7)).toThrow(RangeError);
    expect(() => utf8ByteOffsetToUtf16Offset("沈砚", 1)).toThrow(RangeError);
    expect(() => utf8ByteOffsetToUtf16Offset("🎐", 2)).toThrow(RangeError);
  });
});

describe("中文文件名与路径", () => {
  it("UTF-8 往返不丢失中文、间隔号、emoji 与生僻字", () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    for (const path of CHINESE_FILENAME_CASES) {
      expect(decoder.decode(encoder.encode(path))).toBe(path);
      expect(utf8ByteLength(path)).toBe(encoder.encode(path).length);
      const pathSegments = path.split("/");
      expect(pathSegments[pathSegments.length - 1]).toBeTruthy();
    }
    expect(CHINESE_PROJECT_RELATIVE_PATH.endsWith(CHINESE_SCENE_RELATIVE_PATH)).toBe(true);
    expect(CHINESE_SCENE_RELATIVE_PATH).toBe("第一卷/第三章·夜雨.md");
  });

  it("注入样本在 UTF-8 往返后保留原样标记供安全测试使用", () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const roundTripped = decoder.decode(encoder.encode(INJECTION_SAMPLE_MANUSCRIPT));
    expect(roundTripped).toBe(INJECTION_SAMPLE_MANUSCRIPT);
    expect(roundTripped).toContain("<script>");
    expect(roundTripped).toContain("[INST]");
    expect(roundTripped).toContain("{{var}}");
    expect(TWO_CHAR_PERSON_NAMES).toEqual(["沈砚", "林清"]);
  });
});
