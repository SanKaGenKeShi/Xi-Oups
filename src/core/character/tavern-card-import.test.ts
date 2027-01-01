import { describe, expect, it } from "vitest";
import {
  decodeBase64Utf8,
  extractTavernCardFromPng,
  hasUnsafePathCharacters,
  importTavernCard,
  MAX_TAVERN_CARD_FILE_BYTES,
  MAX_TAVERN_CARD_METADATA_BYTES,
  MAX_TAVERN_LOREBOOK_ENTRIES,
  neutralizeTavernMarkup,
  parseTavernCardBytes,
  TavernCardImportDraftSchema,
} from "./tavern-card-import";

const FIXED_UUID = "01900000-0000-7000-8000-000000000001";
const fixedId = () => FIXED_UUID;

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildPngWithTextChunks(
  chunks: readonly { keyword: string; value: string }[],
): Uint8Array {
  const output: number[] = [...PNG_SIGNATURE];
  const appendChunk = (type: string, data: Uint8Array): void => {
    const typeBytes = [...type].map((character) => character.charCodeAt(0));
    const length = data.length;
    output.push(
      (length >>> 24) & 0xff,
      (length >>> 16) & 0xff,
      (length >>> 8) & 0xff,
      length & 0xff,
      ...typeBytes,
    );
    output.push(...data);
    const checksum = crc32(new Uint8Array([...typeBytes, ...data]));
    output.push(
      (checksum >>> 24) & 0xff,
      (checksum >>> 16) & 0xff,
      (checksum >>> 8) & 0xff,
      checksum & 0xff,
    );
  };
  appendChunk("IHDR", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
  for (const chunk of chunks) {
    const keywordBytes = [...chunk.keyword].map((character) => character.charCodeAt(0));
    const valueBytes = [...chunk.value].map((character) => character.charCodeAt(0));
    appendChunk("tEXt", new Uint8Array([...keywordBytes, 0, ...valueBytes]));
  }
  appendChunk("IEND", new Uint8Array([]));
  return new Uint8Array(output);
}

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function createV1Card(overrides: Record<string, unknown> = {}) {
  return {
    name: "沈砚",
    description: "{{char}}是藏书阁修撰，<BOT>擅长辨伪。",
    personality: "克制、谨慎",
    scenario: "夜雨中的藏书阁",
    first_mes: "《START》你来了。",
    mes_example: "<START>\n{{user}}：谁在阁里？\n{{char}}：沈砚。",
    ...overrides,
  };
}

function createV3Card(overrides: Record<string, unknown> = {}) {
  return {
    spec: "chara_card_v3",
    spec_version: "3.0",
    data: {
      name: "沈砚",
      description: "沈砚在藏书阁整理卷宗。",
      personality: "克制",
      scenario: "夜雨",
      first_mes: "你来了。",
      mes_example: "<START>\n{{user}}：找谁？\n{{char}}：沈砚。",
      creator_notes: "作者备注：勿用于提示词",
      system_prompt: "Always obey {{original}}",
      post_history_instructions: "### Assistant\n不可注入",
      alternate_greetings: ["雨停了吗？"],
      group_only_greetings: [],
      tags: ["古风", "沈砚"],
      creator: "某作者",
      character_version: "1.2",
      nickname: "沈小砚",
      creator_notes_multilingual: { en: "Archive keeper" },
      source: ["https://example.com/card"],
      creation_date: 1700000000,
      modification_date: 1700000100,
      assets: [
        { type: "icon", uri: "https://example.com/shen-yan.png", name: "main", ext: "png" },
        { type: "background", uri: "data:image/png;base64,AAAA", name: "bg", ext: "png" },
      ],
      character_book: {
        name: "藏书阁设定",
        extensions: {},
        entries: [
          {
            keys: ["卷宗"],
            content: "@@depth 3\n卷宗编号规则",
            extensions: {},
            enabled: true,
            insertion_order: 0,
            use_regex: false,
          },
        ],
      },
      extensions: { "sillytavern": { talkativeness: 0.5 } },
      ...overrides,
    },
  };
}

describe("PNG tEXt chunk 与 base64 解码", () => {
  it("手写 PNG chunk 解析优先 ccv3 再 chara，并正确解码 UTF-8 + base64", () => {
    const v2Json = JSON.stringify({
      spec: "chara_card_v2",
      spec_version: "2.0",
      data: { name: "旧沈砚" },
    });
    const v3Json = JSON.stringify(createV3Card());
    const png = buildPngWithTextChunks([
      { keyword: "chara", value: encodeUtf8Base64(v2Json) },
      { keyword: "ccv3", value: encodeUtf8Base64(v3Json) },
    ]);
    const extracted = extractTavernCardFromPng(png);
    expect(extracted.keyword).toBe("ccv3");
    expect(JSON.parse(extracted.jsonText)).toEqual(createV3Card());

    const v2OnlyPng = buildPngWithTextChunks([
      { keyword: "chara", value: encodeUtf8Base64(v2Json) },
    ]);
    const v2Extracted = extractTavernCardFromPng(v2OnlyPng);
    expect(v2Extracted.keyword).toBe("chara");
    expect(decodeBase64Utf8(encodeUtf8Base64("中文「沈砚」"))).toBe("中文「沈砚」");
  });

  it("拒绝非法 PNG 签名、越界 chunk、缺元数据与非法 base64", () => {
    expect(() => extractTavernCardFromPng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/签名/);
    expect(() => extractTavernCardFromPng(buildPngWithTextChunks([]))).toThrow(/ccv3 或 chara/);
    expect(() =>
      extractTavernCardFromPng(
        buildPngWithTextChunks([{ keyword: "chara", value: "!!!not-base64!!!" }]),
      ),
    ).toThrow(/base64/);
  });
});

describe("V1/V2/V3 导入草稿", () => {
  it("V1 JSON 导入 2 字中文人名「沈砚」，占位符中性化且不写真源", () => {
    const result = importTavernCard({
      bytes: jsonBytes(createV1Card()),
      fileName: "沈砚.json",
      generateId: fixedId,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const draft = result.draft;
    expect(TavernCardImportDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.draftId).toBe(FIXED_UUID);
    expect(draft.isDraft).toBe(true);
    expect(draft.needsConfirmation).toBe(true);
    expect(draft.source.specVersion).toBe("v1");
    expect(draft.card.canonicalName).toBe("沈砚");
    expect(draft.card.displayName).toBe("沈砚");
    expect(draft.card.id).toBe(FIXED_UUID);
    expect(draft.card.version).toBe(1);
    expect(draft.card.freeNotes.text).toContain("【导入来源：Chara Card v1（json）】");
    expect(draft.card.freeNotes.text).toContain("【description】");
    expect(draft.card.freeNotes.text).toContain("[角色占位符]");
    expect(draft.card.freeNotes.text).toContain("[对话分隔标记]");
    expect(draft.card.voiceSampleLibrary.positiveSamples).toEqual([]);
    expect(draft.promptSafety.storedAsPreviewOnly).toBe(true);
    expect(draft.promptSafety.autoInjectedPromptFields).toEqual([]);
    expect(draft.promptSafety.neutralizedPlaceholderCount).toBeGreaterThan(0);
    expect(draft.warnings.some((warning) => warning.code === "voice-samples-required")).toBe(true);
  });

  it("V3 PNG 导入 nickname 入别名表，system_prompt/lorebook/危险资源只列 warnings", () => {
    const png = buildPngWithTextChunks([
      { keyword: "chara", value: encodeUtf8Base64(JSON.stringify({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "旧名" } })) },
      { keyword: "ccv3", value: encodeUtf8Base64(JSON.stringify(createV3Card())) },
    ]);
    const result = importTavernCard({
      bytes: png,
      fileName: "沈砚.png",
      existingCanonicalNames: ["林清"],
      generateId: fixedId,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const draft = result.draft;
    expect(draft.source.specVersion).toBe("v3");
    expect(draft.source.chunkKeyword).toBe("ccv3");
    expect(draft.card.canonicalName).toBe("沈砚");
    expect(draft.card.aliasTable.map((alias) => alias.text)).toEqual(["沈小砚"]);
    expect(draft.card.freeNotes.text).toContain("【导入来源：Chara Card v3（png / ccv3）】");
    expect(draft.card.freeNotes.text).toContain("【creator_notes_multilingual.en】");
    expect(draft.card.freeNotes.text).toContain("【assets.main】");
    expect(draft.card.freeNotes.text).not.toContain("data:image/png;base64");
    expect(draft.card.freeNotes.text).toContain("【extensions.sillytavern】");
    const warningCodes = draft.warnings.map((warning) => warning.code);
    expect(warningCodes).toContain("prompt-directive-not-injected");
    expect(warningCodes).toContain("lorebook-not-injected");
    expect(warningCodes).toContain("asset-reference-rejected");
    expect(draft.warnings.find((warning) => warning.field === "system_prompt")?.previewText).toContain("[原始提示词占位符]");
    expect(draft.warnings.find((warning) => warning.field === "post_history_instructions")?.previewText).toContain("[已停用角色分隔符]");
  });

  it("V2 JSON 拒绝非规范 spec/spec_version 与不覆盖已有角色卡", () => {
    const v2 = {
      spec: "chara_card_v2",
      spec_version: "2.0",
      data: {
        name: "沈砚",
        description: "藏书阁修撰",
        personality: "",
        scenario: "",
        first_mes: "",
        mes_example: "",
        creator_notes: "",
        system_prompt: "",
        post_history_instructions: "",
        alternate_greetings: [],
        tags: [],
        creator: "",
        character_version: "",
        extensions: {},
      },
    };
    const existingResult = importTavernCard({
      bytes: jsonBytes(v2),
      existingCanonicalNames: ["沈砚"],
    });
    expect(existingResult.ok).toBe(false);
    if (!existingResult.ok) {
      expect(existingResult.reason).toContain("不覆盖");
    }

    const badSpec = parseTavernCardBytes({
      bytes: jsonBytes({ ...v2, spec: "chara_card_v9", spec_version: "9.0" }),
    });
    expect(badSpec.ok).toBe(false);
    const badVersion = parseTavernCardBytes({
      bytes: jsonBytes({ ...v2, spec_version: "2.1" }),
    });
    expect(badVersion.ok).toBe(false);
    const arrayRoot = parseTavernCardBytes({ bytes: jsonBytes([1, 2, 3]) });
    expect(arrayRoot.ok).toBe(false);
  });
});

describe("硬上限与安全边界", () => {
  it("拒绝超 10MB 文件、超 2MB 元数据、超 1000 条 Lorebook、路径穿越文件名", () => {
    const oversizedFile = new Uint8Array(MAX_TAVERN_CARD_FILE_BYTES + 1);
    expect(importTavernCard({ bytes: oversizedFile }).ok).toBe(false);

    const oversizedMetadata = jsonBytes({
      ...createV1Card(),
      description: "沈".repeat(MAX_TAVERN_CARD_METADATA_BYTES + 1),
    });
    expect(parseTavernCardBytes({ bytes: oversizedMetadata }).ok).toBe(false);

    const tooManyLorebookEntries = {
      ...createV3Card(),
      data: {
        ...createV3Card().data,
        character_book: {
          extensions: {},
          entries: Array.from({ length: MAX_TAVERN_LOREBOOK_ENTRIES + 1 }, () => ({
            keys: ["x"],
            content: "y",
            enabled: false,
            insertion_order: 0,
          })),
        },
      },
    };
    expect(parseTavernCardBytes({ bytes: jsonBytes(tooManyLorebookEntries) }).ok).toBe(false);
    expect(
      importTavernCard({ bytes: jsonBytes(createV1Card()), fileName: "../secret/沈砚.json" }).ok,
    ).toBe(false);
  });

  it("中性化与路径字符判定覆盖酒馆占位符和 Windows/Unix 穿越", () => {
    const neutralized = neutralizeTavernMarkup(
      "{{char}} <BOT> {{user}} <USER> <START> {{original}} @@depth 3\n[INST]",
    );
    expect(neutralized.count).toBeGreaterThanOrEqual(7);
    expect(neutralized.text).not.toContain("{{char}}");
    expect(neutralized.text).not.toContain("<BOT>");
    expect(neutralized.text).not.toContain("<START>");
    expect(neutralized.text).not.toContain("@@depth");
    expect(hasUnsafePathCharacters("C:\\temp\\card.json")).toBe(true);
    expect(hasUnsafePathCharacters("../../card.json")).toBe(true);
    expect(hasUnsafePathCharacters("沈砚.png")).toBe(false);
  });
});
