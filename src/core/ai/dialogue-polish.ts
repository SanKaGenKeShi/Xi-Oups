import { z } from "zod";
import { TaskSlotSchema } from "./task-slots";

export const DialogueSamplePolaritySchema = z.enum(["positive", "negative"]);
export type DialogueSamplePolarity = z.infer<typeof DialogueSamplePolaritySchema>;

export const DialogueSampleSchema = z.strictObject({
  sampleId: z.string().min(1),
  characterId: z.string().min(1),
  characterName: z.string().min(1),
  polarity: DialogueSamplePolaritySchema,
  utterance: z.string().min(1),
  sceneAnchor: z.string().min(1).nullable(),
  note: z.string().nullable(),
});
export type DialogueSample = z.infer<typeof DialogueSampleSchema>;

export const DialoguePolishTaskSchema = z.strictObject({
  operationId: z.string().min(1),
  slotId: TaskSlotSchema.refine((slotId) => slotId === "dialogue-polish", {
    message: "对白打磨任务只能使用 dialogue-polish 槽位",
  }),
  characterId: z.string().min(1),
  characterName: z.string().min(1),
  sceneText: z.string(),
  originalUtterance: z.string().min(1),
  candidateUtterances: z.array(z.string().min(1)).min(1).max(5),
  positiveSamples: z.array(DialogueSampleSchema).min(1),
  negativeSamples: z.array(DialogueSampleSchema),
  styleConstraints: z.array(z.string().min(1)).max(12),
});
export type DialoguePolishTask = z.infer<typeof DialoguePolishTaskSchema>;

export const VoiceConsistencyInputSchema = z.strictObject({
  characterId: z.string().min(1),
  characterName: z.string().min(1),
  candidateUtterance: z.string().min(1),
  positiveSamples: z.array(DialogueSampleSchema).min(1),
  negativeSamples: z.array(DialogueSampleSchema),
});
export type VoiceConsistencyInput = z.infer<typeof VoiceConsistencyInputSchema>;

export const VoiceConsistencyScoreSchema = z.strictObject({
  characterId: z.string().min(1),
  score: z.number().min(0).max(100),
  matchedPositiveSampleIds: z.array(z.string().min(1)),
  matchedNegativeSampleIds: z.array(z.string().min(1)),
  averageSentenceLength: z.number().nonnegative(),
  reasonCodes: z.array(z.string().min(1)),
});
export type VoiceConsistencyScore = z.infer<typeof VoiceConsistencyScoreSchema>;

function extractChineseTokens(utterance: string): string[] {
  return Array.from(utterance.matchAll(/[\p{Script=Han}]{2,}|[，。！？、；：]/gu), (match) => match[0]);
}

function countSharedTokens(candidate: readonly string[], sample: readonly string[]): number {
  const candidateCounts = new Map<string, number>();
  for (const token of candidate) {
    candidateCounts.set(token, (candidateCounts.get(token) ?? 0) + 1);
  }
  let shared = 0;
  for (const token of sample) {
    const remaining = candidateCounts.get(token) ?? 0;
    if (remaining > 0) {
      shared += 1;
      candidateCounts.set(token, remaining - 1);
    }
  }
  return shared;
}

function averageUtteranceLength(utterances: readonly string[]): number {
  const total = utterances.reduce((sum, utterance) => sum + Array.from(utterance).length, 0);
  return total / utterances.length;
}

/**
 * 口吻评分仅以台词样本的词段重合、句长接近度与反例命中作为确定性信号；
 * 对白改写结果只作为建议，不能写回角色卡或正文真源。
 */
export function scoreDialogueVoiceConsistency(
  input: VoiceConsistencyInput,
): VoiceConsistencyScore {
  const validated = VoiceConsistencyInputSchema.parse(input);
  const allSamples = [...validated.positiveSamples, ...validated.negativeSamples];
  if (allSamples.some((sample) => sample.characterId !== validated.characterId)) {
    throw new Error("台词样本的 characterId 必须与评分目标一致");
  }
  if (validated.negativeSamples.some((sample) => sample.polarity !== "negative") ||
    validated.positiveSamples.some((sample) => sample.polarity !== "positive")) {
    throw new Error("台词样本正例与反例的 polarity 标记不一致");
  }

  const candidateTokens = extractChineseTokens(validated.candidateUtterance);
  const candidateTokenSet = new Set(candidateTokens);
  const candidateLength = Array.from(validated.candidateUtterance).length;
  const reasonCodes: string[] = [];
  const matchedPositiveSampleIds: string[] = [];
  const matchedNegativeSampleIds: string[] = [];
  let positiveSignal = 0;
  let negativeSignal = 0;

  for (const sample of validated.positiveSamples) {
    const sampleTokens = extractChineseTokens(sample.utterance);
    const shared = countSharedTokens(candidateTokens, sampleTokens);
    const overlapRatio = sampleTokens.length > 0 ? shared / sampleTokens.length : 0;
    const lengthRatio = Math.min(candidateLength, Array.from(sample.utterance).length) /
      Math.max(candidateLength, Array.from(sample.utterance).length, 1);
    const sampleScore = 0.65 * overlapRatio + 0.35 * lengthRatio;
    if (overlapRatio >= 0.3) {
      matchedPositiveSampleIds.push(sample.sampleId);
    }
    positiveSignal = Math.max(positiveSignal, sampleScore);
  }

  for (const sample of validated.negativeSamples) {
    const sampleTokens = extractChineseTokens(sample.utterance);
    const shared = countSharedTokens(candidateTokens, sampleTokens);
    const overlapRatio = candidateTokens.length > 0 ? shared / candidateTokens.length : 0;
    const sharedWithSample = sampleTokens.filter((token) => candidateTokenSet.has(token)).length;
    if (overlapRatio >= 0.5 || sharedWithSample >= 2) {
      matchedNegativeSampleIds.push(sample.sampleId);
      negativeSignal = Math.max(negativeSignal, overlapRatio);
    }
  }

  const positiveMeanLength = averageUtteranceLength(validated.positiveSamples.map((sample) => sample.utterance));
  const lengthDeviation = Math.abs(candidateLength - positiveMeanLength) / Math.max(positiveMeanLength, 1);
  if (lengthDeviation > 0.6) {
    reasonCodes.push("sentence_length_deviation");
  }
  if (matchedNegativeSampleIds.length > 0) {
    reasonCodes.push("negative_sample_overlap");
  }
  if (matchedPositiveSampleIds.length === 0) {
    reasonCodes.push("no_positive_sample_overlap");
  }

  const score = Math.round(
    Math.max(0, Math.min(100, 100 * positiveSignal - 35 * negativeSignal - 15 * Math.min(1, lengthDeviation))),
  );

  return VoiceConsistencyScoreSchema.parse({
    characterId: validated.characterId,
    score,
    matchedPositiveSampleIds,
    matchedNegativeSampleIds,
    averageSentenceLength: candidateLength,
    reasonCodes,
  });
}
