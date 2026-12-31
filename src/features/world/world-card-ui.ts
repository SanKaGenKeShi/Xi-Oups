import { FactionCardSchema, type FactionCard, type FactionStance } from "../../core/world/faction-card";
import {
  LocationCardSchema,
  type LocationAccessibilityLevel,
  type LocationCard,
  type LocationType,
} from "../../core/world/location-card";
import type { WorldRule, WorldRuleCategory, WorldRuleVisibilityLevel } from "../../core/world/world-rules";

export interface LocationCardDraft {
  readonly canonicalName: string;
  readonly aliases: string;
  readonly locationType: LocationType;
  readonly geography: string;
  readonly appearance: string;
  readonly moodWords: string;
  readonly socialRules: string;
  readonly accessibilityLevel: LocationAccessibilityLevel;
  readonly accessibilityConditions: string;
  readonly accessibilityRoutes: string;
  readonly freeNotes: string;
}

export interface FactionCardDraft {
  readonly fullName: string;
  readonly shortName: string;
  readonly purpose: string;
  readonly resources: string;
  readonly weaknesses: string;
  readonly regions: string;
}

export const LOCATION_TYPE_LABELS: Readonly<Record<LocationType, string>> = {
  residence: "居所",
  publicVenue: "公共场所",
  commercial: "商铺",
  wilderness: "荒野",
  sacred: "禁地",
  underground: "地下场所",
  fortified: "据点",
  other: "其他",
};

export const LOCATION_TYPE_ORDER: readonly LocationType[] = [
  "residence",
  "publicVenue",
  "commercial",
  "wilderness",
  "sacred",
  "underground",
  "fortified",
  "other",
];

export const ACCESSIBILITY_LABELS: Readonly<Record<LocationAccessibilityLevel, string>> = {
  open: "自由出入",
  conditional: "附条件可达",
  restricted: "严格受限",
  sealed: "封闭不可达",
};

export const ACCESSIBILITY_ORDER: readonly LocationAccessibilityLevel[] = [
  "open",
  "conditional",
  "restricted",
  "sealed",
];

export const FACTION_STANCE_LABELS: Readonly<Record<FactionStance, string>> = {
  ally: "盟友",
  hostile: "敌对",
  rival: "竞争",
  neutral: "中立",
  vassal: "附庸",
  overlord: "宗主",
};

export const FACTION_STANCE_ORDER: readonly FactionStance[] = [
  "ally",
  "hostile",
  "rival",
  "neutral",
  "vassal",
  "overlord",
];

export const RULE_CATEGORY_LABELS: Readonly<Record<WorldRuleCategory, string>> = {
  hardRule: "硬规则",
  costAndLimit: "代价与限制",
  taboo: "禁忌",
  other: "其他",
};

export const RULE_CATEGORY_ORDER: readonly WorldRuleCategory[] = [
  "hardRule",
  "costAndLimit",
  "taboo",
  "other",
];

export const RULE_VISIBILITY_LABELS: Readonly<Record<WorldRuleVisibilityLevel, string>> = {
  all_known: "全员已知",
  few_known: "少数人知",
  author_only: "作者知",
};

export const RULE_VISIBILITY_ORDER: readonly WorldRuleVisibilityLevel[] = [
  "all_known",
  "few_known",
  "author_only",
];

export interface LocationFilterOptions {
  readonly query?: string;
  readonly locationType?: LocationType | "all";
}

export interface FactionFilterOptions {
  readonly query?: string;
}

export function matchesLocationSearch(card: LocationCard, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return true;
  }
  const searchableTexts = [
    card.canonicalName,
    ...card.aliases,
    card.geography,
    ...card.moodWords,
  ];
  return searchableTexts.some((text) => text.toLowerCase().includes(normalizedQuery));
}

export function filterLocationCards(
  cards: readonly LocationCard[],
  options: LocationFilterOptions,
): LocationCard[] {
  const locationType = options.locationType ?? "all";
  const query = options.query ?? "";
  return cards.filter(
    (card) =>
      (locationType === "all" || card.locationType === locationType) &&
      matchesLocationSearch(card, query),
  );
}

export function findLocationAliasConflicts(card: LocationCard): string[] {
  const conflicts: string[] = [];
  const seenTexts = new Set<string>([card.canonicalName]);
  for (const alias of card.aliases) {
    if (seenTexts.has(alias) && !conflicts.includes(alias)) {
      conflicts.push(alias);
    }
    seenTexts.add(alias);
  }
  return conflicts;
}

export function collectLocationSensoryDetails(card: LocationCard): string[] {
  const details = [
    ["视觉", card.sensoryDetails.sight],
    ["听觉", card.sensoryDetails.sound],
    ["嗅觉", card.sensoryDetails.smell],
    ["触觉", card.sensoryDetails.touch],
    ["味觉", card.sensoryDetails.taste],
  ] as const;
  return details
    .filter(([, text]) => text.trim().length > 0)
    .map(([sense, text]) => `${sense}：${text.trim()}`);
}

export function matchesFactionSearch(card: FactionCard, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return true;
  }
  const searchableTexts = [card.fullName, card.shortName, card.purpose, ...card.regions];
  return searchableTexts.some((text) => text.toLowerCase().includes(normalizedQuery));
}

export function filterFactionCards(
  cards: readonly FactionCard[],
  options: FactionFilterOptions,
): FactionCard[] {
  return cards.filter((card) => matchesFactionSearch(card, options.query ?? ""));
}

export function describeFactionRelation(
  relation: FactionCard["relations"][number],
  targetName: string | undefined,
): string {
  const label = FACTION_STANCE_LABELS[relation.stance];
  const displayTarget = targetName ?? relation.targetFactionId;
  const trueStance = relation.trueStance.trim();
  return trueStance.length > 0 ? `${displayTarget} · ${label}（${trueStance}）` : `${displayTarget} · ${label}`;
}

export function findFactionRelationConflicts(card: FactionCard): string[] {
  const seenTargets = new Set<string>();
  const conflictingIds: string[] = [];
  for (const relation of card.relations) {
    if (seenTargets.has(relation.targetFactionId)) {
      conflictingIds.push(relation.targetFactionId);
    }
    seenTargets.add(relation.targetFactionId);
  }
  return conflictingIds;
}

export function describeWorldRule(rule: WorldRule): string {
  return `${RULE_CATEGORY_LABELS[rule.category]} · ${RULE_VISIBILITY_LABELS[rule.visibility]}：${rule.ruleText}`;
}

export function parseCommaSeparatedList(text: string): string[] {
  return text
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function joinStringList(items: readonly string[]): string {
  return items.join("、");
}

export function parseLocationDraft(
  card: LocationCard,
  draft: LocationCardDraft,
): LocationCard | null {
  const parsed = LocationCardSchema.safeParse({
    ...card,
    canonicalName: draft.canonicalName,
    aliases: parseCommaSeparatedList(draft.aliases),
    locationType: draft.locationType,
    geography: draft.geography,
    appearance: draft.appearance,
    moodWords: parseCommaSeparatedList(draft.moodWords),
    socialRules: parseCommaSeparatedList(draft.socialRules),
    accessibility: {
      ...card.accessibility,
      level: draft.accessibilityLevel,
      conditions: draft.accessibilityConditions,
      routes: parseCommaSeparatedList(draft.accessibilityRoutes),
    },
    freeNotes: draft.freeNotes,
    version: card.version + 1,
  });
  return parsed.success ? parsed.data : null;
}

export function parseFactionDraft(
  card: FactionCard,
  draft: FactionCardDraft,
): FactionCard | null {
  const parsed = FactionCardSchema.safeParse({
    ...card,
    fullName: draft.fullName,
    shortName: draft.shortName,
    purpose: draft.purpose,
    resources: parseCommaSeparatedList(draft.resources),
    weaknesses: parseCommaSeparatedList(draft.weaknesses),
    regions: parseCommaSeparatedList(draft.regions),
    version: card.version + 1,
  });
  return parsed.success ? parsed.data : null;
}

export function createLocationDraft(card: LocationCard): LocationCardDraft {
  return {
    canonicalName: card.canonicalName,
    aliases: joinStringList(card.aliases),
    locationType: card.locationType,
    geography: card.geography,
    appearance: card.appearance,
    moodWords: joinStringList(card.moodWords),
    socialRules: joinStringList(card.socialRules),
    accessibilityLevel: card.accessibility.level,
    accessibilityConditions: card.accessibility.conditions,
    accessibilityRoutes: joinStringList(card.accessibility.routes),
    freeNotes: card.freeNotes,
  };
}

export function createFactionDraft(card: FactionCard): FactionCardDraft {
  return {
    fullName: card.fullName,
    shortName: card.shortName,
    purpose: card.purpose,
    resources: joinStringList(card.resources),
    weaknesses: joinStringList(card.weaknesses),
    regions: joinStringList(card.regions),
  };
}


