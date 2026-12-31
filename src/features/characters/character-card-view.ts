import {
  detectStateEventContradictions,
  type StateContradiction,
  type StateEvent,
} from "../../core/character/state-event-stream";
import type {
  AliasEntry,
  CharacterCard,
  CharacterImportance,
  VoiceSample,
} from "../../core/character/character-card";

export const MIN_POSITIVE_VOICE_SAMPLES = 3;
export const MAX_POSITIVE_VOICE_SAMPLES = 10;

export const IMPORTANCE_LABELS: Readonly<Record<CharacterImportance, string>> = {
  protagonist: "主角",
  major: "主要角色",
  supporting: "配角",
  minor: "次要角色",
  background: "背景角色",
};

export const IMPORTANCE_ORDER: readonly CharacterImportance[] = [
  "protagonist",
  "major",
  "supporting",
  "minor",
  "background",
];

export const ALIAS_TYPE_LABELS: Readonly<Record<AliasEntry["type"], string>> = {
  nickname: "昵称",
  formal: "正式称呼",
  title: "职衔",
  codeName: "代号",
  childhood: "幼名",
  penName: "笔名",
  translation: "译名",
  derogatory: "贬称",
  other: "其他",
};

export const VOICE_EMOTION_LABELS: Readonly<Record<VoiceSample["emotion"], string>> = {
  neutral: "中性",
  calm: "平静",
  angry: "愤怒",
  fearful: "畏惧",
  sad: "悲伤",
  joyful: "欣喜",
  sarcastic: "讥讽",
  tense: "紧张",
  affectionate: "亲昵",
  other: "其他",
};

export const STATE_EVENT_TYPE_LABELS: Readonly<Record<StateEvent["type"], string>> = {
  injury: "伤情",
  death: "死亡",
  location: "位置",
  possession: "持有物",
  identity: "身份",
  faction: "阵营",
  relation: "关系",
  intel: "情报",
};

export const STATE_EVENT_TYPE_ORDER: readonly StateEvent["type"][] = [
  "injury",
  "death",
  "location",
  "possession",
  "identity",
  "faction",
  "relation",
  "intel",
];

export interface AliasConflict {
  readonly aliasId: string;
  readonly aliasText: string;
  readonly conflictsWithCanonicalName: boolean;
  readonly conflictingAliasIds: readonly string[];
  readonly reason: string;
}

export interface VoiceSampleReadiness {
  readonly positiveCount: number;
  readonly negativeCount: number;
  readonly missingPositiveCount: number;
  readonly isSufficient: boolean;
  readonly message: string | null;
}

export interface CardCompletion {
  readonly completedSections: number;
  readonly totalSections: number;
  readonly percent: number;
  readonly missingSections: readonly string[];
}

export interface CharacterSearchOptions {
  readonly query?: string;
  readonly importance?: CharacterImportance | "all";
}

export function matchesCharacterSearch(
  card: CharacterCard,
  query: string,
): boolean {
  const normalizedQuery = query.trim();
  if (normalizedQuery.length === 0) {
    return true;
  }
  const searchableTexts = [
    card.canonicalName,
    card.displayName,
    card.reading,
    ...card.aliasTable.map((alias) => alias.text),
  ];
  return searchableTexts.some((text) => text.toLowerCase().includes(normalizedQuery.toLowerCase()));
}

export function filterCharacterCards(
  cards: readonly CharacterCard[],
  options: CharacterSearchOptions,
): CharacterCard[] {
  const importanceFilter = options.importance ?? "all";
  const query = options.query ?? "";
  return cards.filter(
    (card) =>
      (importanceFilter === "all" || card.identityLayer.importance === importanceFilter) &&
      matchesCharacterSearch(card, query),
  );
}

export function findAliasConflicts(
  canonicalName: string,
  aliasTable: readonly AliasEntry[],
): AliasConflict[] {
  const seenTexts = new Map<string, string[]>();
  const conflicts: AliasConflict[] = [];

  for (const alias of aliasTable) {
    const conflictingAliasIds = seenTexts.get(alias.text) ?? [];
    const conflictsWithCanonicalName = alias.text === canonicalName;
    if (conflictsWithCanonicalName || conflictingAliasIds.length > 0) {
      const reason = conflictsWithCanonicalName
        ? "别名与规范名重复"
        : "别名与称谓表中的其他别名重复";
      conflicts.push({
        aliasId: alias.id,
        aliasText: alias.text,
        conflictsWithCanonicalName,
        conflictingAliasIds,
        reason,
      });
    }
    seenTexts.set(alias.text, [...conflictingAliasIds, alias.id]);
  }
  return conflicts;
}

export function evaluateVoiceSampleReadiness(
  library: CharacterCard["voiceSampleLibrary"],
): VoiceSampleReadiness {
  const positiveCount = library.positiveSamples.length;
  const negativeCount = library.negativeSamples.length;
  const missingPositiveCount = Math.max(0, MIN_POSITIVE_VOICE_SAMPLES - positiveCount);
  const isSufficient = positiveCount >= MIN_POSITIVE_VOICE_SAMPLES;
  const overLimit = positiveCount > MAX_POSITIVE_VOICE_SAMPLES;

  let message: string | null = null;
  if (missingPositiveCount > 0) {
    message = `台词样本不足：正例需 ${MIN_POSITIVE_VOICE_SAMPLES}–${MAX_POSITIVE_VOICE_SAMPLES} 句，当前 ${positiveCount} 句，还缺 ${missingPositiveCount} 句`;
  } else if (overLimit) {
    message = `正例台词样本超过 ${MAX_POSITIVE_VOICE_SAMPLES} 句上限，当前 ${positiveCount} 句`;
  } else if (negativeCount === 0) {
    message = "暂无反例台词样本，建议补充以约束口吻边界";
  }

  return {
    positiveCount,
    negativeCount,
    missingPositiveCount,
    isSufficient,
    message,
  };
}

export function sortStateEventsByNarrativeOrder(
  events: readonly StateEvent[],
): StateEvent[] {
  return [...events].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.id.localeCompare(right.id)
      : left.narrativeOrder - right.narrativeOrder,
  );
}

export function groupStateEventsByNarrativeOrder(
  events: readonly StateEvent[],
): { narrativeOrder: number; events: StateEvent[] }[] {
  const orderedEvents = sortStateEventsByNarrativeOrder(events);
  const groups: { narrativeOrder: number; events: StateEvent[] }[] = [];
  for (const stateEvent of orderedEvents) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup !== undefined && lastGroup.narrativeOrder === stateEvent.narrativeOrder) {
      lastGroup.events.push(stateEvent);
    } else {
      groups.push({ narrativeOrder: stateEvent.narrativeOrder, events: [stateEvent] });
    }
  }
  return groups;
}

export function collectEventContradictions(
  events: readonly StateEvent[],
): Map<string, StateContradiction[]> {
  const byEventId = new Map<string, StateContradiction[]>();
  for (const contradiction of detectStateEventContradictions(events)) {
    const related = byEventId.get(contradiction.eventId) ?? [];
    related.push(contradiction);
    byEventId.set(contradiction.eventId, related);
    if (contradiction.conflictingEventId !== null) {
      const counterpart = byEventId.get(contradiction.conflictingEventId) ?? [];
      counterpart.push(contradiction);
      byEventId.set(contradiction.conflictingEventId, counterpart);
    }
  }
  return byEventId;
}

export function describeStateEvent(event: StateEvent): string {
  const payload = event.payload;
  switch (payload.kind) {
    case "injury":
      return payload.state.severity === "unharmed"
        ? "伤情清除"
        : `伤情：${payload.state.description || payload.state.severity}`;
    case "death":
      return payload.state === "dead" ? "死亡" : "复生";
    case "location":
      return `位置：${payload.locationName || "未命名地点"}`;
    case "possession":
      return payload.acquired
        ? `获得持有物：${payload.itemName || payload.itemId}`
        : `失去持有物：${payload.itemName || payload.itemId}`;
    case "identity":
      return `身份 ${payload.field}：${payload.value}`;
    case "faction":
      return `阵营：${payload.factionName || "无"}`;
    case "relation":
      return `关系：信任度 ${payload.state.trustLevel}，${payload.state.trueAttitude || "态度未填写"}`;
    case "intel":
      return `情报（${{ learned: "得知", forgotten: "遗忘", mistaken: "误以为", corrected: "更正" }[payload.stance]}）：${payload.fact}`;
  }
}

export function computeCardCompletion(card: CharacterCard): CardCompletion {
  const sections: readonly { label: string; isComplete: boolean }[] = [
    { label: "身份层", isComplete: card.canonicalName.trim().length > 0 },
    {
      label: "心理层",
      isComplete:
        card.psychologyLayer.coreDesire.trim().length > 0 ||
        card.psychologyLayer.fear.trim().length > 0 ||
        card.psychologyLayer.valuePriorities.length > 0,
    },
    {
      label: "行为层",
      isComplete:
        card.behaviorLayer.knowledgeBoundary.knows.length > 0 ||
        card.behaviorLayer.knowledgeBoundary.doesNotKnow.length > 0 ||
        card.behaviorLayer.knowledgeBoundary.mistakenlyBelieves.length > 0 ||
        card.behaviorLayer.verbalTics.length > 0 ||
        card.behaviorLayer.habitualActions.length > 0,
    },
    {
      label: "台词样本库",
      isComplete: card.voiceSampleLibrary.positiveSamples.length >= MIN_POSITIVE_VOICE_SAMPLES,
    },
    { label: "关系层", isComplete: card.relationLayer.length > 0 },
    {
      label: "角色内称呼词典",
      isComplete:
        card.addressDictionary.selfAddresses.length > 0 ||
        card.addressDictionary.addresseeAddresses.length > 0,
    },
    { label: "自由笔记", isComplete: card.freeNotes.text.trim().length > 0 },
  ];

  const completedSections = sections.filter((section) => section.isComplete).length;
  return {
    completedSections,
    totalSections: sections.length,
    percent: Math.round((completedSections / sections.length) * 100),
    missingSections: sections.filter((section) => !section.isComplete).map((section) => section.label),
  };
}
