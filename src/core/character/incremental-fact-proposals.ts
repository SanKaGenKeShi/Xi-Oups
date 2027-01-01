import { z } from "zod";
import {
  IncrementalFactKindSchema,
  validateIncrementalFact,
  type IncrementalFact,
  type RejectionReasonCode,
} from "../consistency/incremental-fact-validator";
import { NarrativeOrderSchema, StoryTimeKeySchema } from "../storytime/story-time-key";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export { IncrementalFactKindSchema };
export type IncrementalFactProposalKind = z.infer<typeof IncrementalFactKindSchema>;

export const ProposalEntityKindSchema = z.literal("character_card");
export type ProposalEntityKind = z.infer<typeof ProposalEntityKindSchema>;

export const NarrativeAnchorSchema = z.object({
  sceneId: z.string().min(1),
  narrativeOrder: NarrativeOrderSchema,
  storyTimeKey: StoryTimeKeySchema.optional(),
  quote: z.string().prefault(""),
});
export type NarrativeAnchor = z.infer<typeof NarrativeAnchorSchema>;

const PendingStatusSchema = z.literal("pending_confirmation").prefault("pending_confirmation");
const NoSourceWriteSchema = z.literal(false).prefault(false);

export const IdentityAdditionProposalSchema = z.object({
  proposalId: StableIdSchema,
  kind: z.literal("identity-addition"),
  entityKind: ProposalEntityKindSchema.prefault("character_card"),
  characterId: StableIdSchema,
  field: NonEmptyTextSchema,
  proposedValue: NonEmptyTextSchema,
  evidenceQuote: z.string().prefault(""),
  narrativeAnchor: NarrativeAnchorSchema.optional(),
  riskLevel: z.enum(["low", "high"]).prefault("high"),
  status: PendingStatusSchema,
  canWriteSourceOfTruth: NoSourceWriteSchema,
});
export type IdentityAdditionProposal = z.infer<typeof IdentityAdditionProposalSchema>;

export const AnchoredStateChangeProposalSchema = z.object({
  proposalId: StableIdSchema,
  kind: z.literal("anchored-state-change"),
  entityKind: ProposalEntityKindSchema.prefault("character_card"),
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
  status: PendingStatusSchema,
  canWriteSourceOfTruth: NoSourceWriteSchema,
});
export type AnchoredStateChangeProposal = z.infer<typeof AnchoredStateChangeProposalSchema>;

export const CardContradictionProposalSchema = z.object({
  proposalId: StableIdSchema,
  kind: z.literal("card-contradiction"),
  entityKind: ProposalEntityKindSchema.prefault("character_card"),
  characterId: StableIdSchema,
  cardFieldPath: NonEmptyTextSchema,
  cardValue: z.string(),
  contradictingEvidence: NonEmptyTextSchema,
  narrativeAnchor: NarrativeAnchorSchema,
  riskLevel: z.enum(["low", "high"]).prefault("high"),
  status: PendingStatusSchema,
  canWriteSourceOfTruth: NoSourceWriteSchema,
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
  | { accepted: false; reasonCode: RejectionReasonCode; reason: string };

function proposalClaimText(proposal: IncrementalFactProposal): string {
  if (proposal.kind === "identity-addition") {
    return `${proposal.field}：${proposal.proposedValue}`;
  }
  return proposal.kind === "anchored-state-change"
    ? proposal.description
    : proposal.contradictingEvidence;
}

function proposalAnchor(
  proposal: IncrementalFactProposal,
): IncrementalFact["narrativeAnchor"] {
  const anchor =
    proposal.kind === "identity-addition"
      ? proposal.narrativeAnchor
      : proposal.narrativeAnchor;
  return anchor === undefined
    ? undefined
    : { sceneId: anchor.sceneId, narrativeOrder: anchor.narrativeOrder };
}

/** 提案与待确认队列共用 F2.12 闸门，避免两处各自维护放行类别与归纳禁用词。 */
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
      !IncrementalFactKindSchema.safeParse(candidate.kind).success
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
  const decision = validateIncrementalFact({
    factId: proposal.proposalId,
    kind: proposal.kind,
    characterId: proposal.characterId,
    claim: proposalClaimText(proposal),
    narrativeAnchor: proposalAnchor(proposal),
  });
  if (decision.status === "reject") {
    return { accepted: false, reasonCode: decision.reasonCode, reason: decision.reason };
  }
  return { accepted: true, proposal };
}

export function buildIncrementalFactFromProposal(
  proposal: IncrementalFactProposal,
): IncrementalFact {
  return {
    factId: proposal.proposalId,
    kind: proposal.kind,
    characterId: proposal.characterId,
    claim: proposalClaimText(proposal),
    narrativeAnchor: proposalAnchor(proposal),
  };
}
