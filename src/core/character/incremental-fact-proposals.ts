import { z } from "zod";
import { NarrativeOrderSchema, StoryTimeKeySchema } from "../storytime/story-time-key";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const IncrementalFactProposalKindSchema = z.enum([
  "identity-addition",
  "anchored-state-change",
  "card-contradiction",
]);
export type IncrementalFactProposalKind = z.infer<typeof IncrementalFactProposalKindSchema>;

export const NarrativeAnchorSchema = z.object({
  sceneId: StableIdSchema,
  narrativeOrder: NarrativeOrderSchema,
  storyTimeKey: StoryTimeKeySchema.optional(),
  quote: z.string().prefault(""),
});
export type NarrativeAnchor = z.infer<typeof NarrativeAnchorSchema>;

export const IdentityAdditionProposalSchema = z.object({
  proposalId: StableIdSchema,
  kind: z.literal("identity-addition"),
  characterId: StableIdSchema,
  field: NonEmptyTextSchema,
  proposedValue: NonEmptyTextSchema,
  evidenceQuote: z.string().prefault(""),
  riskLevel: z.enum(["low", "high"]).prefault("high"),
});
export type IdentityAdditionProposal = z.infer<typeof IdentityAdditionProposalSchema>;

export const AnchoredStateChangeProposalSchema = z.object({
  proposalId: StableIdSchema,
  kind: z.literal("anchored-state-change"),
  characterId: StableIdSchema,
  eventType: z.enum([
    "injury",
    "death",
    "location",
    "possession",
    "identity",
    "faction",
    "relation",
    "intel",
  ]),
  description: NonEmptyTextSchema,
  narrativeAnchor: NarrativeAnchorSchema,
  riskLevel: z.enum(["low", "high"]).prefault("high"),
});
export type AnchoredStateChangeProposal = z.infer<typeof AnchoredStateChangeProposalSchema>;

export const CardContradictionProposalSchema = z.object({
  proposalId: StableIdSchema,
  kind: z.literal("card-contradiction"),
  characterId: StableIdSchema,
  cardFieldPath: NonEmptyTextSchema,
  cardValue: z.string(),
  contradictingEvidence: NonEmptyTextSchema,
  narrativeAnchor: NarrativeAnchorSchema,
  riskLevel: z.enum(["low", "high"]).prefault("high"),
});
export type CardContradictionProposal = z.infer<typeof CardContradictionProposalSchema>;

export const IncrementalFactProposalSchema = z.discriminatedUnion("kind", [
  IdentityAdditionProposalSchema,
  AnchoredStateChangeProposalSchema,
  CardContradictionProposalSchema,
]);
export type IncrementalFactProposal = z.infer<typeof IncrementalFactProposalSchema>;

export const IncrementalFactProposalBatchSchema = z.object({
  sourceOperationId: StableIdSchema,
  proposals: z.array(IncrementalFactProposalSchema),
  rejectedGeneralizations: z.array(
    z.object({
      claim: NonEmptyTextSchema,
      reason: NonEmptyTextSchema,
    }),
  ),
});
export type IncrementalFactProposalBatch = z.infer<typeof IncrementalFactProposalBatchSchema>;

export type ProposalValidationResult =
  | { accepted: true; proposal: IncrementalFactProposal }
  | { accepted: false; reasonCode: "behavior-generalization" | "missing-narrative-anchor" | "disallowed-kind"; reason: string };

const GENERALIZATION_PATTERNS: readonly RegExp[] = [
  /压力下|会摔杯|摔杯|习惯|总是|每次|一律|经常|平时|向来|一贯|凡是|遇到.*就|一.*就|行为模式|决策模式|口癖|习惯动作/,
  /情绪反应|一被.*就|受到.*时会|感到.*时总|容易愤怒|容易紧张|情绪化|下意识.*反应/,
  /口吻|语气|说话风格|用词层级|句式偏好|台词风格|语言习惯|说话方式|讲话方式|语气偏/,
];

export function validateIncrementalFactProposal(
  candidate: unknown,
): ProposalValidationResult {
  const parsed = IncrementalFactProposalSchema.safeParse(candidate);
  if (!parsed.success) {
    if (
      typeof candidate === "object" &&
      candidate !== null &&
      "kind" in candidate &&
      typeof candidate.kind === "string" &&
      !["identity-addition", "anchored-state-change", "card-contradiction"].includes(
        candidate.kind,
      )
    ) {
      return {
        accepted: false,
        reasonCode: "disallowed-kind",
        reason: "F2.12 只接受新增身份事实、带叙事锚点的状态变更与卡面矛盾",
      };
    }
    return {
      accepted: false,
      reasonCode: "missing-narrative-anchor",
      reason: "增量事实建议缺少必要字段或叙事锚点",
    };
  }
  const proposal = parsed.data;
  const claimText =
    proposal.kind === "identity-addition"
      ? `${proposal.field}：${proposal.proposedValue}`
      : proposal.kind === "anchored-state-change"
        ? proposal.description
        : proposal.contradictingEvidence;

  for (const pattern of GENERALIZATION_PATTERNS) {
    if (pattern.test(claimText)) {
      return {
        accepted: false,
        reasonCode: "behavior-generalization",
        reason: "拒绝性格、行为、情绪反应与口吻归纳，F2.12 只报三类客观事实",
      };
    }
  }
  return { accepted: true, proposal };
}
