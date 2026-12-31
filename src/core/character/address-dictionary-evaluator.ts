import { z } from "zod";
import { AddressDictionarySchema } from "./character-card";

const StableIdSchema = z.uuidv7();

export const RelationStageSchema = z.string().trim().min(1);
export type RelationStage = z.infer<typeof RelationStageSchema>;

export const RelationStageEvaluationContextSchema = z.object({
  addressDictionary: AddressDictionarySchema,
  stageOrder: z.array(RelationStageSchema).min(1),
  currentStage: RelationStageSchema,
  addresseeCharacterId: StableIdSchema.nullable().prefault(null),
});
export type RelationStageEvaluationContext = z.infer<typeof RelationStageEvaluationContextSchema>;

export const EffectiveAddressDictionarySchema = z.object({
  currentStage: RelationStageSchema,
  selfAddress: z.string().nullable(),
  addresseeAddress: z.string().nullable(),
  addresseeCharacterId: StableIdSchema.nullable(),
  fallbackUsed: z.boolean(),
});
export type EffectiveAddressDictionary = z.infer<typeof EffectiveAddressDictionarySchema>;

function stageRank(stageOrder: readonly string[], stage: string): number {
  const index = stageOrder.indexOf(stage);
  return index === -1 ? Number.NEGATIVE_INFINITY : index;
}

function selectLatestEntry<T extends { relationStage: string; context: string }>(
  entries: readonly T[],
  stageOrder: readonly string[],
  currentStage: string,
  matchesContext: (entry: T) => boolean = () => true,
): T | null {
  const eligible = entries.filter(
    (entry) =>
      matchesContext(entry) &&
      stageRank(stageOrder, entry.relationStage) >= 0 &&
      stageRank(stageOrder, entry.relationStage) <= stageRank(stageOrder, currentStage),
  );
  if (eligible.length === 0) {
    return null;
  }
  return eligible.reduce((latest, candidate) =>
    stageRank(stageOrder, candidate.relationStage) > stageRank(stageOrder, latest.relationStage)
      ? candidate
      : latest,
  );
}

export function evaluateAddressDictionaryByStage(
  context: RelationStageEvaluationContext,
): EffectiveAddressDictionary {
  const validated = RelationStageEvaluationContextSchema.parse(context);
  const { addressDictionary, stageOrder, currentStage, addresseeCharacterId } = validated;

  const selfEntry = selectLatestEntry(
    addressDictionary.selfAddresses,
    stageOrder,
    currentStage,
    (entry) => entry.context.trim().length === 0,
  );
  const addresseeEntry = addresseeCharacterId
    ? selectLatestEntry(
        addressDictionary.addresseeAddresses.filter(
          (entry) => entry.targetCharacterId === addresseeCharacterId,
        ),
        stageOrder,
        currentStage,
        (entry) => entry.context.trim().length === 0,
      )
    : null;

  const fallbackUsed =
    (selfEntry !== null && selfEntry.relationStage !== currentStage) ||
    (addresseeEntry !== null && addresseeEntry.relationStage !== currentStage);

  return EffectiveAddressDictionarySchema.parse({
    currentStage,
    selfAddress: selfEntry?.form ?? null,
    addresseeAddress: addresseeEntry?.form ?? null,
    addresseeCharacterId,
    fallbackUsed,
  });
}
