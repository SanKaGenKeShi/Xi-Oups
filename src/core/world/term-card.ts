import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);
const TextLineSchema = z.string().trim();
// UTF-8 BOM 在部分 Windows 编辑器保存的设定 JSON 头部出现，需在边界剥离后再校验。

export const UTF8_BOM = "\uFEFF";
export const TERM_CATEGORY_VALUES = ["properNoun", "abbreviation", "loanword", "other"] as const;

export const TermCategorySchema = z.enum(TERM_CATEGORY_VALUES);
export type TermCategory = z.infer<typeof TermCategorySchema>;

export const TERM_CATEGORY_LABELS: Readonly<Record<TermCategory, string>> = {
  properNoun: "专名",
  abbreviation: "缩写",
  loanword: "外来语",
  other: "其他",
};

export const TermAliasEntrySchema = z.strictObject({
  aliasId: StableIdSchema,
  text: NonEmptyTextSchema,
  note: TextLineSchema.prefault(""),
});
export type TermAliasEntry = z.infer<typeof TermAliasEntrySchema>;

export const TermCardSchema = z
  .strictObject({
    termId: StableIdSchema,
    version: z.number().int().positive(),
    canonicalName: NonEmptyTextSchema,
    category: TermCategorySchema,
    definition: NonEmptyTextSchema,
    aliases: z.array(TermAliasEntrySchema).prefault([]),
    firstAppearanceSceneId: StableIdSchema.nullable().prefault(null),
    firstAppearanceLabel: TextLineSchema.prefault(""),
    forbiddenMisspellings: z.array(NonEmptyTextSchema).prefault([]),
  })
  .superRefine((card, context) => {
    const usedNames = new Set<string>([card.canonicalName]);
    for (const [index, alias] of card.aliases.entries()) {
      if (usedNames.has(alias.text)) {
        context.addIssue({
          code: "custom",
          path: ["aliases", index, "text"],
          message: "别名与规范名或其他别名重复",
        });
      }
      usedNames.add(alias.text);
    }
    const seenMisspellings = new Set<string>();
    for (const [index, misspelling] of card.forbiddenMisspellings.entries()) {
      if (seenMisspellings.has(misspelling)) {
        context.addIssue({
          code: "custom",
          path: ["forbiddenMisspellings", index],
          message: "禁用误写重复",
        });
      }
      seenMisspellings.add(misspelling);
    }
  });
export type TermCard = z.infer<typeof TermCardSchema>;

export function stripUtf8Bom(text: string): string {
  return text.startsWith(UTF8_BOM) ? text.slice(UTF8_BOM.length) : text;
}

export function parseTermCardJson(text: string): TermCard | null {
  const normalized = stripUtf8Bom(text);
  let candidate: unknown;
  try {
    candidate = JSON.parse(normalized);
  } catch {
    return null;
  }
  if (candidate !== null && typeof candidate === "object" && !Array.isArray(candidate)) {
    const record = candidate as Record<string, unknown>;
    for (const key of ["termId", "firstAppearanceSceneId"]) {
      if (typeof record[key] === "string") {
        record[key] = stripUtf8Bom(record[key] as string);
      }
    }
    if (Array.isArray(record.aliases)) {
      for (const alias of record.aliases) {
        if (alias !== null && typeof alias === "object" && !Array.isArray(alias)) {
          const aliasRecord = alias as Record<string, unknown>;
          if (typeof aliasRecord.aliasId === "string") {
            aliasRecord.aliasId = stripUtf8Bom(aliasRecord.aliasId);
          }
        }
      }
    }
  }
  const parsed = TermCardSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function matchesTermSearch(card: TermCard, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return true;
  }
  const searchableTexts = [
    card.canonicalName,
    card.definition,
    card.firstAppearanceLabel,
    ...card.aliases.map((alias) => alias.text),
    ...card.forbiddenMisspellings,
  ];
  return searchableTexts.some((text) => text.toLowerCase().includes(normalizedQuery));
}

export function filterTermCards(cards: readonly TermCard[], query: string): TermCard[] {
  return cards.filter((card) => matchesTermSearch(card, query));
}

export function findTermNameConflicts(
  canonicalName: string,
  aliases: readonly TermAliasEntry[],
  forbiddenMisspellings: readonly string[] = [],
): string[] {
  const seenTexts = new Set<string>([canonicalName]);
  const conflicts: string[] = [];
  for (const alias of aliases) {
    if (seenTexts.has(alias.text) && !conflicts.includes(alias.text)) {
      conflicts.push(alias.text);
    }
    seenTexts.add(alias.text);
  }
  for (const misspelling of forbiddenMisspellings) {
    if (seenTexts.has(misspelling) && !conflicts.includes(misspelling)) {
      conflicts.push(misspelling);
    }
    seenTexts.add(misspelling);
  }
  return conflicts;
}
