import { v7 as uuidv7 } from "uuid";
import type { CharacterCard } from "../../core/character/character-card";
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

export function isValidReferenceImageUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim()) || /^(?:\.{0,2}\/)?[\w\u4e00-\u9fff-]+(?:\/[\w\u4e00-\u9fff.-]+)*$/.test(url.trim());
}

export function isValidColorValue(color: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color.trim());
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

