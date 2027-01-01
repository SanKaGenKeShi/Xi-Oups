import { z } from "zod";
import { v7 } from "uuid";
import {
  AddressDictionarySchema,
  AliasTableSchema,
  CharacterBehaviorLayerSchema,
  CharacterIdentityLayerSchema,
  CharacterPsychologyLayerSchema,
  CharacterRelationLayerSchema,
  FreeNotesSchema,
  VoiceSampleSchema,
} from "./character-card";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const MAX_TAVERN_CARD_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TAVERN_CARD_METADATA_BYTES = 2 * 1024 * 1024;
export const MAX_TAVERN_LOREBOOK_ENTRIES = 1000;

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;
const BASE64_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = new Map<string, number>(
  [...BASE64_CHARACTERS].map((character, index) => [character, index]),
);

export const TavernCardFormatSchema = z.enum(["json", "png"]);
export type TavernCardFormat = z.infer<typeof TavernCardFormatSchema>;

export const TavernCardSpecVersionSchema = z.enum(["v1", "v2", "v3"]);
export type TavernCardSpecVersion = z.infer<typeof TavernCardSpecVersionSchema>;

export const TavernCardChunkKeywordSchema = z.enum(["ccv3", "chara"]);
export type TavernCardChunkKeyword = z.infer<typeof TavernCardChunkKeywordSchema>;

export const TavernCardWarningCodeSchema = z.enum([
  "prompt-directive-not-injected",
  "lorebook-not-injected",
  "asset-reference-rejected",
  "path-traversal-rejected",
  "spec-version-warning",
  "missing-optional-field",
  "voice-samples-required",
]);
export type TavernCardWarningCode = z.infer<typeof TavernCardWarningCodeSchema>;

export const TavernCardImportWarningSchema = z.object({
  code: TavernCardWarningCodeSchema,
  field: NonEmptyTextSchema,
  message: NonEmptyTextSchema,
  previewText: z.string().prefault(""),
});
export type TavernCardImportWarning = z.infer<typeof TavernCardImportWarningSchema>;

export const TavernCardParseSourceSchema = z.object({
  fileName: z.string().max(260).nullable(),
  format: TavernCardFormatSchema,
  specVersion: TavernCardSpecVersionSchema,
  chunkKeyword: TavernCardChunkKeywordSchema.nullable(),
  metadataBytes: z.number().int().nonnegative(),
});
export type TavernCardParseSource = z.infer<typeof TavernCardParseSourceSchema>;

export const TavernCardRawFieldsSchema = z.object({
  name: z.string(),
  description: z.string(),
  personality: z.string(),
  scenario: z.string(),
  firstMes: z.string(),
  mesExample: z.string(),
  creatorNotes: z.string(),
  systemPrompt: z.string(),
  postHistoryInstructions: z.string(),
  alternateGreetings: z.array(z.string()),
  groupOnlyGreetings: z.array(z.string()),
  tags: z.array(z.string()),
  creator: z.string(),
  characterVersion: z.string(),
  nickname: z.string().nullable(),
  creatorNotesMultilingual: z.record(z.string(), z.string()),
  sourceLinks: z.array(z.string()),
  creationDate: z.number().int().nullable(),
  modificationDate: z.number().int().nullable(),
  assets: z.array(z.object({
    type: z.string(),
    uri: z.string(),
    name: z.string(),
    ext: z.string(),
  })),
  lorebookEntries: z.array(z.object({
    keys: z.array(z.string()),
    content: z.string(),
    enabled: z.boolean(),
  })),
  extensions: z.record(z.string(), z.unknown()),
});
export type TavernCardRawFields = z.infer<typeof TavernCardRawFieldsSchema>;

export const TavernCardParseResultSchema = z.object({
  source: TavernCardParseSourceSchema,
  fields: TavernCardRawFieldsSchema,
});
export type TavernCardParseResult = z.infer<typeof TavernCardParseResultSchema>;

export const TavernCardImportDraftSchema = z.object({
  draftId: StableIdSchema,
  isDraft: z.literal(true),
  needsConfirmation: z.literal(true),
  source: TavernCardParseSourceSchema,
  card: z.object({
    id: StableIdSchema,
    version: z.number().int().positive(),
    canonicalName: NonEmptyTextSchema,
    displayName: NonEmptyTextSchema,
    reading: z.string(),
    aliasTable: AliasTableSchema,
    identityLayer: CharacterIdentityLayerSchema,
    psychologyLayer: CharacterPsychologyLayerSchema,
    behaviorLayer: CharacterBehaviorLayerSchema,
    voiceSampleLibrary: z.object({
      positiveSamples: z.array(VoiceSampleSchema),
      negativeSamples: z.array(VoiceSampleSchema),
    }),
    relationLayer: CharacterRelationLayerSchema,
    freeNotes: FreeNotesSchema,
    addressDictionary: AddressDictionarySchema,
  }),
  promptSafety: z.object({
    storedAsPreviewOnly: z.literal(true),
    neutralizedPlaceholderCount: z.number().int().nonnegative(),
    autoInjectedPromptFields: z.array(z.string()),
  }),
  warnings: z.array(TavernCardImportWarningSchema),
});
export type TavernCardImportDraft = z.infer<typeof TavernCardImportDraftSchema>;

export type TavernCardImportResult =
  | { readonly ok: true; readonly draft: TavernCardImportDraft }
  | { readonly ok: false; readonly reason: string };

export interface TavernCardImportInput {
  bytes: Uint8Array;
  fileName?: string;
  existingCanonicalNames?: readonly string[];
  generateId?: () => string;
}

const PLACEHOLDER_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/\{\{char\}\}/gi, "[角色占位符]"],
  [/\{\{user\}\}/gi, "[用户占位符]"],
  [/\{\{original\}\}/gi, "[原始提示词占位符]"],
  [/<BOT>/gi, "[角色占位符]"],
  [/<USER>/gi, "[用户占位符]"],
  [/<START>/gi, "[对话分隔标记]"],
  [/@@[^\r\n]*/g, "[已停用酒馆装饰器]"],
  [/^\s*###\s*(?:Assistant|System|User)\s*:?\s*$/gim, "[已停用角色分隔符]"],
  [/\[INST\]|\[\/INST\]/gi, "[已停用指令标记]"],
];

/**
 * 酒馆占位符与角色分隔符会改变模型上下文语义，导入前一律中性化，
 * 使留存文本只能作审阅预览，不能作为可执行提示词进入装配器。
 */
export function neutralizeTavernMarkup(text: string): { text: string; count: number } {
  let neutralized = text;
  let count = 0;
  for (const [pattern, replacement] of PLACEHOLDER_PATTERNS) {
    neutralized = neutralized.replace(pattern, (matched) => {
      if (matched.trim().length === 0) {
        return matched;
      }
      count += 1;
      return replacement;
    });
  }
  return { text: neutralized, count };
}

export function hasUnsafePathCharacters(value: string): boolean {
  return (
    value.includes("/") ||
    value.includes("\\") ||
    value.includes("..") ||
    value.includes("\0") ||
    /^[a-zA-Z]:/.test(value) ||
    value.startsWith("~")
  );
}

function decodeLatin1(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) {
    result += String.fromCharCode(byte);
  }
  return result;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function decodeBase64Utf8(base64Text: string): string {
  const compact = base64Text.replace(/\s+/g, "");
  if (compact.length === 0 || compact.length % 4 !== 0) {
    throw new Error("角色卡 base64 长度非法");
  }
  const paddingIndex = compact.indexOf("=");
  if (paddingIndex !== -1 && paddingIndex < compact.length - 2) {
    throw new Error("角色卡 base64 填充位置非法");
  }
  const decodedBytes: number[] = [];
  for (let index = 0; index < compact.length; index += 4) {
    const first = BASE64_LOOKUP.get(compact[index]);
    const second = BASE64_LOOKUP.get(compact[index + 1]);
    const thirdChar = compact[index + 2];
    const fourthChar = compact[index + 3];
    const third = thirdChar === "=" ? 0 : BASE64_LOOKUP.get(thirdChar);
    const fourth = fourthChar === "=" ? 0 : BASE64_LOOKUP.get(fourthChar);
    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined
    ) {
      throw new Error("角色卡 base64 含非法字符");
    }
    if (index < compact.length - 4 && (thirdChar === "=" || fourthChar === "=")) {
      throw new Error("角色卡 base64 填充位置非法");
    }
    decodedBytes.push((first << 2) | (second >> 4));
    if (thirdChar !== "=") {
      decodedBytes.push(((second & 0x0f) << 4) | (third >> 2));
    }
    if (fourthChar !== "=") {
      decodedBytes.push(((third & 0x03) << 6) | fourth);
    }
  }
  return decodeUtf8(new Uint8Array(decodedBytes));
}

function readUint32BigEndian(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

export function extractTavernCardFromPng(bytes: Uint8Array): {
  keyword: TavernCardChunkKeyword;
  jsonText: string;
} {
  if (bytes.length < PNG_SIGNATURE.length) {
    throw new Error("PNG 文件过短");
  }
  for (const [index, signatureByte] of PNG_SIGNATURE.entries()) {
    if (bytes[index] !== signatureByte) {
      throw new Error("PNG 签名不合法");
    }
  }
  if (bytes.length < PNG_SIGNATURE.length + 12) {
    throw new Error("PNG 缺少 chunk");
  }

  let offset = PNG_SIGNATURE.length;
  let ccv3Text: string | null = null;
  let charaText: string | null = null;

  while (offset + 12 <= bytes.length) {
    const chunkLength = readUint32BigEndian(bytes, offset);
    const chunkType = decodeLatin1(bytes.subarray(offset + 4, offset + 8));
    if (chunkLength > bytes.length - offset - 12) {
      throw new Error("PNG chunk 长度越界");
    }
    const chunkData = bytes.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === "IEND") {
      break;
    }
    if (chunkType === "tEXt") {
      const separatorIndex = chunkData.indexOf(0);
      if (separatorIndex !== -1) {
        const keyword = decodeLatin1(chunkData.subarray(0, separatorIndex)).toLowerCase();
        const textValue = decodeLatin1(chunkData.subarray(separatorIndex + 1));
        if (Buffer.byteLength(textValue, "latin1") > MAX_TAVERN_CARD_METADATA_BYTES) {
          throw new Error("PNG 元数据超过 2MB 上限");
        }
        if (keyword === "ccv3" && ccv3Text === null) {
          ccv3Text = decodeBase64Utf8(textValue);
        } else if (keyword === "chara" && charaText === null) {
          charaText = decodeBase64Utf8(textValue);
        }
      }
    }
    offset += 12 + chunkLength;
  }

  if (ccv3Text !== null) {
    return { keyword: "ccv3", jsonText: ccv3Text };
  }
  if (charaText !== null) {
    return { keyword: "chara", jsonText: charaText };
  }
  throw new Error("PNG 不含 ccv3 或 chara 元数据 chunk");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown, fieldName: string): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value !== "string") {
    throw new Error(`字段 ${fieldName} 必须是字符串`);
  }
  return value;
}

function readStringArray(value: unknown, fieldName: string): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new Error(`字段 ${fieldName} 必须是字符串数组`);
  }
  return value;
}

function readIntegerOrNull(value: unknown, fieldName: string): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`字段 ${fieldName} 必须是整数`);
  }
  return value;
}

function readLorebook(value: unknown): {
  entries: TavernCardRawFields["lorebookEntries"];
  entryCount: number;
} {
  if (value === undefined || value === null) {
    return { entries: [], entryCount: 0 };
  }
  if (!isRecord(value) || !Array.isArray(value.entries)) {
    throw new Error("character_book.entries 必须是数组");
  }
  if (value.entries.length > MAX_TAVERN_LOREBOOK_ENTRIES) {
    throw new Error(`Lorebook 条目数超过 ${MAX_TAVERN_LOREBOOK_ENTRIES} 上限`);
  }
  const entries = value.entries.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`character_book.entries[${index}] 必须是对象`);
    }
    return {
      keys: readStringArray(entry.keys, `character_book.entries[${index}].keys`),
      content: readString(entry.content, `character_book.entries[${index}].content`),
      enabled: typeof entry.enabled === "boolean" ? entry.enabled : false,
    };
  });
  return { entries, entryCount: value.entries.length };
}

function readAssets(value: unknown): TavernCardRawFields["assets"] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error("assets 必须是数组");
  }
  return value.map((asset, index) => {
    if (!isRecord(asset)) {
      throw new Error(`assets[${index}] 必须是对象`);
    }
    return {
      type: readString(asset.type, `assets[${index}].type`),
      uri: readString(asset.uri, `assets[${index}].uri`),
      name: readString(asset.name, `assets[${index}].name`),
      ext: readString(asset.ext, `assets[${index}].ext`),
    };
  });
}

function readMultilingual(value: unknown): Record<string, string> {
  if (value === undefined || value === null) {
    return {};
  }
  if (!isRecord(value)) {
    throw new Error("creator_notes_multilingual 必须是对象");
  }
  const result: Record<string, string> = {};
  for (const [languageCode, noteText] of Object.entries(value)) {
    if (typeof noteText !== "string") {
      throw new Error(`creator_notes_multilingual.${languageCode} 必须是字符串`);
    }
    result[languageCode] = noteText;
  }
  return result;
}

function parseCardObject(root: unknown): {
  specVersion: TavernCardSpecVersion;
  fields: TavernCardRawFields;
} {
  if (!isRecord(root)) {
    throw new Error("角色卡根对象必须是 JSON 对象");
  }
  const spec = root.spec;
  if (spec === undefined || spec === null) {
    const fields: TavernCardRawFields = {
      name: readString(root.name, "name"),
      description: readString(root.description, "description"),
      personality: readString(root.personality, "personality"),
      scenario: readString(root.scenario, "scenario"),
      firstMes: readString(root.first_mes, "first_mes"),
      mesExample: readString(root.mes_example, "mes_example"),
      creatorNotes: "",
      systemPrompt: "",
      postHistoryInstructions: "",
      alternateGreetings: [],
      groupOnlyGreetings: [],
      tags: readStringArray(root.tags, "tags"),
      creator: readString(root.creator, "creator"),
      characterVersion: readString(root.character_version, "character_version"),
      nickname: null,
      creatorNotesMultilingual: {},
      sourceLinks: [],
      creationDate: null,
      modificationDate: null,
      assets: [],
      lorebookEntries: [],
      extensions: {},
    };
    return { specVersion: "v1", fields };
  }

  if (spec !== "chara_card_v2" && spec !== "chara_card_v3") {
    throw new Error(`不支持的角色卡 spec：${String(spec)}`);
  }
  const expectedVersion = spec === "chara_card_v2" ? "2.0" : "3.0";
  if (root.spec_version !== expectedVersion) {
    throw new Error(`角色卡 spec_version 非法：${String(root.spec_version)}`);
  }
  if (!isRecord(root.data)) {
    throw new Error("角色卡 data 必须是 JSON 对象");
  }
  const cardFields = root.data;
  const lorebook = readLorebook(cardFields.character_book);
  const multilingual = readMultilingual(cardFields.creator_notes_multilingual);

  const fields: TavernCardRawFields = {
    name: readString(cardFields.name, "data.name"),
    description: readString(cardFields.description, "data.description"),
    personality: readString(cardFields.personality, "data.personality"),
    scenario: readString(cardFields.scenario, "data.scenario"),
    firstMes: readString(cardFields.first_mes, "data.first_mes"),
    mesExample: readString(cardFields.mes_example, "data.mes_example"),
    creatorNotes: readString(cardFields.creator_notes, "data.creator_notes"),
    systemPrompt: readString(cardFields.system_prompt, "data.system_prompt"),
    postHistoryInstructions: readString(cardFields.post_history_instructions, "data.post_history_instructions"),
    alternateGreetings: readStringArray(cardFields.alternate_greetings, "data.alternate_greetings"),
    groupOnlyGreetings: readStringArray(cardFields.group_only_greetings, "data.group_only_greetings"),
    tags: readStringArray(cardFields.tags, "data.tags"),
    creator: readString(cardFields.creator, "data.creator"),
    characterVersion: readString(cardFields.character_version, "data.character_version"),
    nickname: spec === "chara_card_v3" && typeof cardFields.nickname === "string" ? cardFields.nickname : null,
    creatorNotesMultilingual: spec === "chara_card_v3" ? multilingual : {},
    sourceLinks: spec === "chara_card_v3" ? readStringArray(cardFields.source, "data.source") : [],
    creationDate: spec === "chara_card_v3" ? readIntegerOrNull(cardFields.creation_date, "data.creation_date") : null,
    modificationDate: spec === "chara_card_v3" ? readIntegerOrNull(cardFields.modification_date, "data.modification_date") : null,
    assets: spec === "chara_card_v3" ? readAssets(cardFields.assets) : [],
    lorebookEntries: lorebook.entries,
    extensions: isRecord(cardFields.extensions) ? cardFields.extensions : {},
  };
  return { specVersion: spec === "chara_card_v2" ? "v2" : "v3", fields };
}

export type TavernCardParseOutcome =
  | { readonly ok: true; readonly parsed: TavernCardParseResult }
  | { readonly ok: false; readonly reason: string };

export function parseTavernCardBytes(input: {
  bytes: Uint8Array;
  fileName?: string;
}): TavernCardParseOutcome {
  if (input.fileName !== undefined && hasUnsafePathCharacters(input.fileName)) {
    return { ok: false, reason: "导入文件名包含路径穿越或非法字符" };
  }
  if (input.bytes.byteLength === 0) {
    return { ok: false, reason: "导入内容为空" };
  }
  if (input.bytes.byteLength > MAX_TAVERN_CARD_FILE_BYTES) {
    return { ok: false, reason: "导入文件超过 10MB 上限" };
  }

  let format: TavernCardFormat;
  let chunkKeyword: TavernCardChunkKeyword | null = null;
  let jsonText: string;

  try {
    const isPng =
      input.bytes.length >= PNG_SIGNATURE.length &&
      PNG_SIGNATURE.every((signatureByte, index) => input.bytes[index] === signatureByte);
    if (isPng) {
      format = "png";
      const extracted = extractTavernCardFromPng(input.bytes);
      chunkKeyword = extracted.keyword;
      jsonText = extracted.jsonText;
    } else {
      format = "json";
      jsonText = decodeUtf8(input.bytes);
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "角色卡解码失败" };
  }

  const metadataBytes = new TextEncoder().encode(jsonText).byteLength;
  if (metadataBytes > MAX_TAVERN_CARD_METADATA_BYTES) {
    return { ok: false, reason: "角色卡元数据超过 2MB 上限" };
  }

  let root: unknown;
  try {
    root = JSON.parse(jsonText);
  } catch {
    return { ok: false, reason: "角色卡 JSON 解析失败" };
  }

  try {
    const { specVersion, fields } = parseCardObject(root);
    return {
      ok: true,
      parsed: TavernCardParseResultSchema.parse({
        source: {
          fileName: input.fileName ?? null,
          format,
          specVersion,
          chunkKeyword,
          metadataBytes,
        },
        fields,
      }),
    };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "角色卡结构校验失败" };
  }
}

function appendPreviewSection(
  sections: string[],
  label: string,
  rawText: string,
  counter: { value: number },
): void {
  if (rawText.trim().length === 0) {
    return;
  }
  const neutralized = neutralizeTavernMarkup(rawText);
  counter.value += neutralized.count;
  sections.push(`【${label}】\n${neutralized.text}`);
}

function buildDraftWarnings(
  parsed: TavernCardParseResult,
  neutralizedPlaceholderCount: number,
): TavernCardImportWarning[] {
  const warnings: TavernCardImportWarning[] = [];
  const { fields } = parsed;
  const addDirectiveWarning = (field: string, text: string): void => {
    if (text.trim().length === 0) {
      return;
    }
    const preview = neutralizeTavernMarkup(text).text.slice(0, 200);
    warnings.push(
      TavernCardImportWarningSchema.parse({
        code: "prompt-directive-not-injected",
        field,
        message: `${field} 属于角色扮演提示词指令，拒绝自动注入 AI 上下文，仅列为待审阅预览`,
        previewText: preview,
      }),
    );
  };

  addDirectiveWarning("system_prompt", fields.systemPrompt);
  addDirectiveWarning("post_history_instructions", fields.postHistoryInstructions);

  if (fields.lorebookEntries.length > 0) {
    warnings.push(
      TavernCardImportWarningSchema.parse({
        code: "lorebook-not-injected",
        field: "character_book",
        message: `包含 ${fields.lorebookEntries.length} 条 Lorebook 条目，拒绝自动注入 AI 上下文，需人工逐条审阅`,
        previewText: "",
      }),
    );
  }

  for (const [index, asset] of fields.assets.entries()) {
    const uri = asset.uri.trim();
    const isSafeRemote = /^https:\/\/\S+$/i.test(uri);
    const isSafeRelative =
      !hasUnsafePathCharacters(uri) && !uri.includes(":") && uri.length > 0;
    if (!isSafeRemote && !isSafeRelative) {
      warnings.push(
        TavernCardImportWarningSchema.parse({
          code: "asset-reference-rejected",
          field: `assets[${index}].uri`,
          message: "拒绝嵌入资源 URI（data/base64/ccdefault/__asset/embeded 或路径穿越），不自动下载或落盘",
          previewText: neutralizeTavernMarkup(uri).text.slice(0, 120),
        }),
      );
    }
  }

  for (const [index, link] of fields.sourceLinks.entries()) {
    if (hasUnsafePathCharacters(link) && !/^https?:\/\//i.test(link)) {
      warnings.push(
        TavernCardImportWarningSchema.parse({
          code: "path-traversal-rejected",
          field: `source[${index}]`,
          message: "来源字段含路径穿越字符，仅作预览不落盘",
          previewText: neutralizeTavernMarkup(link).text.slice(0, 120),
        }),
      );
    }
  }

  warnings.push(
    TavernCardImportWarningSchema.parse({
      code: "voice-samples-required",
      field: "voiceSampleLibrary",
      message: "台词样本正例为空，草稿需人工补充 3–10 条正例后方可保存为角色卡",
      previewText: "",
    }),
  );

  if (neutralizedPlaceholderCount > 0) {
    warnings.push(
      TavernCardImportWarningSchema.parse({
        code: "spec-version-warning",
        field: "promptSafety",
        message: `已中性化 ${neutralizedPlaceholderCount} 处酒馆占位符/角色分隔符，预览文本不投入提示词`,
        previewText: "",
      }),
    );
  }
  return warnings;
}

export function buildTavernCardImportDraft(
  parsed: TavernCardParseResult,
  options: {
    existingCanonicalNames?: readonly string[];
    generateId?: () => string;
  } = {},
): TavernCardImportResult {
  const validated = TavernCardParseResultSchema.parse(parsed);
  const canonicalName = validated.fields.name.trim();
  if (canonicalName.length === 0) {
    return { ok: false, reason: "角色名为空，无法生成待确认草稿" };
  }
  if (options.existingCanonicalNames?.includes(canonicalName) ?? false) {
    return { ok: false, reason: `角色名「${canonicalName}」已存在，不覆盖既有角色卡` };
  }

  const generatedId = (options.generateId ?? v7)();
  const idParse = StableIdSchema.safeParse(generatedId);
  if (!idParse.success) {
    return { ok: false, reason: "生成稳定 ID 失败" };
  }

  const neutralizedName = neutralizeTavernMarkup(canonicalName);
  const finalName = neutralizedName.text.trim();
  if (finalName.length === 0) {
    return { ok: false, reason: "角色名中性化后为空" };
  }

  const aliasTable: z.infer<typeof AliasTableSchema> = [];
  const nickname = validated.fields.nickname?.trim();
  if (nickname && nickname !== finalName && !aliasTable.some((alias) => alias.text === nickname)) {
    aliasTable.push(
      AliasTableSchema.element.parse({
        id: v7(),
        text: neutralizeTavernMarkup(nickname).text.trim(),
        type: "nickname",
      }),
    );
  }

  const sections: string[] = [
    `【导入来源：Chara Card ${validated.source.specVersion}（${validated.source.format}${validated.source.chunkKeyword ? ` / ${validated.source.chunkKeyword}` : ""}）】`,
  ];
  const counter = { value: neutralizedName.count };
  appendPreviewSection(sections, "description", validated.fields.description, counter);
  appendPreviewSection(sections, "personality", validated.fields.personality, counter);
  appendPreviewSection(sections, "scenario", validated.fields.scenario, counter);
  appendPreviewSection(sections, "first_mes", validated.fields.firstMes, counter);
  appendPreviewSection(sections, "mes_example", validated.fields.mesExample, counter);
  appendPreviewSection(sections, "creator_notes", validated.fields.creatorNotes, counter);
  for (const [index, greeting] of validated.fields.alternateGreetings.entries()) {
    appendPreviewSection(sections, `alternate_greetings[${index}]`, greeting, counter);
  }
  for (const [index, greeting] of validated.fields.groupOnlyGreetings.entries()) {
    appendPreviewSection(sections, `group_only_greetings[${index}]`, greeting, counter);
  }
  if (validated.fields.tags.length > 0) {
    appendPreviewSection(sections, "tags", validated.fields.tags.join("、"), counter);
  }
  if (validated.fields.creator) {
    appendPreviewSection(sections, "creator", validated.fields.creator, counter);
  }
  if (validated.fields.characterVersion) {
    appendPreviewSection(sections, "character_version", validated.fields.characterVersion, counter);
  }
  for (const [languageCode, noteText] of Object.entries(validated.fields.creatorNotesMultilingual)) {
    appendPreviewSection(sections, `creator_notes_multilingual.${languageCode}`, noteText, counter);
  }
  for (const asset of validated.fields.assets) {
    const uri = asset.uri.trim();
    if (/^https:\/\/\S+$/i.test(uri) || (!hasUnsafePathCharacters(uri) && !uri.includes(":") && uri.length > 0)) {
      appendPreviewSection(sections, `assets.${asset.name || asset.type}`, uri, counter);
    }
  }
  for (const [fieldName, value] of Object.entries(validated.fields.extensions)) {
    appendPreviewSection(sections, `extensions.${fieldName}`, JSON.stringify(value), counter);
  }

  const warnings = buildDraftWarnings(validated, counter.value);
  const draft = TavernCardImportDraftSchema.parse({
    draftId: idParse.data,
    isDraft: true,
    needsConfirmation: true,
    source: validated.source,
    card: {
      id: idParse.data,
      version: 1,
      canonicalName: finalName,
      displayName: finalName,
      reading: "",
      aliasTable,
      identityLayer: CharacterIdentityLayerSchema.parse({ importance: "supporting" }),
      psychologyLayer: CharacterPsychologyLayerSchema.parse({}),
      behaviorLayer: CharacterBehaviorLayerSchema.parse({}),
      voiceSampleLibrary: { positiveSamples: [], negativeSamples: [] },
      relationLayer: CharacterRelationLayerSchema.parse([]),
      freeNotes: FreeNotesSchema.parse({ text: sections.join("\n\n"), referenceImages: [], colorPalette: [], moodWords: [] }),
      addressDictionary: AddressDictionarySchema.parse({}),
    },
    promptSafety: {
      storedAsPreviewOnly: true,
      neutralizedPlaceholderCount: counter.value,
      autoInjectedPromptFields: [],
    },
    warnings,
  });
  return { ok: true, draft };
}

export function importTavernCard(input: TavernCardImportInput): TavernCardImportResult {
  const parsed = parseTavernCardBytes({ bytes: input.bytes, fileName: input.fileName });
  if (!parsed.ok) {
    return parsed;
  }
  return buildTavernCardImportDraft(parsed.parsed, {
    existingCanonicalNames: input.existingCanonicalNames,
    generateId: input.generateId,
  });
}
