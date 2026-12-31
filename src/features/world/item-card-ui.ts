import {
  describePossessionConflict,
  detectPossessionConflicts,
  type PossessionConflict,
  type PossessionEvent,
  type PossessionStream,
} from "../../core/item/possession-stream";
import type { ItemCard } from "../../core/item/item-card";

export function matchesItemSearch(
  card: Pick<ItemCard, "name" | "aliasTable" | "appearance" | "origin" | "properties" | "notes">,
  query: string,
): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase("zh-Hans-CN");
  if (normalizedQuery.length === 0) {
    return true;
  }
  const searchableText = [
    card.name,
    ...card.aliasTable.map((alias) => alias.text),
    card.appearance,
    card.origin.summary,
    card.properties.ruleText,
    card.notes.text,
  ]
    .join("\u0000")
    .toLocaleLowerCase("zh-Hans-CN");
  return searchableText.includes(normalizedQuery);
}

export function filterItemCards(
  cards: readonly ItemCard[],
  query: string,
): ItemCard[] {
  return cards.filter((card) => matchesItemSearch(card, query));
}

export function sortPossessionTimelineEvents(
  events: PossessionStream,
): PossessionEvent[] {
  return [...events].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.eventId.localeCompare(right.eventId)
      : left.narrativeOrder - right.narrativeOrder,
  );
}

export interface PossessionConflictNotice {
  readonly kind: PossessionConflict["kind"];
  readonly message: string;
  readonly suppressionKey: string;
}

export function collectPossessionConflictNotices(
  events: PossessionStream,
  itemId: string,
): PossessionConflictNotice[] {
  return detectPossessionConflicts(events)
    .filter((conflict) => conflict.itemId === itemId)
    .map((conflict) => ({
      kind: conflict.kind,
      message: describePossessionConflict(conflict),
      suppressionKey: conflict.suppressionKey,
    }));
}
