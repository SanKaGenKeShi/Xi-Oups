import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const ITEM_IMPORTANCE_ORDER = [
  "key",
  "major",
  "supporting",
  "minor",
] as const;

export const ItemImportanceSchema = z.enum(ITEM_IMPORTANCE_ORDER);
export type ItemImportance = z.infer<typeof ItemImportanceSchema>;

export const ITEM_IMPORTANCE_LABELS: Record<ItemImportance, string> = {
  key: "关键物件",
  major: "重要",
  supporting: "辅助",
  minor: "一般",
};

export const ItemAliasTypeSchema = z.enum([
  "nickname",
  "formal",
  "abbreviation",
  "codeName",
  "translation",
  "derogatory",
  "other",
]);
export type ItemAliasType = z.infer<typeof ItemAliasTypeSchema>;

export const ItemAliasEntrySchema = z.object({
  id: StableIdSchema,
  text: NonEmptyTextSchema,
  type: ItemAliasTypeSchema,
  usagePeriod: z.string().prefault(""),
  note: z.string().prefault(""),
});
export type ItemAliasEntry = z.infer<typeof ItemAliasEntrySchema>;

export const ItemAliasTableSchema = z.array(ItemAliasEntrySchema);
export type ItemAliasTable = z.infer<typeof ItemAliasTableSchema>;

export const ItemRuleRestrictionSchema = z.object({
  id: StableIdSchema,
  text: NonEmptyTextSchema,
  condition: z.string().prefault(""),
  consequence: z.string().prefault(""),
});
export type ItemRuleRestriction = z.infer<typeof ItemRuleRestrictionSchema>;

export const ItemPropertiesSchema = z.object({
  category: z.string().prefault(""),
  material: z.string().prefault(""),
  physicalDescription: z.string().prefault(""),
  ruleText: z.string().prefault(""),
  restrictions: z.array(ItemRuleRestrictionSchema).prefault([]),
});
export type ItemProperties = z.infer<typeof ItemPropertiesSchema>;

export const ItemOriginSchema = z.object({
  summary: z.string().prefault(""),
  creationContext: z.string().prefault(""),
  acquisitionContext: z.string().prefault(""),
});
export type ItemOrigin = z.infer<typeof ItemOriginSchema>;

export const ItemReferenceSchema = z.object({
  characterIds: z.array(StableIdSchema).prefault([]),
  locationIds: z.array(StableIdSchema).prefault([]),
});
export type ItemReference = z.infer<typeof ItemReferenceSchema>;

export const ItemNotesSchema = z.object({
  text: z.string().prefault(""),
  referenceImages: z.array(z.string()).prefault([]),
  moodWords: z.array(NonEmptyTextSchema).prefault([]),
});
export type ItemNotes = z.infer<typeof ItemNotesSchema>;

export const ItemCardSchema = z
  .object({
    id: StableIdSchema,
    version: z.number().int().positive(),
    name: NonEmptyTextSchema,
    aliasTable: ItemAliasTableSchema.prefault([]),
    appearance: z.string().prefault(""),
    properties: ItemPropertiesSchema.prefault({}),
    origin: ItemOriginSchema.prefault({}),
    maker: z.string().prefault(""),
    firstAppearanceSceneId: StableIdSchema.nullable().prefault(null),
    importance: ItemImportanceSchema,
    references: ItemReferenceSchema.prefault({}),
    notes: ItemNotesSchema.prefault({}),
  })
  .superRefine((card, context) => {
    const usedNames = new Set<string>([card.name]);
    for (const [index, alias] of card.aliasTable.entries()) {
      if (usedNames.has(alias.text)) {
        context.addIssue({
          code: "custom",
          path: ["aliasTable", index, "text"],
          message: "别名与规范名或其他别名重复",
        });
      }
      usedNames.add(alias.text);
    }
    for (const [index, restriction] of card.properties.restrictions.entries()) {
      if (index > 0 && card.properties.restrictions[index - 1]?.id === restriction.id) {
        context.addIssue({
          code: "custom",
          path: ["properties", "restrictions", index, "id"],
          message: "规则限制条目 ID 重复",
        });
      }
    }
  });
export type ItemCard = z.infer<typeof ItemCardSchema>;
