import { describe, expect, it } from "vitest";
import {
  buildGlobalRenamePlan,
  buildGlobalRenameUndoPlan,
  findUtf16Occurrences,
  GlobalRenameUndoPlanSchema,
  invertUtf16Offsets,
  previewGlobalRename,
} from "./global-rename";
import type { GlobalRenameInputs, GlobalRenameTextPair } from "./global-rename";

const CHARACTER_ID = "01900000-0000-7000-8000-000000000001";
const SCENE_ID = "01900000-0000-7000-8000-000000000011";
const OUTLINE_ID = "01900000-0000-7000-8000-000000000012";
const RELATION_ID = "01900000-0000-7000-8000-000000000013";
const TAG_ID = "01900000-0000-7000-8000-000000000014";
const ALIAS_ID = "01900000-0000-7000-8000-000000000021";
const UNDO_GROUP_ID = "01900000-0000-7000-8000-000000000099";

function createInputs(): GlobalRenameInputs {
  return {
    characterId: CHARACTER_ID,
    oldName: "沈砚",
    newName: "沈清",
    versionBefore: 3,
    scenes: [
      {
        sceneId: SCENE_ID,
        text: "沈砚推开门，沈砚看向沈砚留在桌上的信。",
      },
    ],
    outlineCards: [{ cardId: OUTLINE_ID, text: "沈砚在夜雨中找回卷宗" }],
    cards: [
      {
        cardId: CHARACTER_ID,
        canonicalName: "沈砚",
        displayName: "沈砚",
        aliasTable: [
          {
            id: ALIAS_ID,
            text: "沈砚之印",
            type: "title",
          },
        ],
      },
    ],
    relations: [
      {
        relationId: RELATION_ID,
        targetCharacterId: "01900000-0000-7000-8000-000000000002",
        publicAttitude: "沈砚是同僚",
        trueAttitude: "提防沈砚",
      },
    ],
    tags: [{ tagId: TAG_ID, label: "沈砚主线" }],
  };
}

function createTextPairs(inputs: GlobalRenameInputs): GlobalRenameTextPair[] {
  const pairs: GlobalRenameTextPair[] = [];
  for (const scene of inputs.scenes) {
    pairs.push({
      targetKind: "manuscript-scene",
      targetId: scene.sceneId,
      fieldPath: "bodyText",
      beforeText: scene.text,
      afterText: scene.text.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: findUtf16Occurrences(scene.text, inputs.oldName).length,
      utf16Offsets: findUtf16Occurrences(scene.text.replaceAll(inputs.oldName, inputs.newName), inputs.newName),
    });
  }
  for (const outlineCard of inputs.outlineCards) {
    pairs.push({
      targetKind: "outline-card",
      targetId: outlineCard.cardId,
      fieldPath: "summary",
      beforeText: outlineCard.text,
      afterText: outlineCard.text.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: findUtf16Occurrences(outlineCard.text, inputs.oldName).length,
      utf16Offsets: findUtf16Occurrences(outlineCard.text.replaceAll(inputs.oldName, inputs.newName), inputs.newName),
    });
  }
  for (const card of inputs.cards) {
    pairs.push({
      targetKind: "character-card",
      targetId: card.cardId,
      fieldPath: "canonicalName",
      beforeText: card.canonicalName,
      afterText: card.canonicalName.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: 1,
      utf16Offsets: [0],
    });
    pairs.push({
      targetKind: "character-card",
      targetId: card.cardId,
      fieldPath: "displayName",
      beforeText: card.displayName,
      afterText: card.displayName.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: 1,
      utf16Offsets: [0],
    });
    for (const [index, alias] of (card.aliasTable as { id: string; text: string }[]).entries()) {
      pairs.push({
        targetKind: "alias-table",
        targetId: alias.id,
        fieldPath: `aliasTable[${index}].text`,
        beforeText: alias.text,
        afterText: alias.text.replaceAll(inputs.oldName, inputs.newName),
        occurrenceCount: findUtf16Occurrences(alias.text, inputs.oldName).length,
        utf16Offsets: findUtf16Occurrences(alias.text.replaceAll(inputs.oldName, inputs.newName), inputs.newName),
      });
    }
  }
  for (const relation of inputs.relations) {
    pairs.push({
      targetKind: "character-relation",
      targetId: relation.relationId,
      fieldPath: "publicAttitude",
      beforeText: relation.publicAttitude,
      afterText: relation.publicAttitude.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: 1,
      utf16Offsets: [0],
    });
    pairs.push({
      targetKind: "character-relation",
      targetId: relation.relationId,
      fieldPath: "trueAttitude",
      beforeText: relation.trueAttitude,
      afterText: relation.trueAttitude.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: 1,
      utf16Offsets: findUtf16Occurrences(relation.trueAttitude.replaceAll(inputs.oldName, inputs.newName), inputs.newName),
    });
  }
  for (const tag of inputs.tags) {
    pairs.push({
      targetKind: "tag",
      targetId: tag.tagId,
      fieldPath: "label",
      beforeText: tag.label,
      afterText: tag.label.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: 1,
      utf16Offsets: [0],
    });
  }
  return pairs;
}

describe("F2.8 全局改名单事务撤销计划", () => {
  it("从已改名状态反推 2 字中文人名撤销计划，覆盖正文重叠命中与全层回退", () => {
    const inputs = createInputs();
    const plan = buildGlobalRenamePlan(inputs, UNDO_GROUP_ID);
    const textPairs = createTextPairs(inputs);
    const undoPlan = buildGlobalRenameUndoPlan({
      plan,
      textPairs,
      undoPlanId: UNDO_GROUP_ID,
    });

    expect(GlobalRenameUndoPlanSchema.safeParse(undoPlan).success).toBe(true);
    expect(undoPlan.isSingleTransaction).toBe(true);
    expect(undoPlan.isFullyUndoable).toBe(true);
    expect(undoPlan.versionBeforeRename).toBe(3);
    expect(undoPlan.versionAfterRename).toBe(4);
    expect(undoPlan.restoredVersion).toBe(3);
    expect(undoPlan.undoMarker.restoreVersion).toBe(3);
    expect(undoPlan.undoMarker.snapshotLabel).toContain("沈清 → 沈砚");
    expect(undoPlan.retiredOldNameAliasId).toBe(UNDO_GROUP_ID);

    const sceneRevert = undoPlan.fieldReverts.find(
      (revert) => revert.targetKind === "manuscript-scene",
    );
    expect(sceneRevert?.beforeText).toBe("沈砚推开门，沈砚看向沈砚留在桌上的信。");
    expect(sceneRevert?.afterText).toBe("沈清推开门，沈清看向沈清留在桌上的信。");
    expect(sceneRevert?.restoredText).toBe("沈砚推开门，沈砚看向沈砚留在桌上的信。");
    expect(sceneRevert?.afterUtf16Offsets).toEqual([0, 6, 10]);
    expect(sceneRevert?.beforeUtf16Offsets).toEqual([0, 6, 10]);
    expect(sceneRevert?.occurrenceCount).toBe(3);

    const kinds = new Set(undoPlan.fieldReverts.map((revert) => revert.targetKind));
    expect(kinds).toEqual(
      new Set([
        "manuscript-scene",
        "outline-card",
        "character-card",
        "alias-table",
        "character-relation",
        "tag",
      ]),
    );
    const aliasRevert = undoPlan.fieldReverts.find((revert) => revert.targetKind === "alias-table");
    expect(aliasRevert?.restoredText).toBe("沈砚之印");
    expect(undoPlan.totalOccurrences).toBe(previewGlobalRename(inputs).totalOccurrences);
  });

  it("UTF-16 偏移反换在代理对与生僻字混排时按命中序号映射回改名前的偏移", () => {
    const beforeText = "🎐沈砚𠮷沈砚与沈砚对话";
    const afterText = "🎐沈清𠮷沈清与沈清对话";
    const afterOffsets = findUtf16Occurrences(afterText, "沈清");
    expect(afterOffsets).toEqual([2, 6, 9]);
    expect(invertUtf16Offsets(afterText, beforeText, afterOffsets, "沈清", "沈砚")).toEqual([2, 6, 9]);
    expect(afterText.replaceAll("沈清", "沈砚")).toBe(beforeText);
  });

  it("偏移数与命中数不匹配时明确报错，不产出错误撤销计划", () => {
    const inputs = createInputs();
    const plan = buildGlobalRenamePlan(inputs, UNDO_GROUP_ID);
    const textPairs = createTextPairs(inputs).map((pair, index) =>
      index === 0 ? { ...pair, utf16Offsets: [0, 6] } : pair,
    );
    expect(() =>
      buildGlobalRenameUndoPlan({
        plan,
        textPairs,
        undoPlanId: UNDO_GROUP_ID,
      }),
    ).toThrow(/偏移数量/);
  });
});
