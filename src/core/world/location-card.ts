import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const LocationTypeSchema = z.enum([
  "residence",
  "publicVenue",
  "commercial",
  "wilderness",
  "sacred",
  "underground",
  "fortified",
  "other",
]);
export type LocationType = z.infer<typeof LocationTypeSchema>;

export const LocationAccessibilityLevelSchema = z.enum([
  "open",
  "conditional",
  "restricted",
  "sealed",
]);
export type LocationAccessibilityLevel = z.infer<typeof LocationAccessibilityLevelSchema>;

export const SensoryDetailsSchema = z.object({
  sight: z.string().prefault(""),
  sound: z.string().prefault(""),
  smell: z.string().prefault(""),
  touch: z.string().prefault(""),
  taste: z.string().prefault(""),
});
export type SensoryDetails = z.infer<typeof SensoryDetailsSchema>;

export const LocationAccessibilitySchema = z.object({
  level: LocationAccessibilityLevelSchema.prefault("open"),
  conditions: z.string().prefault(""),
  routes: z.array(NonEmptyTextSchema).prefault([]),
});
export type LocationAccessibility = z.infer<typeof LocationAccessibilitySchema>;

export const LocationCardSchema = z
  .object({
    locationId: StableIdSchema,
    version: z.number().int().positive(),
    canonicalName: NonEmptyTextSchema,
    aliases: z.array(NonEmptyTextSchema).prefault([]),
    locationType: LocationTypeSchema,
    geography: z.string().prefault(""),
    appearance: z.string().prefault(""),
    sensoryDetails: SensoryDetailsSchema.prefault({}),
    moodWords: z.array(NonEmptyTextSchema).prefault([]),
    socialRules: z.array(NonEmptyTextSchema).prefault([]),
    accessibility: LocationAccessibilitySchema.prefault({}),
    relatedCharacterIds: z.array(StableIdSchema).prefault([]),
    appearanceSceneIds: z.array(StableIdSchema).prefault([]),
    freeNotes: z.string().prefault(""),
  })
  .superRefine((card, context) => {
    const usedNames = new Set<string>([card.canonicalName]);
    for (const [index, alias] of card.aliases.entries()) {
      if (usedNames.has(alias)) {
        context.addIssue({
          code: "custom",
          path: ["aliases", index],
          message: "别名与规范名或其他别名重复",
        });
      }
      usedNames.add(alias);
    }
  });
export type LocationCard = z.infer<typeof LocationCardSchema>;
