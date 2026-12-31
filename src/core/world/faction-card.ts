import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const PowerStructureEntrySchema = z.object({
  roleTitle: NonEmptyTextSchema,
  characterId: StableIdSchema.nullable().prefault(null),
  responsibility: z.string().prefault(""),
});
export type PowerStructureEntry = z.infer<typeof PowerStructureEntrySchema>;

export const FactionStanceSchema = z.enum([
  "ally",
  "hostile",
  "rival",
  "neutral",
  "vassal",
  "overlord",
]);
export type FactionStance = z.infer<typeof FactionStanceSchema>;

export const FactionRelationEntrySchema = z.object({
  targetFactionId: StableIdSchema,
  stance: FactionStanceSchema,
  publicStance: z.string().prefault(""),
  trueStance: z.string().prefault(""),
  startSceneId: StableIdSchema.nullable().prefault(null),
});
export type FactionRelationEntry = z.infer<typeof FactionRelationEntrySchema>;

export const InternalFactionSchema = z.object({
  name: NonEmptyTextSchema,
  orientation: z.string().prefault(""),
  leaderCharacterId: StableIdSchema.nullable().prefault(null),
});
export type InternalFaction = z.infer<typeof InternalFactionSchema>;

export const FactionCardSchema = z
  .object({
    factionId: StableIdSchema,
    version: z.number().int().positive(),
    fullName: NonEmptyTextSchema,
    shortName: NonEmptyTextSchema,
    purpose: z.string().prefault(""),
    powerStructure: z.array(PowerStructureEntrySchema).prefault([]),
    coreMemberIds: z.array(StableIdSchema).prefault([]),
    resources: z.array(NonEmptyTextSchema).prefault([]),
    weaknesses: z.array(NonEmptyTextSchema).prefault([]),
    relations: z.array(FactionRelationEntrySchema).prefault([]),
    internalFactions: z.array(InternalFactionSchema).prefault([]),
    regions: z.array(NonEmptyTextSchema).prefault([]),
  })
  .superRefine((card, context) => {
    const seenTargets = new Set<string>();
    for (const [index, relation] of card.relations.entries()) {
      if (seenTargets.has(relation.targetFactionId)) {
        context.addIssue({
          code: "custom",
          path: ["relations", index, "targetFactionId"],
          message: "同一目标势力的有向关系条目重复",
        });
      }
      seenTargets.add(relation.targetFactionId);
    }
  });
export type FactionCard = z.infer<typeof FactionCardSchema>;
