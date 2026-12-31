import { v7 as uuidv7 } from "uuid";
import {
  findTermNameConflicts,
  matchesTermSearch,
  stripUtf8Bom,
  TermCardSchema,
  type TermCard,
  type TermCategory,
} from "../../core/world/term-card";

export interface TermCardDraft {
  readonly canonicalName: string;
  readonly category: TermCategory;
  readonly definition: string;
  readonly aliases: string;
  readonly firstAppearanceLabel: string;
  readonly forbiddenMisspellings: string;
}

export function createTermDraft(card: TermCard): TermCardDraft {
  return {
    canonicalName: card.canonicalName,
    category: card.category,
    definition: card.definition,
    aliases: card.aliases.map((alias) => alias.text).join("、"),
    firstAppearanceLabel: card.firstAppearanceLabel,
    forbiddenMisspellings: card.forbiddenMisspellings.join("、"),
  };
}

export function parseTermList(text: string): string[] {
  return text
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function parseTermDraft(
  card: TermCard,
  draft: TermCardDraft,
  options: { readonly createNew?: boolean } = {},
): TermCard | null {
  const aliasTexts = parseTermList(draft.aliases);
  const forbiddenMisspellings = parseTermList(draft.forbiddenMisspellings);
  const candidate = {
    ...card,
    termId: options.createNew === true ? uuidv7() : card.termId,
    version: options.createNew === true ? 1 : card.version + 1,
    canonicalName: stripUtf8Bom(draft.canonicalName).trim(),
    category: draft.category,
    definition: stripUtf8Bom(draft.definition).trim(),
    aliases: aliasTexts.map((text, index) => ({
      aliasId: card.aliases[index]?.aliasId ?? uuidv7(),
      text: stripUtf8Bom(text),
      note: card.aliases[index]?.note ?? "",
    })),
    firstAppearanceLabel: stripUtf8Bom(draft.firstAppearanceLabel).trim(),
    forbiddenMisspellings: forbiddenMisspellings.map((text) => stripUtf8Bom(text)),
  };
  const parsed = TermCardSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function filterTermCardsByQuery(
  cards: readonly TermCard[],
  query: string,
): TermCard[] {
  return cards.filter((card) => matchesTermSearch(card, query));
}

export function findTermDraftConflicts(draft: TermCardDraft): string[] {
  return findTermNameConflicts(
    stripUtf8Bom(draft.canonicalName).trim(),
    parseTermList(draft.aliases).map((text) => ({
      aliasId: uuidv7(),
      text: stripUtf8Bom(text),
      note: "",
    })),
    parseTermList(draft.forbiddenMisspellings).map((text) => stripUtf8Bom(text)),
  );
}
