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
