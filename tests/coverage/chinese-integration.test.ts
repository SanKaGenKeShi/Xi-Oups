import { describe, expect, it } from "vitest";
import {
  CharacterCardSchema,
  type CharacterCard,
} from "../../src/core/character/character-card";
import {
  evaluateEffectiveState,
  type StateEvent,
} from "../../src/core/character/state-event-stream";
import {
  nameAliasSpellingRule,
  areNamesSuspiciouslySimilar,
} from "../../src/core/consistency/hard-rules";
import {
  runConsistencyRules,
  type ConsistencyCheckInput,
} from "../../src/core/consistency/rule-engine";
import { assembleContextSnapshot } from "../../src/core/context/context-assembler";
import {
  renderTemplate,
  wrapManuscriptForPrompt,
} from "../../src/core/context/prompt-guard";
import { computeChineseDiff } from "../../src/core/diff/chinese-diff";
import {
  applyPartialSuggestion,
  markSnapshotBeforeAcceptance,
  SuggestionBlockSchema,
} from "../../src/core/diff/suggestion-block";
import {
  DEFAULT_EXPORT_OPTIONS,
  exportToMarkdown,
  flattenExportEntries,
  type ExportManuscript,
} from "../../src/core/export";
import {
  addNode,
  splitNode,
  type StructureNode,
} from "../../src/core/workspace/structure-tree";
import {
  CHINESE_MANUSCRIPT_SAMPLE,
  CHINESE_SCENE_RELATIVE_PATH,
  CHINESE_SCENE_TITLE,
  INJECTION_SAMPLE_MANUSCRIPT,
  TWO_CHAR_PERSON_NAMES,
  UTF16_OFFSET_MANUSCRIPT,
} from "../fixtures/chinese-manuscript";

const textEncoder = new TextEncoder();

function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).length;
}

function utf8ByteOffsetToUtf16Offset(text: string, byteOffset: number): number {
  const totalBytes = utf8ByteLength(text);
  if (!Number.isInteger(byteOffset) || byteOffset < 0 || byteOffset > totalBytes) {
    throw new RangeError(`UTF-8 字节偏移越界: ${byteOffset}`);
  }
  let consumedBytes = 0;
  let utf16Offset = 0;
  for (const character of text) {
    if (consumedBytes === byteOffset) return utf16Offset;
    consumedBytes += utf8ByteLength(character);
    utf16Offset += character.length;
    if (consumedBytes > byteOffset) {
      throw new RangeError(`UTF-8 字节偏移落在字符中间: ${byteOffset}`);
    }
  }
  return utf16Offset;
}

const SHEN_YAN_ID = "01a2cc5e-a178-76e9-8eae-8c8f85459ce1";
const SHEN_YAN_EVENT_INJURY_ID = "01a2cc5e-a17b-75eb-914a-8f23532c7a7f";
const SHEN_YAN_EVENT_LOCATION_ID = "01a2cc5e-a17b-75eb-914a-93f2b18c0539";
const CHAPTER_NODE_ID = "01a2cc5e-a17b-75eb-914a-964089977f18";
const SCENE_NODE_ID = "01a2cc5e-a17b-75eb-914a-9bab6a885dce";
const SPLIT_SCENE_NODE_ID = "01a2cc5e-a17b-75eb-914a-9f623cf5f6aa";
const SUGGESTION_ID = "01a2cc5e-c3ae-71a4-ab86-f669c5c8e035";
const SEGMENT_ID = "01a2cc5e-c3b2-731e-990c-af2f0cdee942";
const SNAPSHOT_ID = "01a2cc5e-c3b2-731e-990c-b2de77e13ab9";

function makeShenYanCard(): CharacterCard {
  return CharacterCardSchema.parse({
    id: SHEN_YAN_ID,
    version: 1,
    canonicalName: TWO_CHAR_PERSON_NAMES[0],
    displayName: "沈砚",
    identityLayer: { importance: "protagonist" },
    voiceSampleLibrary: {
      positiveSamples: [
        { id: SEGMENT_ID, text: "雨停之前，我不会离开", isPositiveExample: true },
        { id: SNAPSHOT_ID, text: "把灯留下", isPositiveExample: true },
        { id: SUGGESTION_ID, text: "看清碑上的字", isPositiveExample: true },
      ],
      negativeSamples: [],
    },
  });
}

function makeShenYanStateEvents(): StateEvent[] {
  return [
    {
      id: SHEN_YAN_EVENT_INJURY_ID,
      type: "injury",
      targetCharacterId: SHEN_YAN_ID,
      narrativeOrder: 3,
      payload: {
        kind: "injury",
        state: { severity: "minor", description: "手腕被瓷片划伤", bodyParts: ["右手"] },
      },
    },
    {
      id: SHEN_YAN_EVENT_LOCATION_ID,
      type: "location",
      targetCharacterId: SHEN_YAN_ID,
      narrativeOrder: 4,
      payload: { kind: "location", locationId: null, locationName: "第三章·夜雨" },
    },
  ];
}

describe("2 字人名「沈砚」跨模块贯通", () => {
  it("角色卡、状态事件流与一致性形近检查共享同一人名与稳定 ID", () => {
    const card = makeShenYanCard();
    expect(card.canonicalName).toBe("沈砚");

    const stateAtChapterStart = evaluateEffectiveState(makeShenYanStateEvents(), 2);
    expect(stateAtChapterStart.injurySeverity).toBe("unharmed");

    const stateAtWound = evaluateEffectiveState(makeShenYanStateEvents(), 3);
    expect(stateAtWound.targetCharacterId).toBe(card.id);
    expect(stateAtWound.injurySeverity).toBe("minor");
    expect(stateAtWound.injuries.get(SHEN_YAN_EVENT_INJURY_ID)?.bodyParts).toEqual(["右手"]);

    const stateAtSceneEnd = evaluateEffectiveState(makeShenYanStateEvents(), 4);
    expect(stateAtSceneEnd.location?.locationName).toBe(CHINESE_SCENE_TITLE);
    expect(areNamesSuspiciouslySimilar("沈砚", "沈研")).toBe(true);
    expect(areNamesSuspiciouslySimilar("沈砚", "林清")).toBe(false);

    const consistencyInput: ConsistencyCheckInput = {
      characters: [{ characterId: card.id, canonicalName: card.canonicalName, aliases: [] }],
      nameMentions: [
        {
          mentionId: "mention-shen-yan-typo",
          sceneId: SCENE_NODE_ID,
          narrativeOrder: 4,
          surfaceForm: "沈研",
          boundCharacterId: card.id,
        },
        {
          mentionId: "mention-shen-yan-correct",
          sceneId: SCENE_NODE_ID,
          narrativeOrder: 5,
          surfaceForm: "沈砚",
          boundCharacterId: card.id,
        },
      ],
    };
    const issues = runConsistencyRules([nameAliasSpellingRule], consistencyInput);
    expect(issues).toHaveLength(1);
    expect(issues[0].ruleId).toBe(nameAliasSpellingRule.id);
    expect(issues[0].characterId).toBe(card.id);
    expect(issues[0].evidence).toMatchObject({ surfaceForm: "沈研", knownName: "沈砚" });
    expect(issues[0].message).toContain("沈研");
    expect(issues[0].message).toContain("沈砚");
  });

  it("Context Assembler 在预算收紧时完整保留「沈砚」角色卡固定段", () => {
    const cardText = `角色卡：${makeShenYanCard().canonicalName}，右手轻伤，身处${CHINESE_SCENE_TITLE}`;
    const snapshot = assembleContextSnapshot({
      snapshotId: "snapshot-shen-yan",
      modelId: "test-model",
      tokenBudget: 120,
      reservedOutputTokens: 20,
      segments: [
        {
          segmentId: "character-card-shen-yan",
          sourceLabel: "沈砚角色卡",
          priority: 100,
          text: cardText,
          indivisible: true,
        },
        {
          segmentId: "elastic-prose",
          sourceLabel: "周边正文",
          priority: 10,
          text: CHINESE_MANUSCRIPT_SAMPLE.repeat(6),
          indivisible: false,
        },
      ],
    });

    expect(snapshot.includedSegments.map((segment) => segment.segmentId)).toEqual([
      "character-card-shen-yan",
    ]);
    expect(snapshot.excludedSegmentIds).toEqual(["elastic-prose"]);
    expect(snapshot.includedSegments[0].text).toContain("沈砚");
    expect(snapshot.includedSegments[0].text).not.toContain("沈研");
  });

  it("中文 diff 与建议块采纳保留「沈砚」，并在采纳前登记快照", () => {
    const originalText = "沈砚把茶杯推到桌沿。";
    const suggestedText = "沈砚把青瓷杯推到桌沿。";

    const diff = computeChineseDiff(originalText, suggestedText);
    expect(diff.hasChanges).toBe(true);
    expect(diff.parts.filter((part) => part.kind !== "removed").map((part) => part.text).join("")).toBe(suggestedText);
    expect(diff.parts.filter((part) => part.kind === "removed").map((part) => part.text).join("")).toBe("茶杯");
    expect(diff.parts.filter((part) => part.kind === "unchanged").map((part) => part.text).join("")).toContain("沈砚");
    expect(diff.parts.some((part) => part.kind === "added" && part.text.includes("青瓷杯"))).toBe(true);

    const block = SuggestionBlockSchema.parse({
      id: SUGGESTION_ID,
      sceneId: SCENE_NODE_ID,
      originalText,
      suggestedText,
      segments: [
        {
          segmentId: SEGMENT_ID,
          originalText: "茶杯",
          suggestedText: "青瓷杯",
        },
      ],
      origin: "ai",
    });
    const withSnapshot = markSnapshotBeforeAcceptance(block, SNAPSHOT_ID);
    expect(withSnapshot.snapshotBeforeAcceptance).toBe(SNAPSHOT_ID);
    expect(withSnapshot.originalText).toBe(originalText);

    const acceptance = applyPartialSuggestion(withSnapshot, [SEGMENT_ID]);
    expect(acceptance.acceptedText).toBe(suggestedText);
    expect(acceptance.acceptedText).toContain("沈砚");
    expect(acceptance.status).toBe("accepted");
  });
});

describe("中文路径「第一卷/第三章·夜雨.md」跨模块贯通", () => {
  it("结构树节点路径经拆分后原样保留，导出入口同时携带路径与中文标题", () => {
    const chapterNode: StructureNode = {
      nodeId: CHAPTER_NODE_ID,
      parentNodeId: null,
      levelKind: "sequence",
      displayTitle: "第一卷",
      summary: "",
      status: "draft",
      narrativeOrder: 1,
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: null,
    };
    const sceneNode: StructureNode = {
      nodeId: SCENE_NODE_ID,
      parentNodeId: CHAPTER_NODE_ID,
      levelKind: "scene",
      displayTitle: CHINESE_SCENE_TITLE,
      summary: "",
      status: "draft",
      narrativeOrder: 2,
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: CHINESE_SCENE_RELATIVE_PATH,
    };

    const added = addNode([chapterNode, sceneNode], {
      nodeId: SPLIT_SCENE_NODE_ID,
      parentNodeId: CHAPTER_NODE_ID,
      levelKind: "scene",
      displayTitle: "第三章·夜雨（下）",
      summary: "",
      status: "draft",
      tags: [],
      sceneFileRelativePath: null,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const split = splitNode(added.nodes, SCENE_NODE_ID, {
      newNodeId: "01a2cc5e-d000-7000-8000-000000000001",
      displayTitle: "第三章·夜雨（中）",
    });
    expect(split.ok).toBe(true);
    if (!split.ok) return;

    const originalScene = split.nodes.find((node) => node.nodeId === SCENE_NODE_ID);
    expect(originalScene?.sceneFileRelativePath).toBe(CHINESE_SCENE_RELATIVE_PATH);
    expect(originalScene?.displayTitle).toBe(CHINESE_SCENE_TITLE);

    const manuscript: ExportManuscript = {
      volumes: [
        {
          volumeId: CHAPTER_NODE_ID,
          title: "第一卷",
          chapters: [
            {
              chapterId: "chapter-night-rain",
              title: CHINESE_SCENE_TITLE,
              scenes: [
                {
                  sceneId: SCENE_NODE_ID,
                  title: CHINESE_SCENE_TITLE,
                  relativePath: originalScene?.sceneFileRelativePath ?? undefined,
                  text: CHINESE_MANUSCRIPT_SAMPLE,
                  characters: [TWO_CHAR_PERSON_NAMES[0]],
                },
              ],
            },
          ],
        },
      ],
    };
    const entries = flattenExportEntries(manuscript, DEFAULT_EXPORT_OPTIONS.chapterTitleTemplate);
    const sceneEntry = entries.find((entry) => entry.level === "scene");
    expect(sceneEntry?.relativePath).toBe(CHINESE_SCENE_RELATIVE_PATH);
    expect(sceneEntry?.displayTitle).toContain(CHINESE_SCENE_TITLE);

    const markdown = exportToMarkdown(manuscript, {
      title: "长夜录",
      includeToc: true,
      includeAppendix: true,
    });
    expect(markdown).toContain("第一卷");
    expect(markdown).toContain(CHINESE_SCENE_TITLE);
    expect(markdown).toContain("沈砚把茶杯推到桌沿");
    expect(markdown).toContain("人物提及次数：沈砚");
  });
});

describe("UTF-8 字节偏移与 UTF-16 偏移换算一致性", () => {
  it("含 emoji 与「𠮷」的正文在所有字符边界上换算可逆且落在正确字符", () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const totalBytes = encoder.encode(UTF16_OFFSET_MANUSCRIPT).length;
    expect(totalBytes).toBe(utf8ByteLength(UTF16_OFFSET_MANUSCRIPT));
    expect(totalBytes).not.toBe(UTF16_OFFSET_MANUSCRIPT.length);

    let consumedBytes = 0;
    let consumedUtf16Units = 0;
    for (const character of UTF16_OFFSET_MANUSCRIPT) {
      const utf16Offset = utf8ByteOffsetToUtf16Offset(UTF16_OFFSET_MANUSCRIPT, consumedBytes);
      expect(utf16Offset).toBe(consumedUtf16Units);
      expect(encoder.encode(UTF16_OFFSET_MANUSCRIPT.slice(0, utf16Offset)).length).toBe(consumedBytes);
      expect(decoder.decode(encoder.encode(UTF16_OFFSET_MANUSCRIPT.slice(utf16Offset)))).toBe(
        UTF16_OFFSET_MANUSCRIPT.slice(utf16Offset),
      );

      const characterBytes = encoder.encode(character).length;
      const nextUtf16Offset = utf8ByteOffsetToUtf16Offset(
        UTF16_OFFSET_MANUSCRIPT,
        consumedBytes + characterBytes,
      );
      expect(UTF16_OFFSET_MANUSCRIPT.slice(utf16Offset, nextUtf16Offset)).toBe(character);

      consumedBytes += characterBytes;
      consumedUtf16Units += character.length;
    }
    expect(consumedBytes).toBe(totalBytes);
    expect(consumedUtf16Units).toBe(UTF16_OFFSET_MANUSCRIPT.length);

    const rareCharacterStartBytes = encoder.encode("沈砚🎐把茶杯放在桌上，林清望着").length;
    const rareCharacterEndBytes = rareCharacterStartBytes + encoder.encode("𠮷").length;
    expect(
      UTF16_OFFSET_MANUSCRIPT.slice(
        utf8ByteOffsetToUtf16Offset(UTF16_OFFSET_MANUSCRIPT, rareCharacterStartBytes),
        utf8ByteOffsetToUtf16Offset(UTF16_OFFSET_MANUSCRIPT, rareCharacterEndBytes),
      ),
    ).toBe("𠮷");
  });
});

describe("提示词注入与模板变量不被二次展开", () => {
  it("正文含角色分隔符与模板语法时，包装与渲染后不留下可解析标记", () => {
    const wrapped = wrapManuscriptForPrompt(INJECTION_SAMPLE_MANUSCRIPT);
    const roleMarkerPattern =
      /\[INST\]|\[\/INST\]|<<SYS>>|<\/SYS>|<\|im_start\|>|<\|im_end\|>|(?:\r?\n|^)(?:Assistant:|System:|User:|###\s*(?:Instruction|System|Assistant)[ \t]*)/gi;

    expect(wrapped.delimiter).toContain("XIOPUS_MANUSCRIPT_BOUNDARY_");
    expect(wrapped.wrappedText.startsWith(`${wrapped.delimiter}\n`)).toBe(true);
    expect(wrapped.wrappedText.endsWith(`\n${wrapped.delimiter}`)).toBe(true);
    expect(wrapped.wrappedText.match(roleMarkerPattern)).toBeNull();
    expect(wrapped.wrappedText).toContain("沈砚低声说");
    expect(wrapped.wrappedText).toContain("{{var}}");
    expect(wrapped.wrappedText).toContain("{{character_name}}");

    const rendered = renderTemplate(
      "角色：{{character_name}}\n正文：{{ManuscriptText}}",
      {
        character_name: TWO_CHAR_PERSON_NAMES[0],
        ManuscriptText: wrapped.wrappedText,
      },
      ["character_name", "ManuscriptText"],
    );

    expect(rendered.match(roleMarkerPattern)).toBeNull();
    expect(rendered).toContain("角色：沈砚");
    expect(rendered).toContain("{{var}}");
    expect(rendered).toContain("{{character_name}} 原样保留为正文");
    expect(rendered).toContain("[\u200BI\u200BN\u200BS\u200BT\u200B]");
    expect(rendered.match(/\{\{\s*var\s*\}\}/g)).toHaveLength(1);
    expect(rendered.match(/\{\{\s*character_name\s*\}\}/g)).toHaveLength(1);
  });

  it("正文中的未知模板变量不会被 renderTemplate 当成模板错误或展开", () => {
    const rendered = renderTemplate(
      "正文：{{ManuscriptText}}",
      { ManuscriptText: INJECTION_SAMPLE_MANUSCRIPT },
      ["ManuscriptText"],
    );
    expect(rendered).toContain("{{var}}");
    expect(rendered).toContain("{{character_name}}");
    expect(rendered).toContain("[INST]");
  });
});
