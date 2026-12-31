import { z } from "zod";
import { ContextSegmentSchema, estimateChineseTokens } from "../context/context-snapshot";
import {
  EffectiveAddressDictionarySchema,
  RelationStageEvaluationContextSchema,
  evaluateAddressDictionaryByStage,
} from "./address-dictionary-evaluator";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const AddressContextCharacterSchema = z.object({
  characterId: StableIdSchema,
  canonicalName: NonEmptyTextSchema,
  evaluationContext: RelationStageEvaluationContextSchema,
});
export type AddressContextCharacter = z.infer<typeof AddressContextCharacterSchema>;

export const AddressConstraintInputSchema = z.object({
  speaker: AddressContextCharacterSchema,
  addressees: z.array(AddressContextCharacterSchema).default([]),
});
export type AddressConstraintInput = z.infer<typeof AddressConstraintInputSchema>;

export const EffectiveAddresseeAddressSchema = EffectiveAddressDictionarySchema.extend({
  addresseeName: NonEmptyTextSchema,
});
export type EffectiveAddresseeAddress = z.infer<typeof EffectiveAddresseeAddressSchema>;

export const AddressConstraintResultSchema = z.object({
  segment: ContextSegmentSchema,
  speakerSelfAddress: z.string().nullable(),
  addresseeAddresses: z.array(EffectiveAddresseeAddressSchema),
  unresolvedAddresseeIds: z.array(StableIdSchema),
});
export type AddressConstraintResult = z.infer<typeof AddressConstraintResultSchema>;

function formatAddressLine(
  speakerName: string,
  result: ReturnType<typeof evaluateAddressDictionaryByStage>,
  addresseeName: string,
): string {
  const selfPart = result.selfAddress
    ? `${speakerName}自称「${result.selfAddress}」`
    : `${speakerName}未设定自称`;
  const addresseePart = result.addresseeAddress
    ? `称呼${addresseeName}「${result.addresseeAddress}」`
    : `未设定对${addresseeName}的称呼`;
  return `${selfPart}，${addresseePart}（关系阶段：${result.currentStage}）`;
}

/**
 * 称呼约束作为不可分的上下文原子输出，不裁剪半条约束，避免 AI 只拿到自称或只拿到对某人的称呼；
 * 关系阶段未解锁的称呼沿用已解锁条目，并在文本中显式标出阶段。
 */
export function compileAddressContext(
  input: AddressConstraintInput,
  segmentId = "character-address-constraints",
): AddressConstraintResult {
  const validated = AddressConstraintInputSchema.parse(input);
  const speakerEvaluation = evaluateAddressDictionaryByStage(
    validated.speaker.evaluationContext,
  );
  const addresseeAddresses: z.infer<typeof EffectiveAddresseeAddressSchema>[] = [];
  const unresolvedAddresseeIds: string[] = [];
  const lines: string[] = [];

  for (const addressee of validated.addressees) {
    const evaluation = evaluateAddressDictionaryByStage(addressee.evaluationContext);
    const addresseeCharacterId = evaluation.addresseeCharacterId;
    if (evaluation.addresseeAddress === null || addresseeCharacterId === null) {
      unresolvedAddresseeIds.push(addressee.characterId);
      continue;
    }
    addresseeAddresses.push(
      EffectiveAddresseeAddressSchema.parse({
        ...evaluation,
        addresseeName: addressee.canonicalName,
      }),
    );
    lines.push(
      formatAddressLine(
        validated.speaker.canonicalName,
        speakerEvaluation,
        addressee.canonicalName,
      ),
    );
  }

  const selfSummary = speakerEvaluation.selfAddress
    ? `${validated.speaker.canonicalName}自称「${speakerEvaluation.selfAddress}」`
    : `${validated.speaker.canonicalName}未设定自称`;
  const text =
    lines.length === 0
      ? `${selfSummary}（关系阶段：${speakerEvaluation.currentStage}，无可用对白称呼）`
      : `${validated.speaker.canonicalName}称呼约束：\n${lines.join("\n")}`;

  return AddressConstraintResultSchema.parse({
    segment: {
      segmentId,
      sourceLabel: "角色内称呼词典",
      priority: 70,
      text,
      indivisible: true,
      estimatedTokens: estimateChineseTokens(text),
    },
    speakerSelfAddress: speakerEvaluation.selfAddress,
    addresseeAddresses,
    unresolvedAddresseeIds,
  });
}
