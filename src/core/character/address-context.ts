import { z } from "zod";
import { ContextSegmentSchema, estimateChineseTokens, type ContextSegment } from "../context/context-snapshot";
import { AddressDictionarySchema } from "./character-card";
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

export const EffectiveAddresseeConstraintSchema = EffectiveAddresseeAddressSchema.extend({
  addresseePart: z.string(),
});
export type EffectiveAddresseeConstraint = z.infer<typeof EffectiveAddresseeConstraintSchema>;

export const AddressConstraintResultSchema = z.object({
  segment: ContextSegmentSchema,
  speakerSelfAddress: z.string().nullable(),
  addresseeAddresses: z.array(EffectiveAddresseeConstraintSchema),
  unresolvedAddresseeIds: z.array(StableIdSchema),
});
export type AddressConstraintResult = z.infer<typeof AddressConstraintResultSchema>;

function formatAddressLine(
  speakerName: string,
  selfPart: string,
  addresseePart: string,
  currentStage: string,
): string {
  return `${speakerName}${selfPart}，${addresseePart}（关系阶段：${currentStage}）`;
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
  const addresseeAddresses: z.infer<typeof EffectiveAddresseeConstraintSchema>[] = [];
  const unresolvedAddresseeIds: string[] = [];
  const lines: string[] = [];
  const speakerSelfPart = speakerEvaluation.selfAddress
    ? `自称「${speakerEvaluation.selfAddress}」`
    : "未设定自称";

  for (const addressee of validated.addressees) {
    const evaluation = evaluateAddressDictionaryByStage(addressee.evaluationContext);
    const resolvedAddresseeId = addressee.evaluationContext.addresseeCharacterId;
    const addresseePart =
      evaluation.addresseeAddress === null || resolvedAddresseeId === null
        ? `未设定对${addressee.canonicalName}的称呼`
        : `称呼${addressee.canonicalName}「${evaluation.addresseeAddress}」`;
    if (evaluation.addresseeAddress === null || resolvedAddresseeId === null) {
      unresolvedAddresseeIds.push(addressee.characterId);
    } else {
      addresseeAddresses.push(
        EffectiveAddresseeConstraintSchema.parse({
          ...evaluation,
          addresseeCharacterId: resolvedAddresseeId,
          addresseeName: addressee.canonicalName,
          addresseePart,
        }),
      );
    }
    lines.push(
      formatAddressLine(
        validated.speaker.canonicalName,
        speakerSelfPart,
        addresseePart,
        speakerEvaluation.currentStage,
      ),
    );
  }

  const text =
    lines.length === 0
      ? `${validated.speaker.canonicalName}${speakerSelfPart}（关系阶段：${speakerEvaluation.currentStage}，无可用对白称呼）`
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

export const AddressContextCardSchema = z.object({
  characterId: StableIdSchema,
  canonicalName: NonEmptyTextSchema,
  addressDictionary: AddressDictionarySchema,
});
export type AddressContextCard = z.infer<typeof AddressContextCardSchema>;

export const AddressContextPromptInputSchema = z.object({
  viewpointCharacterId: StableIdSchema,
  stageOrder: z.array(NonEmptyTextSchema).min(1),
  currentStage: NonEmptyTextSchema,
  addresseeCharacterIds: z.array(StableIdSchema).prefault([]),
  cards: z.array(AddressContextCardSchema).min(1),
});
export type AddressContextPromptInput = z.infer<typeof AddressContextPromptInputSchema>;

/**
 * 视角与受话人由调用方按场景传入，卡片按稳定 ID 索引；
 * 对白约束只收实际在场的受话人，视角文本约束只说明视点人物如何称呼他人。
 */
export function buildAddressContextForPrompt(
  input: AddressContextPromptInput,
  segmentId = "character-address-constraints",
): AddressConstraintResult {
  const validated = AddressContextPromptInputSchema.parse(input);
  const cardsById = new Map<string, z.infer<typeof AddressContextCardSchema>>();
  for (const card of validated.cards) {
    cardsById.set(card.characterId, card);
  }
  const viewpointCard = cardsById.get(validated.viewpointCharacterId);
  if (!viewpointCard) {
    throw new Error("视点人物不在传入的角色卡列表中");
  }

  const viewpointEvaluation = evaluateAddressDictionaryByStage({
    addressDictionary: viewpointCard.addressDictionary,
    stageOrder: validated.stageOrder,
    currentStage: validated.currentStage,
    addresseeCharacterId: null,
  });

  if (viewpointEvaluation.selfAddress === null) {
    throw new Error("视点人物在当前关系阶段没有可用自称");
  }

  const addresseeCards = validated.addresseeCharacterIds
    .map((addresseeCharacterId) => cardsById.get(addresseeCharacterId))
    .filter((card): card is z.infer<typeof AddressContextCardSchema> => card !== undefined);

  const compiled = compileAddressContext(
    {
      speaker: {
        characterId: viewpointCard.characterId,
        canonicalName: viewpointCard.canonicalName,
        evaluationContext: {
          addressDictionary: viewpointCard.addressDictionary,
          stageOrder: validated.stageOrder,
          currentStage: validated.currentStage,
          addresseeCharacterId: null,
        },
      },
      addressees: addresseeCards.map((card) => ({
        characterId: card.characterId,
        canonicalName: card.canonicalName,
        evaluationContext: {
          addressDictionary: viewpointCard.addressDictionary,
          stageOrder: validated.stageOrder,
          currentStage: validated.currentStage,
          addresseeCharacterId: card.characterId,
        },
      })),
    },
    segmentId,
  );

  return AddressConstraintResultSchema.parse({
    ...compiled,
    speakerSelfAddress: viewpointEvaluation.selfAddress,
  });
}

export const AddressPromptAssemblyInputSchema = z.object({
  viewpointCharacterId: StableIdSchema,
  stageOrder: z.array(NonEmptyTextSchema).min(1),
  currentStage: NonEmptyTextSchema,
  addresseeCharacterIds: z.array(StableIdSchema).prefault([]),
  cards: z.array(AddressContextCardSchema).min(1),
});
export type AddressPromptAssemblyInput = z.infer<typeof AddressPromptAssemblyInputSchema>;

export const AddressPromptAssemblyResultSchema = z.object({
  dialogueSegment: ContextSegmentSchema,
  viewpointSegment: ContextSegmentSchema,
  unresolvedAddresseeIds: z.array(StableIdSchema),
  canWriteSourceOfTruth: z.literal(false).prefault(false),
});
export type AddressPromptAssemblyResult = z.infer<typeof AddressPromptAssemblyResultSchema>;

/**
 * 对白段收在场受话人的称呼约束，视角段只保留视点人物的自称与对他人称呼说明；
 * 两者都只产出可预览的上下文片段，不发送请求也不改动正文或角色卡。
 */
export function assembleAddressFragmentsForAi(
  input: AddressPromptAssemblyInput,
  segmentIdPrefix = "character-address",
): AddressPromptAssemblyResult {
  const validated = AddressPromptAssemblyInputSchema.parse(input);
  const dialogue = buildAddressContextForPrompt(
    validated,
    `${segmentIdPrefix}-dialogue`,
  );
  const viewpoint = buildAddressContextForPrompt(
    { ...validated, addresseeCharacterIds: [] },
    `${segmentIdPrefix}-viewpoint`,
  );

  const viewpointText = `视角人物${viewpoint.segment.text}`;
  const viewpointSegment: ContextSegment = ContextSegmentSchema.parse({
    ...viewpoint.segment,
    text: viewpointText,
    estimatedTokens: estimateChineseTokens(viewpointText),
  });

  return AddressPromptAssemblyResultSchema.parse({
    dialogueSegment: dialogue.segment,
    viewpointSegment,
    unresolvedAddresseeIds: dialogue.unresolvedAddresseeIds,
    canWriteSourceOfTruth: false,
  });
}
