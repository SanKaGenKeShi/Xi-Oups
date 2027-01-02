import { z } from "zod";
import { SuggestionBlockSchema, type SuggestionBlock } from "../diff";
import { buildGenerationPrompt } from "./generation-modes";

export const MultiCandidateRequestSchema = z.strictObject({
  operationId: z.uuidv7(),
  sceneId: z.uuidv7(),
  originalText: z.string(),
  mode: z.literal("multi-candidate"),
  characterSheet: z.string(),
  candidateCount: z.number().int().min(2).max(5).prefault(3),
});
export type MultiCandidateRequest = z.infer<typeof MultiCandidateRequestSchema>;

export const CandidateEvaluationSchema = z.strictObject({
  rank: z.number().int().positive(),
  label: z.string().min(1),
  text: z.string().min(1),
  characterCount: z.number().int().positive(),
  status: z.literal("pending_confirmation"),
});
export type CandidateEvaluation = z.infer<typeof CandidateEvaluationSchema>;

export const MultiCandidateEvaluationSchema = z.strictObject({
  operationId: z.string().min(1),
  sceneId: z.string().min(1),
  mode: z.literal("multi-candidate"),
  systemPrompt: z.string().min(1),
  wrappedManuscript: z.string(),
  wrapperDelimiter: z.string().min(1),
  candidates: z.array(CandidateEvaluationSchema).min(2).max(5),
  suggestionBlocks: z.array(SuggestionBlockSchema).min(2).max(5),
  status: z.literal("pending_confirmation"),
  canWriteSourceOfTruth: z.literal(false),
});
export type MultiCandidateEvaluation = z.infer<typeof MultiCandidateEvaluationSchema>;

const CANDIDATE_LABELS: readonly string[] = ["候选甲", "候选乙", "候选丙", "候选丁", "候选戊"];

/**
 * F8.4 多候选并排求值：将一次模型输出按高熵分隔符拆成并排候选，附带确定性排序与
 * 待审阅建议块；所有候选均需人工裁决，绝不写进正文真源。
 */
export function evaluateMultiCandidates(
  request: MultiCandidateRequest,
  rawOutput: string,
): MultiCandidateEvaluation {
  const validated = MultiCandidateRequestSchema.parse(request);
  const candidateTexts = splitCandidateBlocks(rawOutput, validated.candidateCount);
  const promptBundle = buildGenerationPrompt({
    mode: validated.mode,
    sceneText: validated.originalText,
    characterSheet: validated.characterSheet,
    targetViewpointName: null,
    tenseTarget: null,
    emotionTarget: null,
    styleConstraints: [],
  });

  const candidates: CandidateEvaluation[] = candidateTexts.map((text, index) =>
    CandidateEvaluationSchema.parse({
      rank: index + 1,
      label: CANDIDATE_LABELS[index],
      text,
      characterCount: [...text].length,
      status: "pending_confirmation",
    }),
  );
  const suggestionBlocks: SuggestionBlock[] = candidates.map((candidate, index) =>
    SuggestionBlockSchema.parse({
      id: deterministicUuidV7(
        `${validated.operationId}:candidate:${index + 1}`,
        "6a9e4f2c-7b15-4f80-9b0d-3c2e1a4d5f60",
      ),
      sceneId: validated.sceneId,
      originalText: validated.originalText,
      suggestedText: candidate.text,
      status: "pending",
      origin: "ai",
      snapshotBeforeAcceptance: null,
      acceptedText: null,
    }),
  );

  return MultiCandidateEvaluationSchema.parse({
    operationId: validated.operationId,
    sceneId: validated.sceneId,
    mode: "multi-candidate",
    systemPrompt: promptBundle.systemPrompt,
    wrappedManuscript: promptBundle.wrappedManuscript,
    wrapperDelimiter: promptBundle.wrapperDelimiter,
    candidates,
    suggestionBlocks,
    status: "pending_confirmation",
    canWriteSourceOfTruth: false,
  });
}

function deterministicUuidV7(seed: string, namespace: string): string {
  let hash = 2166136261;
  for (const character of `${namespace}:${seed}`) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  let nonce = (hash >>> 0).toString(16).padStart(8, "0");
  while (nonce.length < 12) {
    hash = Math.imul(hash ^ 0x9e3779b9, 16777619);
    nonce += (hash >>> 0).toString(16).padStart(8, "0");
  }
  const millis = BigInt(Date.now());
  const timeHex = millis.toString(16).padStart(12, "0");
  const variant = (8 + ((hash >>> 16) & 0x3)).toString(16);
  return `${timeHex.slice(0, 8)}-${timeHex.slice(8, 12)}-7${nonce.slice(0, 3)}-${variant}${nonce.slice(3, 6)}-${nonce.slice(6, 12)}${nonce.slice(0, 6)}`;
}

function splitCandidateBlocks(rawOutput: string, candidateCount: number): string[] {
  const labeledMatches = [...rawOutput.matchAll(/^\s*候选\s*([甲乙丙丁戊1-5一二三四五])\s*[:：]\s*/gm)];
  let parts: string[];
  if (labeledMatches.length >= 2) {
    parts = labeledMatches.map((match, index) => {
      const start = (match.index ?? 0) + match[0].length;
      const end = index + 1 < labeledMatches.length ? labeledMatches[index + 1].index ?? rawOutput.length : rawOutput.length;
      return rawOutput.slice(start, end).trim();
    });
  } else {
    parts = rawOutput
      .split(/\n\s*---+\s*\n/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  if (parts.length < 2 || parts.length > candidateCount) {
    throw new Error(`多候选输出需包含 2 至 ${candidateCount} 个非空候选版本`);
  }
  return parts;
}
