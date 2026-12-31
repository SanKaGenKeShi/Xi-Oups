import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const CharacterImportanceSchema = z.enum([
  "protagonist",
  "major",
  "supporting",
  "minor",
  "background",
]);
export type CharacterImportance = z.infer<typeof CharacterImportanceSchema>;

export const AliasTypeSchema = z.enum([
  "nickname",
  "formal",
  "title",
  "codeName",
  "childhood",
  "penName",
  "translation",
  "derogatory",
  "other",
]);
export type AliasType = z.infer<typeof AliasTypeSchema>;

export const AliasUsagePeriodSchema = z.object({
  startStoryTimeKeyId: StableIdSchema.nullable().prefault(null),
  endStoryTimeKeyId: StableIdSchema.nullable().prefault(null),
  description: z.string().prefault(""),
});
export type AliasUsagePeriod = z.infer<typeof AliasUsagePeriodSchema>;

export const AliasUserScopeSchema = z.object({
  characterIds: z.array(StableIdSchema).prefault([]),
  includesNarrator: z.boolean().prefault(true),
  description: z.string().prefault(""),
});
export type AliasUserScope = z.infer<typeof AliasUserScopeSchema>;

export const AliasEntrySchema = z.object({
  id: StableIdSchema,
  text: NonEmptyTextSchema,
  type: AliasTypeSchema,
  usagePeriod: AliasUsagePeriodSchema.prefault({}),
  userScope: AliasUserScopeSchema.prefault({}),
  tone: z.string().prefault(""),
});
export type AliasEntry = z.infer<typeof AliasEntrySchema>;

export const AliasTableSchema = z.array(AliasEntrySchema);
export type AliasTable = z.infer<typeof AliasTableSchema>;

export const CharacterIdentityLayerSchema = z.object({
  gender: z.string().prefault(""),
  age: z.string().prefault(""),
  appearance: z.string().prefault(""),
  voice: z.string().prefault(""),
  occupation: z.string().prefault(""),
  affiliation: z.string().prefault(""),
  firstAppearanceSceneId: StableIdSchema.nullable().prefault(null),
  importance: CharacterImportanceSchema,
});
export type CharacterIdentityLayer = z.infer<typeof CharacterIdentityLayerSchema>;

export const PersonalityDimensionSchema = z.object({
  name: NonEmptyTextSchema,
  lowLabel: z.string().prefault(""),
  highLabel: z.string().prefault(""),
  value: z.number().min(0).max(100),
  note: z.string().prefault(""),
});
export type PersonalityDimension = z.infer<typeof PersonalityDimensionSchema>;

export const CharacterPsychologyLayerSchema = z.object({
  coreDesire: z.string().prefault(""),
  surfaceGoal: z.string().prefault(""),
  fear: z.string().prefault(""),
  valuePriorities: z.array(NonEmptyTextSchema).prefault([]),
  personalityDimensions: z.array(PersonalityDimensionSchema).prefault([]),
  characterArc: z.string().prefault(""),
  innerConflict: z.string().prefault(""),
  trauma: z.string().prefault(""),
});
export type CharacterPsychologyLayer = z.infer<typeof CharacterPsychologyLayerSchema>;

export const KnowledgeBoundarySchema = z.object({
  knows: z.array(NonEmptyTextSchema).prefault([]),
  doesNotKnow: z.array(NonEmptyTextSchema).prefault([]),
  mistakenlyBelieves: z.array(NonEmptyTextSchema).prefault([]),
});
export type KnowledgeBoundary = z.infer<typeof KnowledgeBoundarySchema>;

export const AbilityBoundarySchema = z.object({
  strengths: z.array(NonEmptyTextSchema).prefault([]),
  limitations: z.array(NonEmptyTextSchema).prefault([]),
});
export type AbilityBoundary = z.infer<typeof AbilityBoundarySchema>;

export const CharacterBehaviorLayerSchema = z.object({
  verbalTics: z.array(NonEmptyTextSchema).prefault([]),
  dictionLevel: z.string().prefault(""),
  sentencePreferences: z.string().prefault(""),
  forbiddenWords: z.array(NonEmptyTextSchema).prefault([]),
  habitualActions: z.array(NonEmptyTextSchema).prefault([]),
  reactionUnderPressure: z.string().prefault(""),
  decisionPattern: z.string().prefault(""),
  knowledgeBoundary: KnowledgeBoundarySchema.prefault({}),
  abilityBoundary: AbilityBoundarySchema.prefault({}),
});
export type CharacterBehaviorLayer = z.infer<typeof CharacterBehaviorLayerSchema>;

export const VoiceSampleEmotionSchema = z.enum([
  "neutral",
  "calm",
  "angry",
  "fearful",
  "sad",
  "joyful",
  "sarcastic",
  "tense",
  "affectionate",
  "other",
]);
export type VoiceSampleEmotion = z.infer<typeof VoiceSampleEmotionSchema>;

export const VoiceSampleSchema = z.object({
  id: StableIdSchema,
  text: NonEmptyTextSchema,
  isPositiveExample: z.boolean(),
  context: z.string().prefault(""),
  addresseeIds: z.array(StableIdSchema).prefault([]),
  emotion: VoiceSampleEmotionSchema.prefault("neutral"),
  group: z.string().prefault(""),
});
export type VoiceSample = z.infer<typeof VoiceSampleSchema>;

export const VoiceSampleLibrarySchema = z.object({
  positiveSamples: z.array(VoiceSampleSchema).min(3).max(10),
  negativeSamples: z.array(VoiceSampleSchema),
});
export type VoiceSampleLibrary = z.infer<typeof VoiceSampleLibrarySchema>;

export const TrustLevelSchema = z.number().int().min(-5).max(5);
export type TrustLevel = z.infer<typeof TrustLevelSchema>;

export const PowerDifferenceSchema = z.number().int().min(-5).max(5);
export type PowerDifference = z.infer<typeof PowerDifferenceSchema>;

export const CharacterRelationEntrySchema = z.object({
  id: StableIdSchema,
  targetCharacterId: StableIdSchema,
  publicAttitude: z.string().prefault(""),
  trueAttitude: z.string().prefault(""),
  trustLevel: TrustLevelSchema.prefault(0),
  powerDifference: PowerDifferenceSchema.prefault(0),
  startSceneId: StableIdSchema.nullable().prefault(null),
});
export type CharacterRelationEntry = z.infer<typeof CharacterRelationEntrySchema>;

export const CharacterRelationLayerSchema = z.array(CharacterRelationEntrySchema);
export type CharacterRelationLayer = z.infer<typeof CharacterRelationLayerSchema>;

export const FreeNotesSchema = z.object({
  text: z.string().prefault(""),
  referenceImages: z.array(z.string()).prefault([]),
  colorPalette: z.array(z.string()).prefault([]),
  moodWords: z.array(NonEmptyTextSchema).prefault([]),
});
export type FreeNotes = z.infer<typeof FreeNotesSchema>;

export const SelfAddressSchema = z.object({
  form: NonEmptyTextSchema,
  relationStage: z.string().prefault(""),
  context: z.string().prefault(""),
});
export type SelfAddress = z.infer<typeof SelfAddressSchema>;

export const AddresseeAddressSchema = z.object({
  targetCharacterId: StableIdSchema,
  form: NonEmptyTextSchema,
  relationStage: z.string().prefault(""),
  context: z.string().prefault(""),
});
export type AddresseeAddress = z.infer<typeof AddresseeAddressSchema>;

export const AddressDictionarySchema = z.object({
  selfAddresses: z.array(SelfAddressSchema).prefault([]),
  addresseeAddresses: z.array(AddresseeAddressSchema).prefault([]),
});
export type AddressDictionary = z.infer<typeof AddressDictionarySchema>;

export const CharacterCardSchema = z
  .object({
    id: StableIdSchema,
    version: z.number().int().positive(),
    canonicalName: NonEmptyTextSchema,
    displayName: NonEmptyTextSchema,
    reading: z.string().prefault(""),
    aliasTable: AliasTableSchema.prefault([]),
    identityLayer: CharacterIdentityLayerSchema,
    psychologyLayer: CharacterPsychologyLayerSchema.prefault({}),
    behaviorLayer: CharacterBehaviorLayerSchema.prefault({}),
    voiceSampleLibrary: VoiceSampleLibrarySchema,
    relationLayer: CharacterRelationLayerSchema.prefault([]),
    freeNotes: FreeNotesSchema.prefault({}),
    addressDictionary: AddressDictionarySchema.prefault({}),
  })
  .superRefine((card, context) => {
    const usedNames = new Set<string>([card.canonicalName]);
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
    const seenRelations = new Set<string>();
    for (const [index, relation] of card.relationLayer.entries()) {
      if (seenRelations.has(relation.targetCharacterId)) {
        context.addIssue({
          code: "custom",
          path: ["relationLayer", index, "targetCharacterId"],
          message: "同一目标角色的关系条目重复",
        });
      }
      seenRelations.add(relation.targetCharacterId);
    }
  });
export type CharacterCard = z.infer<typeof CharacterCardSchema>;
