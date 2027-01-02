import { z } from "zod";
import { AliasTableSchema, CharacterCardSchema } from "./character-card";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const RenameTargetKindSchema = z.enum([
  "manuscript-scene",
  "outline-card",
  "character-card",
  "character-relation",
  "tag",
  "alias-table",
  "ai-context-segment",
]);
export type RenameTargetKind = z.infer<typeof RenameTargetKindSchema>;

export const RenameImpactItemSchema = z.object({
  targetKind: RenameTargetKindSchema,
  targetId: StableIdSchema,
  fieldPath: NonEmptyTextSchema,
  matchedText: NonEmptyTextSchema,
  occurrenceCount: z.number().int().positive(),
  utf16Offsets: z.array(z.number().int().nonnegative()).prefault([]),
});
export type RenameImpactItem = z.infer<typeof RenameImpactItemSchema>;

export const GlobalRenameImpactPreviewSchema = z.object({
  characterId: StableIdSchema,
  oldName: NonEmptyTextSchema,
  newName: NonEmptyTextSchema,
  items: z.array(RenameImpactItemSchema),
  totalOccurrences: z.number().int().nonnegative(),
});
export type GlobalRenameImpactPreview = z.infer<typeof GlobalRenameImpactPreviewSchema>;

export const GlobalRenamePlanSchema = z
  .object({
    planId: StableIdSchema,
    characterId: StableIdSchema,
    oldName: NonEmptyTextSchema,
    newName: NonEmptyTextSchema,
    versionBefore: z.number().int().positive(),
    versionAfter: z.number().int().positive(),
    items: z.array(RenameImpactItemSchema),
    retiredOldNameToAlias: z.boolean(),
    isSingleTransaction: z.literal(true),
    isFullyUndoable: z.literal(true),
    undoMarker: z.object({
      snapshotLabel: NonEmptyTextSchema,
      restoreVersion: z.number().int().positive(),
      eventLogUndoGroupId: StableIdSchema,
    }),
  })
  .refine((plan) => plan.versionAfter > plan.versionBefore, {
    message: "改名计划必须递增角色卡版本号",
    path: ["versionAfter"],
  });
export type GlobalRenamePlan = z.infer<typeof GlobalRenamePlanSchema>;

export interface RenameSceneInput {
  sceneId: string;
  text: string;
}

export interface RenameOutlineInput {
  cardId: string;
  text: string;
}

export interface RenameCardInput {
  cardId: string;
  canonicalName: string;
  displayName: string;
  aliasTable: unknown;
}

export interface RenameRelationInput {
  relationId: string;
  targetCharacterId: string;
  publicAttitude: string;
  trueAttitude: string;
}

export interface RenameTagInput {
  tagId: string;
  label: string;
}

export interface RenameAiContextInput {
  segmentId: string;
  text: string;
}

export interface GlobalRenameInputs {
  characterId: string;
  oldName: string;
  newName: string;
  versionBefore: number;
  scenes: readonly RenameSceneInput[];
  outlineCards: readonly RenameOutlineInput[];
  cards: readonly RenameCardInput[];
  relations: readonly RenameRelationInput[];
  tags: readonly RenameTagInput[];
  aiContextSegments?: readonly RenameAiContextInput[];
  retiredOldNameToAlias?: boolean;
}

export function findUtf16Occurrences(text: string, needle: string): number[] {
  if (needle.length === 0) {
    return [];
  }
  const offsets: number[] = [];
  let searchStart = 0;
  while (searchStart <= text.length - needle.length) {
    const foundOffset = text.indexOf(needle, searchStart);
    if (foundOffset === -1) {
      break;
    }
    offsets.push(foundOffset);
    searchStart = foundOffset + needle.length;
  }
  return offsets;
}

function appendTextImpactItems(
  items: RenameImpactItem[],
  targetKind: RenameTargetKind,
  targetId: string,
  fieldPath: string,
  text: string,
  oldName: string,
): void {
  const offsets = findUtf16Occurrences(text, oldName);
  if (offsets.length > 0) {
    items.push(
      RenameImpactItemSchema.parse({
        targetKind,
        targetId,
        fieldPath,
        matchedText: oldName,
        occurrenceCount: offsets.length,
        utf16Offsets: offsets,
      }),
    );
  }
}

export function previewGlobalRename(inputs: GlobalRenameInputs): GlobalRenameImpactPreview {
  const items: RenameImpactItem[] = [];
  for (const scene of inputs.scenes) {
    appendTextImpactItems(
      items,
      "manuscript-scene",
      scene.sceneId,
      "bodyText",
      scene.text,
      inputs.oldName,
    );
  }
  for (const outlineCard of inputs.outlineCards) {
    appendTextImpactItems(
      items,
      "outline-card",
      outlineCard.cardId,
      "summary",
      outlineCard.text,
      inputs.oldName,
    );
  }
  for (const card of inputs.cards) {
    appendTextImpactItems(
      items,
      "character-card",
      card.cardId,
      "canonicalName",
      card.canonicalName,
      inputs.oldName,
    );
    appendTextImpactItems(
      items,
      "character-card",
      card.cardId,
      "displayName",
      card.displayName,
      inputs.oldName,
    );
    const aliasTable = AliasTableSchema.safeParse(card.aliasTable);
    if (aliasTable.success) {
      for (const [aliasIndex, alias] of aliasTable.data.entries()) {
        appendTextImpactItems(
          items,
          "alias-table",
          alias.id,
          `aliasTable[${aliasIndex}].text`,
          alias.text,
          inputs.oldName,
        );
      }
    }
  }
  for (const relation of inputs.relations) {
    appendTextImpactItems(
      items,
      "character-relation",
      relation.relationId,
      "publicAttitude",
      relation.publicAttitude,
      inputs.oldName,
    );
    appendTextImpactItems(
      items,
      "character-relation",
      relation.relationId,
      "trueAttitude",
      relation.trueAttitude,
      inputs.oldName,
    );
  }
  for (const tag of inputs.tags) {
    appendTextImpactItems(
      items,
      "tag",
      tag.tagId,
      "label",
      tag.label,
      inputs.oldName,
    );
  }
  for (const segment of inputs.aiContextSegments ?? []) {
    appendTextImpactItems(
      items,
      "ai-context-segment",
      segment.segmentId,
      "text",
      segment.text,
      inputs.oldName,
    );
  }

  return GlobalRenameImpactPreviewSchema.parse({
    characterId: inputs.characterId,
    oldName: inputs.oldName,
    newName: inputs.newName,
    items,
    totalOccurrences: items.reduce(
      (occurrenceSum, item) => occurrenceSum + item.occurrenceCount,
      0,
    ),
  });
}

export function assertNoAliasConflict(
  cards: readonly RenameCardInput[],
  characterId: string,
  newName: string,
): void {
  for (const card of cards) {
    if (card.cardId === characterId && card.canonicalName === newName) {
      continue;
    }
    if (card.canonicalName === newName) {
      throw new Error(`新名称「${newName}」与角色卡规范名冲突`);
    }
    const aliasTable = AliasTableSchema.safeParse(card.aliasTable);
    if (aliasTable.success && aliasTable.data.some((alias) => alias.text === newName)) {
      throw new Error(`新名称「${newName}」与别名与称谓表冲突`);
    }
  }
}

export function buildGlobalRenamePlan(
  inputs: GlobalRenameInputs,
  undoGroupId: string,
  snapshotLabel?: string,
): GlobalRenamePlan {
  assertNoAliasConflict(inputs.cards, inputs.characterId, inputs.newName);
  const preview = previewGlobalRename(inputs);
  return GlobalRenamePlanSchema.parse({
    planId: undoGroupId,
    characterId: inputs.characterId,
    oldName: inputs.oldName,
    newName: inputs.newName,
    versionBefore: inputs.versionBefore,
    versionAfter: inputs.versionBefore + 1,
    items: preview.items,
    retiredOldNameToAlias: inputs.retiredOldNameToAlias ?? true,
    isSingleTransaction: true,
    isFullyUndoable: true,
    undoMarker: {
      snapshotLabel: snapshotLabel ?? `全局改名：${inputs.oldName} → ${inputs.newName}`,
      restoreVersion: inputs.versionBefore,
      eventLogUndoGroupId: undoGroupId,
    },
  });
}

export const GlobalRenameTextPairSchema = z.object({
  targetKind: RenameTargetKindSchema,
  targetId: StableIdSchema,
  fieldPath: NonEmptyTextSchema,
  beforeText: z.string(),
  afterText: z.string(),
  occurrenceCount: z.number().int().nonnegative(),
  utf16Offsets: z.array(z.number().int().nonnegative()),
});
export type GlobalRenameTextPair = z.infer<typeof GlobalRenameTextPairSchema>;

export const GlobalRenameFieldRevertSchema = z.object({
  targetKind: RenameTargetKindSchema,
  targetId: StableIdSchema,
  fieldPath: NonEmptyTextSchema,
  beforeText: z.string(),
  afterText: z.string(),
  occurrenceCount: z.number().int().positive(),
  afterUtf16Offsets: z.array(z.number().int().nonnegative()),
  beforeUtf16Offsets: z.array(z.number().int().nonnegative()),
  restoredText: z.string(),
});
export type GlobalRenameFieldRevert = z.infer<typeof GlobalRenameFieldRevertSchema>;

export const GlobalRenameUndoPlanSchema = z
  .object({
    undoPlanId: StableIdSchema,
    characterId: StableIdSchema,
    oldName: NonEmptyTextSchema,
    newName: NonEmptyTextSchema,
    versionBeforeRename: z.number().int().positive(),
    versionAfterRename: z.number().int().positive(),
    restoredVersion: z.number().int().positive(),
    retiredOldNameAliasId: StableIdSchema.nullable(),
    isSingleTransaction: z.literal(true),
    isFullyUndoable: z.literal(true),
    undoMarker: z.object({
      snapshotLabel: NonEmptyTextSchema,
      restoreVersion: z.number().int().positive(),
      eventLogUndoGroupId: StableIdSchema,
    }),
    fieldReverts: z.array(GlobalRenameFieldRevertSchema),
    totalOccurrences: z.number().int().nonnegative(),
  })
  .refine((plan) => plan.restoredVersion === plan.versionBeforeRename, {
    message: "撤销后的角色卡版本必须回到改名前的版本",
    path: ["restoredVersion"],
  });
export type GlobalRenameUndoPlan = z.infer<typeof GlobalRenameUndoPlanSchema>;

export interface GlobalRenameUndoInputs {
  plan: GlobalRenamePlan;
  textPairs: readonly GlobalRenameTextPair[];
  undoPlanId: string;
  snapshotLabel?: string;
}

export function findUtf16OccurrencesWithLengths(
  text: string,
  needle: string,
): { offset: number; length: number }[] {
  if (needle.length === 0) {
    return [];
  }
  const occurrences: { offset: number; length: number }[] = [];
  let searchStart = 0;
  while (searchStart <= text.length - needle.length) {
    const foundOffset = text.indexOf(needle, searchStart);
    if (foundOffset === -1) {
      break;
    }
    occurrences.push({ offset: foundOffset, length: needle.length });
    searchStart = foundOffset + needle.length;
  }
  return occurrences;
}

export function invertUtf16Offsets(
  afterText: string,
  beforeText: string,
  afterOffsets: readonly number[],
  afterName: string,
  beforeName: string,
): number[] {
  const afterOccurrences = findUtf16OccurrencesWithLengths(afterText, afterName);
  const beforeOccurrences = findUtf16OccurrencesWithLengths(beforeText, beforeName);
  if (afterOffsets.length === 0 || afterOccurrences.length === 0 || beforeOccurrences.length === 0) {
    return [];
  }
  return afterOffsets.map((afterOffset) => {
    const matchIndex = afterOccurrences.findIndex((occurrence) => occurrence.offset === afterOffset);
    const occurrence = beforeOccurrences[matchIndex];
    if (occurrence === undefined) {
      throw new Error("改名后的 UTF-16 偏移无法反换到改名前的偏移");
    }
    return occurrence.offset;
  });
}

export function buildGlobalRenameUndoPlan(inputs: GlobalRenameUndoInputs): GlobalRenameUndoPlan {
  const plan = GlobalRenamePlanSchema.parse(inputs.plan);
  const fieldReverts: GlobalRenameFieldRevert[] = [];
  const itemsByKey = new Map<string, z.infer<typeof RenameImpactItemSchema>>();
  for (const item of plan.items) {
    itemsByKey.set(`${item.targetKind}:${item.targetId}:${item.fieldPath}`, item);
  }

  for (const textPair of inputs.textPairs) {
    const pair = GlobalRenameTextPairSchema.parse(textPair);
    const impactItem = itemsByKey.get(`${pair.targetKind}:${pair.targetId}:${pair.fieldPath}`);
    if (impactItem === undefined || pair.afterText === pair.beforeText) {
      continue;
    }
    const afterOffsets =
      pair.utf16Offsets.length > 0
        ? [...pair.utf16Offsets]
        : findUtf16Occurrences(pair.afterText, plan.newName);
    if (afterOffsets.length !== impactItem.occurrenceCount) {
      throw new Error("改名后的 UTF-16 偏移数量与影响范围命中数不一致");
    }
    const beforeOffsets = invertUtf16Offsets(
      pair.afterText,
      pair.beforeText,
      afterOffsets,
      plan.newName,
      plan.oldName,
    );
    const restoredText = pair.afterText.replaceAll(plan.newName, plan.oldName);
    fieldReverts.push(
      GlobalRenameFieldRevertSchema.parse({
        targetKind: pair.targetKind,
        targetId: pair.targetId,
        fieldPath: pair.fieldPath,
        beforeText: pair.beforeText,
        afterText: pair.afterText,
        occurrenceCount: afterOffsets.length,
        afterUtf16Offsets: afterOffsets,
        beforeUtf16Offsets: beforeOffsets,
        restoredText,
      }),
    );
  }

  return GlobalRenameUndoPlanSchema.parse({
    undoPlanId: inputs.undoPlanId,
    characterId: plan.characterId,
    oldName: plan.oldName,
    newName: plan.newName,
    versionBeforeRename: plan.versionBefore,
    versionAfterRename: plan.versionAfter,
    restoredVersion: plan.versionBefore,
    retiredOldNameAliasId: plan.retiredOldNameToAlias ? plan.planId : null,
    isSingleTransaction: true,
    isFullyUndoable: true,
    undoMarker: {
      snapshotLabel: inputs.snapshotLabel?.trim() || `撤销全局改名：${plan.newName} → ${plan.oldName}`,
      restoreVersion: plan.versionBefore,
      eventLogUndoGroupId: inputs.undoPlanId,
    },
    fieldReverts,
    totalOccurrences: fieldReverts.reduce(
      (occurrenceSum, revert) => occurrenceSum + revert.occurrenceCount,
      0,
    ),
  });
}

export interface RenamedCharacterCardResult {
  canonicalName: string;
  displayName: string;
  aliasTable: ReturnType<typeof AliasTableSchema.parse>;
  version: number;
}

export function applyRenameToCharacterCard(
  card: z.infer<typeof CharacterCardSchema>,
  plan: GlobalRenamePlan,
): z.infer<typeof CharacterCardSchema> {
  if (card.id !== plan.characterId || card.version !== plan.versionBefore) {
    throw new Error("角色卡 ID 或版本号与改名计划不匹配");
  }
  const renamedAliasTable = plan.retiredOldNameToAlias
    ? [
        ...card.aliasTable,
        {
          id: plan.planId,
          text: plan.oldName,
          type: "nickname" as const,
        },
      ]
    : card.aliasTable.map((alias) =>
        alias.text === plan.oldName ? { ...alias, text: plan.newName } : alias,
      );
  return CharacterCardSchema.parse({
    ...card,
    canonicalName: card.canonicalName === plan.oldName ? plan.newName : card.canonicalName,
    displayName: card.displayName === plan.oldName ? plan.newName : card.displayName,
    aliasTable: renamedAliasTable,
    version: plan.versionAfter,
  });
}

export interface GlobalRenameSingleTransactionPlan {
  readonly renamePlan: GlobalRenamePlan;
  readonly undoPlan: GlobalRenameUndoPlan;
  readonly snapshotLabel: string;
  readonly documentWrites: readonly GlobalRenameTextPair[];
  readonly isSingleTransaction: true;
}

/**
 * 改名与撤销同属一个可撤销事务：撤销计划在建计划时即锁定，避免事后重新推导时命名或偏移已漂移。
 */
export function buildGlobalRenameSingleTransaction(
  inputs: GlobalRenameInputs,
  undoGroupId: string,
  undoPlanId: string,
  snapshotLabel?: string,
): GlobalRenameSingleTransactionPlan {
  const renamePlan = buildGlobalRenamePlan(inputs, undoGroupId, snapshotLabel);
  const originalTextLookup = new Map<string, string>();
  for (const scene of inputs.scenes) {
    originalTextLookup.set(`manuscript-scene:${scene.sceneId}:bodyText`, scene.text);
  }
  for (const outlineCard of inputs.outlineCards) {
    originalTextLookup.set(`outline-card:${outlineCard.cardId}:summary`, outlineCard.text);
  }
  for (const card of inputs.cards) {
    originalTextLookup.set(`character-card:${card.cardId}:canonicalName`, card.canonicalName);
    originalTextLookup.set(`character-card:${card.cardId}:displayName`, card.displayName);
    const aliasTable = AliasTableSchema.safeParse(card.aliasTable);
    if (aliasTable.success) {
      for (const [aliasIndex, alias] of aliasTable.data.entries()) {
        originalTextLookup.set(
          `alias-table:${alias.id}:aliasTable[${aliasIndex}].text`,
          alias.text,
        );
      }
    }
  }
  for (const relation of inputs.relations) {
    originalTextLookup.set(`character-relation:${relation.relationId}:publicAttitude`, relation.publicAttitude);
    originalTextLookup.set(`character-relation:${relation.relationId}:trueAttitude`, relation.trueAttitude);
  }
  for (const tag of inputs.tags) {
    originalTextLookup.set(`tag:${tag.tagId}:label`, tag.label);
  }
  for (const segment of inputs.aiContextSegments ?? []) {
    originalTextLookup.set(`ai-context-segment:${segment.segmentId}:text`, segment.text);
  }

  const documentWrites: GlobalRenameTextPair[] = renamePlan.items.map((item) => {
    const beforeText = originalTextLookup.get(
      `${item.targetKind}:${item.targetId}:${item.fieldPath}`,
    );
    if (beforeText === undefined) {
      throw new Error(`改名影响项缺少原文：${item.targetKind}:${item.targetId}:${item.fieldPath}`);
    }
    return GlobalRenameTextPairSchema.parse({
      targetKind: item.targetKind,
      targetId: item.targetId,
      fieldPath: item.fieldPath,
      beforeText,
      afterText: beforeText.replaceAll(inputs.oldName, inputs.newName),
      occurrenceCount: item.occurrenceCount,
      utf16Offsets: findUtf16Occurrences(
        beforeText.replaceAll(inputs.oldName, inputs.newName),
        inputs.newName,
      ),
    });
  });

  const undoPlan = buildGlobalRenameUndoPlan({
    plan: renamePlan,
    textPairs: documentWrites,
    undoPlanId,
    snapshotLabel: `撤销全局改名：${inputs.newName} → ${inputs.oldName}`,
  });
  if (undoPlan.fieldReverts.length !== documentWrites.length) {
    throw new Error("撤销计划未覆盖全部改名影响项");
  }

  return {
    renamePlan,
    undoPlan,
    snapshotLabel: renamePlan.undoMarker.snapshotLabel,
    documentWrites,
    isSingleTransaction: true,
  };
}
