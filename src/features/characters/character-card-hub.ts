import { v7 as uuidv7 } from "uuid";
import type { CharacterCard } from "../../core/character/character-card";
import { MoodBoardColorSchema, MoodBoardImageReferenceSchema } from "../../core/character/free-notes";
import { evaluateVoiceSampleReadiness, type VoiceSampleReadiness } from "./character-card-view";

export const CHARACTER_TEMPLATE_KINDS = [
  "protagonist",
  "mentor",
  "antagonist",
  "double-agent",
  "ensemble",
] as const;

export type CharacterTemplateKind = (typeof CHARACTER_TEMPLATE_KINDS)[number];

export const CHARACTER_TEMPLATE_LABELS: Readonly<Record<CharacterTemplateKind, string>> = {
  protagonist: "主角",
  mentor: "导师",
  antagonist: "反派",
  "double-agent": "双面间谍",
  ensemble: "群像",
};

export interface CharacterTemplatePreset {
  readonly kind: CharacterTemplateKind;
  readonly label: string;
  readonly description: string;
  readonly suggestedImportance: CharacterCard["identityLayer"]["importance"];
  readonly moodWords: readonly string[];
  readonly colorPalette: readonly string[];
}

export const CHARACTER_TEMPLATE_PRESETS: readonly CharacterTemplatePreset[] = [
  {
    kind: "protagonist",
    label: CHARACTER_TEMPLATE_LABELS.protagonist,
    description: "推动主线的核心视角人物，优先补齐动机与成长弧",
    suggestedImportance: "protagonist",
    moodWords: ["执念", "成长"],
    colorPalette: ["#2F6F63", "#C9A227"],
  },
  {
    kind: "mentor",
    label: CHARACTER_TEMPLATE_LABELS.mentor,
    description: "提供信息、资源或价值参照，常与主角形成对照",
    suggestedImportance: "supporting",
    moodWords: ["沉稳", "克制"],
    colorPalette: ["#4A5D6E", "#D9D2C5"],
  },
  {
    kind: "antagonist",
    label: CHARACTER_TEMPLATE_LABELS.antagonist,
    description: "制造阻力与价值冲突，目标需与主角不可兼容",
    suggestedImportance: "major",
    moodWords: ["压迫", "暗涌"],
    colorPalette: ["#8C2D2D", "#2B2B2B"],
  },
  {
    kind: "double-agent",
    label: CHARACTER_TEMPLATE_LABELS["double-agent"],
    description: "公开立场与真实立场分裂，适合在关系层记录反差",
    suggestedImportance: "supporting",
    moodWords: ["暧昧", "试探"],
    colorPalette: ["#5E4B7A", "#9A8C98"],
  },
  {
    kind: "ensemble",
    label: CHARACTER_TEMPLATE_LABELS.ensemble,
    description: "群像中的并列角色，先以轻量身份层占位再按出场补全",
    suggestedImportance: "minor",
    moodWords: ["群像", "日常"],
    colorPalette: ["#6B7A5E", "#B7A99A"],
  },
];

export const CHARACTER_TEMPLATE_PRESET_BY_KIND: Readonly<
  Record<CharacterTemplateKind, CharacterTemplatePreset>
> = Object.fromEntries(
  CHARACTER_TEMPLATE_PRESETS.map((preset) => [preset.kind, preset]),
) as Readonly<Record<CharacterTemplateKind, CharacterTemplatePreset>>;

/** 派生只复制可继承的设定层，身份标识与关系层必须由新卡独立拥有。 */
export function buildDerivedCharacterCard(
  sourceCard: CharacterCard,
  displayName: string,
  createId: () => string,
): CharacterCard {
  const trimmedName = displayName.trim() || `${sourceCard.canonicalName}·衍生`;
  return {
    ...sourceCard,
    id: createId(),
    version: 1,
    canonicalName: trimmedName,
    displayName: trimmedName,
    aliasTable: [],
    relationLayer: [],
    freeNotes: {
      ...sourceCard.freeNotes,
      text: `派生自「${sourceCard.canonicalName}」`,
    },
  };
}

export interface GlobalRenameDraftState {
  readonly isOpen: boolean;
  readonly proposedName: string;
  readonly includeOldNameAsAlias: boolean;
  readonly confirmationText: string;
}

export const INITIAL_GLOBAL_RENAME_DRAFT: GlobalRenameDraftState = {
  isOpen: false,
  proposedName: "",
  includeOldNameAsAlias: true,
  confirmationText: "",
};

/** 改名影响只由传入的正文/大纲/标签上下文计算，界面不读取真源。 */
export function countGlobalRenameOccurrences(
  oldName: string,
  texts: readonly string[],
): number {
  if (oldName.length === 0) {
    return 0;
  }
  return texts.reduce((total, text) => {
    let occurrenceCount = 0;
    let searchStart = 0;
    while (searchStart <= text.length - oldName.length) {
      const foundOffset = text.indexOf(oldName, searchStart);
      if (foundOffset === -1) {
        break;
      }
      occurrenceCount += 1;
      searchStart = foundOffset + oldName.length;
    }
    return total + occurrenceCount;
  }, 0);
}

export function validateGlobalRenameRequest(
  card: CharacterCard,
  allCards: readonly CharacterCard[],
  proposedName: string,
): string | null {
  const trimmedName = proposedName.trim();
  if (trimmedName.length === 0) {
    return "请输入新的规范名";
  }
  if (trimmedName === card.canonicalName) {
    return "新规范名与当前规范名相同";
  }
  const conflictingCard = allCards.find(
    (candidate) =>
      candidate.id !== card.id &&
      (candidate.canonicalName === trimmedName ||
        candidate.aliasTable.some((alias) => alias.text === trimmedName)),
  );
  if (conflictingCard !== undefined) {
    return `新规范名与「${conflictingCard.canonicalName}」的规范名或别名与称谓表冲突`;
  }
  if (card.aliasTable.some((alias) => alias.text === trimmedName)) {
    return "新规范名与当前角色的别名与称谓表冲突";
  }
  return null;
}

export function createGlobalRenamePlanFromCards(
  card: CharacterCard,
  proposedName: string,
  texts: readonly string[],
  retiredOldNameToAlias: boolean,
): {
  readonly planId: string;
  readonly characterId: string;
  readonly oldName: string;
  readonly newName: string;
  readonly versionBefore: number;
  readonly versionAfter: number;
  readonly totalOccurrences: number;
  readonly retiredOldNameToAlias: boolean;
  readonly isSingleTransaction: true;
  readonly isFullyUndoable: true;
  readonly snapshotLabel: string;
} {
  return {
    planId: uuidv7(),
    characterId: card.id,
    oldName: card.canonicalName,
    newName: proposedName.trim(),
    versionBefore: card.version,
    versionAfter: card.version + 1,
    totalOccurrences: countGlobalRenameOccurrences(card.canonicalName, texts),
    retiredOldNameToAlias,
    isSingleTransaction: true,
    isFullyUndoable: true,
    snapshotLabel: `全局改名：${card.canonicalName} → ${proposedName.trim()}`,
  };
}

export interface VoiceSampleHint {
  readonly kind: "positive-insufficient" | "negative-missing" | "positive-over-limit";
  readonly label: string;
  readonly message: string;
}

/** 正例不足与反例为空分别给出语义徽章，避免把两类缺口混成一条提示。 */
export function collectVoiceSampleHints(readiness: VoiceSampleReadiness): VoiceSampleHint[] {
  const hints: VoiceSampleHint[] = [];
  if (readiness.missingPositiveCount > 0) {
    hints.push({
      kind: "positive-insufficient",
      label: "台词样本不足",
      message: `正例需 3–10 句，当前 ${readiness.positiveCount} 句，还缺 ${readiness.missingPositiveCount} 句`,
    });
  } else if (readiness.positiveCount > 10) {
    hints.push({
      kind: "positive-over-limit",
      label: "正例超出上限",
      message: `正例上限 10 句，当前 ${readiness.positiveCount} 句`,
    });
  }
  if (readiness.negativeCount === 0) {
    hints.push({
      kind: "negative-missing",
      label: "缺少反例",
      message: "反例台词样本为空，建议补充以约束口吻边界",
    });
  }
  return hints;
}

export function getVoiceSampleHints(library: CharacterCard["voiceSampleLibrary"]): VoiceSampleHint[] {
  return collectVoiceSampleHints(evaluateVoiceSampleReadiness(library));
}

/** 情绪板输入与落盘 schema 共用同一校验，避免界面放行 schema 拒绝的路径或颜色。 */
export function isValidReferenceImageUrl(url: string): boolean {
  return MoodBoardImageReferenceSchema.safeParse(url).success;
}

export function isValidColorValue(color: string): boolean {
  return MoodBoardColorSchema.safeParse(color).success;
}

export interface CharacterAppearanceRow {
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly narrativeOrder: number;
  readonly isPointOfView: boolean;
  readonly isPresent: boolean;
  readonly isMentioned: boolean;
  readonly dialogueLineCount: number;
  readonly dialogueCharacterCount: number;
}

export interface CharacterHealthSummary {
  readonly appearanceRows: readonly CharacterAppearanceRow[];
  readonly totalDialogueLineCount: number;
  readonly totalDialogueCharacterCount: number;
  readonly averageDialogueLineLength: number;
  readonly pointOfViewSceneCount: number;
  readonly presenceSceneCount: number;
  readonly missingSections: readonly string[];
  readonly completionPercent: number;
}

export function summarizeCharacterHealth(
  rows: readonly CharacterAppearanceRow[],
  missingSections: readonly string[],
  completionPercent: number,
): CharacterHealthSummary {
  const totalDialogueLineCount = rows.reduce(
    (lineSum, row) => lineSum + row.dialogueLineCount,
    0,
  );
  const totalDialogueCharacterCount = rows.reduce(
    (characterSum, row) => characterSum + row.dialogueCharacterCount,
    0,
  );
  return {
    appearanceRows: [...rows].sort((left, right) => left.narrativeOrder - right.narrativeOrder),
    totalDialogueLineCount,
    totalDialogueCharacterCount,
    averageDialogueLineLength:
      totalDialogueLineCount === 0
        ? 0
        : Math.round((totalDialogueCharacterCount / totalDialogueLineCount) * 10) / 10,
    pointOfViewSceneCount: rows.filter((row) => row.isPointOfView).length,
    presenceSceneCount: rows.filter((row) => row.isPresent).length,
    missingSections,
    completionPercent,
  };
}

