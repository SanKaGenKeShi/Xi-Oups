import { v7 as uuidv7 } from "uuid";
import {
  applyRenameToCharacterCard,
  assertNoAliasConflict,
  buildGlobalRenamePlan,
  previewGlobalRename,
  type GlobalRenameImpactPreview,
  type GlobalRenameInputs,
  type GlobalRenamePlan,
  type RenameCardInput,
  type RenameOutlineInput,
  type RenameRelationInput,
  type RenameSceneInput,
  type RenameTagInput,
  type RenameTargetKind,
} from "../../core/character/global-rename";
import type { CharacterCard } from "../../core/character/character-card";

export interface GlobalRenameTransactionInputs {
  /** 改名目标角色卡；预览与计划只读取其数据，不触发写盘。 */
  readonly card: CharacterCard;
  readonly allCards: readonly CharacterCard[];
  readonly newName: string;
  readonly scenes: readonly RenameSceneInput[];
  readonly outlineCards: readonly RenameOutlineInput[];
  readonly relations: readonly RenameRelationInput[];
  readonly tags: readonly RenameTagInput[];
  readonly retiredOldNameToAlias?: boolean;
  readonly snapshotLabel?: string;
}

export interface GlobalRenameTextPair {
  readonly targetKind: RenameTargetKind;
  readonly targetId: string;
  readonly fieldPath: string;
  readonly beforeText: string;
  readonly afterText: string;
  readonly occurrenceCount: number;
  readonly utf16Offsets: readonly number[];
}

export interface GlobalRenameTransaction {
  readonly preview: GlobalRenameImpactPreview;
  readonly plan: GlobalRenamePlan;
  readonly textPairs: readonly GlobalRenameTextPair[];
  readonly renamedCard: CharacterCard;
  readonly retiredOldNameAliasText: string | null;
  readonly snapshotLabel: string;
  readonly undoMarker: GlobalRenamePlan["undoMarker"];
}

export type GlobalRenameTransactionResult =
  | { readonly ok: true; readonly transaction: GlobalRenameTransaction }
  | { readonly ok: false; readonly reason: string };

function toRenameCardInputs(allCards: readonly CharacterCard[]): RenameCardInput[] {
  return allCards.map((card) => ({
    cardId: card.id,
    canonicalName: card.canonicalName,
    displayName: card.displayName,
    aliasTable: card.aliasTable,
  }));
}

function buildOriginalTextLookup(
  inputs: GlobalRenameInputs,
): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const scene of inputs.scenes) {
    lookup.set(`manuscript-scene:${scene.sceneId}:bodyText`, scene.text);
  }
  for (const outlineCard of inputs.outlineCards) {
    lookup.set(`outline-card:${outlineCard.cardId}:summary`, outlineCard.text);
  }
  for (const card of inputs.cards) {
    lookup.set(`character-card:${card.cardId}:canonicalName`, card.canonicalName);
    lookup.set(`character-card:${card.cardId}:displayName`, card.displayName);
    if (Array.isArray(card.aliasTable)) {
      for (const [index, alias] of card.aliasTable.entries()) {
        if (
          alias !== null &&
          typeof alias === "object" &&
          "id" in alias &&
          "text" in alias &&
          typeof alias.id === "string" &&
          typeof alias.text === "string"
        ) {
          lookup.set(`alias-table:${alias.id}:aliasTable[${index}].text`, alias.text);
        }
      }
    }
  }
  for (const relation of inputs.relations) {
    lookup.set(`character-relation:${relation.relationId}:publicAttitude`, relation.publicAttitude);
    lookup.set(`character-relation:${relation.relationId}:trueAttitude`, relation.trueAttitude);
  }
  for (const tag of inputs.tags) {
    lookup.set(`tag:${tag.tagId}:label`, tag.label);
  }
  return lookup;
}

function buildTextPairs(
  preview: GlobalRenameImpactPreview,
  originalTextLookup: Map<string, string>,
): GlobalRenameTextPair[] {
  return preview.items.map((item) => {
    const beforeText = originalTextLookup.get(
      `${item.targetKind}:${item.targetId}:${item.fieldPath}`,
    );
    if (beforeText === undefined) {
      return {
        targetKind: item.targetKind,
        targetId: item.targetId,
        fieldPath: item.fieldPath,
        beforeText: item.matchedText,
        afterText: preview.newName,
        occurrenceCount: item.occurrenceCount,
        utf16Offsets: [...item.utf16Offsets],
      };
    }
    return {
      targetKind: item.targetKind,
      targetId: item.targetId,
      fieldPath: item.fieldPath,
      beforeText,
      afterText: beforeText.replaceAll(preview.oldName, preview.newName),
      occurrenceCount: item.occurrenceCount,
      utf16Offsets: [...item.utf16Offsets],
    };
  });
}

/**
 * 改名预览与单事务计划只生成可撤销描述；真源写盘、快照落盘与事件日志追加由主进程事务执行。
 */
export function prepareGlobalRenameTransaction(
  inputs: GlobalRenameTransactionInputs,
  undoGroupId: string = uuidv7(),
): GlobalRenameTransactionResult {
  const newName = inputs.newName.trim();
  const oldName = inputs.card.canonicalName;
  if (newName.length === 0) {
    return { ok: false, reason: "新规范名不能为空" };
  }
  if (newName === oldName) {
    return { ok: false, reason: "新规范名与当前规范名相同" };
  }
  if (!inputs.allCards.some((candidate) => candidate.id === inputs.card.id)) {
    return { ok: false, reason: "目标角色卡不在当前作品的角色列表中" };
  }

  const renameInputs: GlobalRenameInputs = {
    characterId: inputs.card.id,
    oldName,
    newName,
    versionBefore: inputs.card.version,
    scenes: inputs.scenes,
    outlineCards: inputs.outlineCards,
    cards: toRenameCardInputs(inputs.allCards),
    relations: inputs.relations,
    tags: inputs.tags,
    retiredOldNameToAlias: inputs.retiredOldNameToAlias ?? true,
  };

  try {
    assertNoAliasConflict(renameInputs.cards, inputs.card.id, newName);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "新规范名存在冲突" };
  }

  const snapshotLabel =
    inputs.snapshotLabel?.trim() || `全局改名：${oldName} → ${newName}`;
  const preview = previewGlobalRename(renameInputs);
  const plan = buildGlobalRenamePlan(renameInputs, undoGroupId, snapshotLabel);
  const textPairs = buildTextPairs(preview, buildOriginalTextLookup(renameInputs));
  const renamedCard = applyRenameToCharacterCard(inputs.card, plan);

  return {
    ok: true,
    transaction: {
      preview,
      plan,
      textPairs,
      renamedCard,
      retiredOldNameAliasText: plan.retiredOldNameToAlias ? oldName : null,
      snapshotLabel,
      undoMarker: plan.undoMarker,
    },
  };
}
