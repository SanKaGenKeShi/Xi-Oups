import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  applyRenameToCharacterCard,
  assertNoAliasConflict,
  buildGlobalRenamePlan,
  buildGlobalRenameSingleTransaction,
  findUtf16Occurrences,
  GlobalRenamePlanSchema,
  previewGlobalRename,
} from "./global-rename";
import type { GlobalRenameInputs, RenameCardInput } from "./global-rename";
import { CharacterCardSchema } from "./character-card";

const CHARACTER_ID = "01900000-0000-7000-8000-000000000001";
const SCENE_ID = "01900000-0000-7000-8000-000000000011";
const OUTLINE_ID = "01900000-0000-7000-8000-000000000012";
const RELATION_ID = "01900000-0000-7000-8000-000000000013";
const TAG_ID = "01900000-0000-7000-8000-000000000014";
const UNDO_GROUP_ID = "01900000-0000-7000-8000-000000000099";

function createShenYanCard(): RenameCardInput {
  return {
    cardId: CHARACTER_ID,
    canonicalName: "沈砚",
    displayName: "沈砚",
    aliasTable: [
      {
        id: "01900000-0000-7000-8000-000000000021",
        text: "沈小砚",
        type: "nickname",
      },
    ],
  };
}

function createInputs(overrides: Partial<GlobalRenameInputs> = {}): GlobalRenameInputs {
  return {
    characterId: CHARACTER_ID,
    oldName: "沈砚",
    newName: "沈墨",
    versionBefore: 3,
    scenes: [
      {
        sceneId: SCENE_ID,
        text: "沈砚推开藏书阁的门。林清望向沈砚，低声喊了声「沈砚」。",
      },
    ],
    outlineCards: [{ cardId: OUTLINE_ID, text: "沈砚在夜雨中找回卷宗" }],
    cards: [createShenYanCard()],
    relations: [
      {
        relationId: RELATION_ID,
        targetCharacterId: "01900000-0000-7000-8000-000000000002",
        publicAttitude: "沈砚行事谨慎",
        trueAttitude: "提防沈砚",
      },
    ],
    tags: [{ tagId: TAG_ID, label: "沈砚主线" }],
    ...overrides,
  };
}

describe("F2.8 全局改名", () => {
  it("预览 2 字中文人名「沈砚」在正文/大纲/卡片/关系/标签的影响范围与 UTF-16 偏移", () => {
    const preview = previewGlobalRename(createInputs());
    expect(preview.oldName).toBe("沈砚");
    expect(preview.newName).toBe("沈墨");
    expect(preview.items.map((item) => item.targetKind).sort()).toEqual([
      "character-card",
      "character-card",
      "character-relation",
      "character-relation",
      "manuscript-scene",
      "outline-card",
      "tag",
    ]);
    const manuscriptItem = preview.items.find((item) => item.targetKind === "manuscript-scene");
    expect(manuscriptItem?.occurrenceCount).toBe(3);
    expect(manuscriptItem?.utf16Offsets).toEqual([0, 14, 23]);
    expect(preview.totalOccurrences).toBe(9);
  });

  it("生成单事务整次可撤销改名计划，并把旧名可选写入别名表", () => {
    const inputs = createInputs();
    const plan = buildGlobalRenamePlan(inputs, UNDO_GROUP_ID);
    expect(GlobalRenamePlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.isSingleTransaction).toBe(true);
    expect(plan.isFullyUndoable).toBe(true);
    expect(plan.versionBefore).toBe(3);
    expect(plan.versionAfter).toBe(4);
    expect(plan.undoMarker.restoreVersion).toBe(3);
    expect(plan.undoMarker.eventLogUndoGroupId).toBe(UNDO_GROUP_ID);

    const existingCard = CharacterCardSchema.parse({
      id: CHARACTER_ID,
      version: 3,
      canonicalName: "沈砚",
      displayName: "沈砚",
      identityLayer: { importance: "protagonist" },
      voiceSampleLibrary: {
        positiveSamples: [0, 1, 2].map((sampleIndex) => ({
          id: v7(),
          text: `台词样本 ${sampleIndex + 1}`,
          isPositiveExample: true,
        })),
        negativeSamples: [],
      },
    });
    const renamedCard = applyRenameToCharacterCard(existingCard, plan);
    expect(renamedCard.canonicalName).toBe("沈墨");
    expect(renamedCard.version).toBe(4);
    expect(renamedCard.aliasTable.some((alias) => alias.text === "沈砚")).toBe(true);
  });

  it("新名称与既有规范名或别名冲突时拒绝生成计划", () => {
    const otherCard: RenameCardInput = {
      cardId: "01900000-0000-7000-8000-000000000003",
      canonicalName: "沈墨",
      displayName: "沈墨",
      aliasTable: [],
    };
    expect(() => assertNoAliasConflict([createShenYanCard(), otherCard], CHARACTER_ID, "沈墨")).toThrow(
      /规范名冲突/,
    );
    const conflictInputs = createInputs({
      cards: [
        createShenYanCard(),
        {
          cardId: "01900000-0000-7000-8000-000000000003",
          canonicalName: "林清",
          displayName: "林清",
          aliasTable: [
            {
              id: "01900000-0000-7000-8000-000000000022",
              text: "沈墨",
              type: "nickname",
            },
          ],
        },
      ],
    });
    expect(() => buildGlobalRenamePlan(conflictInputs, UNDO_GROUP_ID)).toThrow(/别名与称谓表冲突/);
  });

  it("UTF-16 偏移换算在含 emoji 与生僻字的文本上保持准确", () => {
    const text = "🎐沈砚𠮷沈砚";
    expect(findUtf16Occurrences(text, "沈砚")).toEqual([2, 6]);
  });

  it("预览覆盖 AI 上下文片段，并生成改名与撤销同锁定的单事务计划", () => {
    const inputs = createInputs({
      aiContextSegments: [
        { segmentId: "01900000-0000-7000-8000-000000000031", text: "沈砚是藏书阁修撰" },
        { segmentId: "01900000-0000-7000-8000-000000000032", text: "沈砚自称「在下」" },
      ],
    });
    const preview = previewGlobalRename(inputs);
    expect(preview.items.filter((item) => item.targetKind === "ai-context-segment")).toHaveLength(2);
    expect(preview.totalOccurrences).toBe(11);

    const transaction = buildGlobalRenameSingleTransaction(
      inputs,
      UNDO_GROUP_ID,
      "01900000-0000-7000-8000-000000000098",
    );
    expect(transaction.isSingleTransaction).toBe(true);
    expect(transaction.documentWrites).toHaveLength(preview.items.length);
    expect(transaction.undoPlan.isSingleTransaction).toBe(true);
    expect(transaction.undoPlan.fieldReverts).toHaveLength(preview.items.length);
    expect(transaction.undoPlan.totalOccurrences).toBe(preview.totalOccurrences);
    expect(transaction.undoPlan.undoMarker.eventLogUndoGroupId).toBe(
      "01900000-0000-7000-8000-000000000098",
    );

    const sceneWrite = transaction.documentWrites.find(
      (write) => write.targetKind === "manuscript-scene",
    );
    expect(sceneWrite?.afterText).toBe("沈墨推开藏书阁的门。林清望向沈墨，低声喊了声「沈墨」。");
    expect(sceneWrite?.utf16Offsets).toEqual([0, 14, 23]);
    const aiContextReverts = transaction.undoPlan.fieldReverts.filter(
      (revert) => revert.targetKind === "ai-context-segment",
    );
    expect(aiContextReverts.map((revert) => revert.restoredText)).toEqual([
      "沈砚是藏书阁修撰",
      "沈砚自称「在下」",
    ]);
  });

  it("AI 上下文片段在代理对文本上保持 UTF-16 偏移与撤销一致", () => {
    const inputs = createInputs({
      aiContextSegments: [
        { segmentId: "01900000-0000-7000-8000-000000000033", text: "🎐沈砚𠮷与沈砚对话" },
      ],
    });
    const transaction = buildGlobalRenameSingleTransaction(
      inputs,
      UNDO_GROUP_ID,
      "01900000-0000-7000-8000-000000000098",
    );
    const aiContextWrite = transaction.documentWrites.find(
      (write) => write.targetKind === "ai-context-segment",
    );
    expect(aiContextWrite?.utf16Offsets).toEqual([2, 7]);
    const aiContextRevert = transaction.undoPlan.fieldReverts.find(
      (revert) => revert.targetKind === "ai-context-segment",
    );
    expect(aiContextRevert?.beforeUtf16Offsets).toEqual([2, 7]);
    expect(aiContextRevert?.restoredText).toBe("🎐沈砚𠮷与沈砚对话");
  });
});
