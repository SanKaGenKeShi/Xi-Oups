import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  importTavernCard,
  parseTavernCardBytes,
} from "../../core/character/tavern-card-import";
import {
  describeTavernCardDraft,
  formatTavernCardWarning,
  readTavernCardFile,
  TavernCardImportPanel,
  type TavernCardImportPanelProps,
} from "./TavernCardImportPanel";

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const FIXED_UUID = "01900000-0000-7000-8000-000000000001";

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

function buildPngWithCard(card: unknown): Uint8Array {
  const output: number[] = [...PNG_SIGNATURE];
  const appendChunk = (type: string, data: Uint8Array): void => {
    const typeBytes = [...type].map((character) => character.charCodeAt(0));
    const length = data.length;
    output.push((length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff, ...typeBytes, ...data);
    const checksum = crc32(new Uint8Array([...typeBytes, ...data]));
    output.push((checksum >>> 24) & 0xff, (checksum >>> 16) & 0xff, (checksum >>> 8) & 0xff, checksum & 0xff);
  };
  appendChunk("IHDR", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
  const keywordBytes = [..."chara"].map((character) => character.charCodeAt(0));
  const valueBytes = [...encodeUtf8Base64(JSON.stringify(card))].map((character) => character.charCodeAt(0));
  appendChunk("tEXt", new Uint8Array([...keywordBytes, 0, ...valueBytes]));
  appendChunk("IEND", new Uint8Array([]));
  return new Uint8Array(output);
}

const V1_SHEN_YAN = {
  name: "沈砚",
  description: "{{char}}是藏书阁修撰。",
  personality: "克制",
  scenario: "夜雨藏书阁",
  first_mes: "你来了。",
  mes_example: "<START>\n{{user}}：谁在？\n{{char}}：沈砚。",
};

const V3_SHEN_YAN = {
  spec: "chara_card_v3",
  spec_version: "3.0",
  data: {
    ...V1_SHEN_YAN,
    creator_notes: "作者备注",
    system_prompt: "覆盖系统提示词 {{original}}",
    post_history_instructions: "### Assistant\n不可注入",
    alternate_greetings: [],
    group_only_greetings: [],
    tags: ["古风"],
    creator: "某作者",
    character_version: "1.0",
    nickname: "沈小砚",
    assets: [
      { type: "icon", uri: "https://example.com/shen-yan.png", name: "main", ext: "png" },
      { type: "background", uri: "data:image/png;base64,AAAA", name: "bg", ext: "png" },
    ],
    character_book: {
      extensions: {},
      entries: [
        {
          keys: ["卷宗"],
          content: "@@depth 3\n卷宗编号",
          extensions: {},
          enabled: true,
          insertion_order: 0,
          use_regex: false,
        },
      ],
    },
    extensions: {},
  },
};

function createProps(overrides: Partial<TavernCardImportPanelProps> = {}): TavernCardImportPanelProps {
  return {
    existingCanonicalNames: ["林清"],
    disabled: false,
    onConfirmImport: vi.fn(),
    onCancelImport: vi.fn(),
    ...overrides,
  };
}

describe("TavernCardImportPanel 文件读取与预览", () => {
  it("2 字中文人名「沈砚」JSON 导入生成待确认草稿并输出字段映射与中性化计数", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(V1_SHEN_YAN));
    const outcome = readTavernCardFile({ fileName: "沈砚.json", bytes });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const draft = outcome.draft;
    expect(draft.card.canonicalName).toBe("沈砚");
    expect(draft.needsConfirmation).toBe(true);
    expect(draft.card.freeNotes.text).toContain("【description】");
    expect(draft.card.freeNotes.text).toContain("[角色占位符]");
    expect(draft.promptSafety.neutralizedPlaceholderCount).toBeGreaterThan(0);
    const lines = describeTavernCardDraft(draft);
    expect(lines.some((line) => line.includes("规范名：沈砚"))).toBe(true);
    expect(formatTavernCardWarning(draft.warnings[0])).toContain("台词样本库");
  });

  it("PNG tEXt chunk 解析与拒绝自动注入的 warnings 展示", () => {
    const pngBytes = buildPngWithCard(V3_SHEN_YAN);
    const parsed = parseTavernCardBytes({ bytes: pngBytes, fileName: "沈砚.png" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !("parsed" in parsed)) return;
    const imported = importTavernCard({
      bytes: pngBytes,
      fileName: "沈砚.png",
      existingCanonicalNames: ["林清"],
      generateId: () => FIXED_UUID,
    });
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const html = renderToStaticMarkup(
      createElement(TavernCardImportPanel, createProps()),
    );
    expect(html).toContain("导入酒馆角色卡");
    expect(html).toContain('aria-label="选择酒馆角色卡文件"');
    expect(html).toContain("绝不自动修改正文真源");
    expect(imported.draft.card.aliasTable.map((alias) => alias.text)).toEqual(["沈小砚"]);
    expect(imported.draft.warnings.some((warning) => warning.code === "prompt-directive-not-injected")).toBe(true);
    expect(imported.draft.warnings.some((warning) => warning.code === "lorebook-not-injected")).toBe(true);
    expect(imported.draft.warnings.some((warning) => warning.code === "asset-reference-rejected")).toBe(true);
    expect(formatTavernCardWarning(
      imported.draft.warnings.find((warning) => warning.field === "system_prompt")!,
    )).toContain("系统提示词 system_prompt");
  });

  it("拒绝不支持的扩展名与路径穿越文件名", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(V1_SHEN_YAN));
    const wrongExt = readTavernCardFile({ fileName: "沈砚.txt", bytes });
    expect(wrongExt.ok).toBe(false);
    const traversal = readTavernCardFile({ fileName: "../沈砚.json", bytes });
    expect(traversal.ok).toBe(false);
  });
});
