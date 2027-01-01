import { z } from "zod";
import {
  IncrementalFactKindSchema,
  validateIncrementalFact,
} from "../consistency/incremental-fact-validator";
import {
  IncrementalFactProposalSchema,
  buildIncrementalFactFromProposal,
  validateIncrementalFactProposal,
} from "../character/incremental-fact-proposals";

export const ExtractionQueueEntityKindSchema = z.enum([
  "character_card",
  "scene_card",
  "prop_card",
  "location_card",
  "foreshadow",
  "timeline_event",
]);
export type ExtractionQueueEntityKind = z.infer<typeof ExtractionQueueEntityKindSchema>;

export const ExtractionQueueEntryStatusSchema = z.literal("pending_confirmation");
export type ExtractionQueueEntryStatus = z.infer<typeof ExtractionQueueEntryStatusSchema>;

export const ExtractionNarrativeAnchorSchema = z.strictObject({
  sceneId: z.string().min(1),
  narrativeOrder: z.number().int().nonnegative(),
});
export type ExtractionNarrativeAnchor = z.infer<typeof ExtractionNarrativeAnchorSchema>;

export const ExtractionClaimSchema = z.strictObject({
  claimId: z.string().min(1),
  entityKind: ExtractionQueueEntityKindSchema,
  entityId: z.string().min(1).nullable(),
  entityName: z.string().min(1),
  characterId: z.string().min(1).nullable(),
  claim: z.string().min(1),
  factKind: IncrementalFactKindSchema,
  narrativeAnchor: ExtractionNarrativeAnchorSchema.nullable(),
});
export type ExtractionClaim = z.infer<typeof ExtractionClaimSchema>;

export const ExtractionResultSchema = z.strictObject({
  operationId: z.string().min(1),
  snapshotId: z.string().min(1),
  claims: z.array(ExtractionClaimSchema),
});
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

export const PendingQueueEntrySchema = z.strictObject({
  entryId: z.string().min(1),
  operationId: z.string().min(1),
  snapshotId: z.string().min(1),
  entityKind: ExtractionQueueEntityKindSchema,
  entityId: z.string().min(1).nullable(),
  entityName: z.string().min(1),
  claimText: z.string().min(1),
  factKind: IncrementalFactKindSchema,
  narrativeAnchor: ExtractionNarrativeAnchorSchema,
  status: ExtractionQueueEntryStatusSchema,
  canWriteSourceOfTruth: z.literal(false),
});
export type PendingQueueEntry = z.infer<typeof PendingQueueEntrySchema>;

export const RejectedExtractionSchema = z.strictObject({
  claimId: z.string().min(1),
  entityKind: ExtractionQueueEntityKindSchema,
  claimText: z.string().min(1),
  reasonCode: z.string().min(1),
  reason: z.string().min(1),
});
export type RejectedExtraction = z.infer<typeof RejectedExtractionSchema>;

export const ExtractionQueueMappingSchema = z.strictObject({
  pendingEntries: z.array(PendingQueueEntrySchema),
  rejectedClaims: z.array(RejectedExtractionSchema),
});
export type ExtractionQueueMapping = z.infer<typeof ExtractionQueueMappingSchema>;

export const ExtractionProposalBatchSchema = z.strictObject({
  operationId: z.string().min(1),
  snapshotId: z.string().min(1),
  proposals: z.array(IncrementalFactProposalSchema),
});
export type ExtractionProposalBatch = z.infer<typeof ExtractionProposalBatchSchema>;

function describeProposalText(proposal: unknown): string {
  if (typeof proposal !== "object" || proposal === null) {
    return "未通过校验的增量事实提案";
  }
  if ("description" in proposal && typeof proposal.description === "string") {
    return proposal.description;
  }
  const characterCard = "character_card" in proposal ? proposal.character_card : undefined;
  if (typeof characterCard !== "object" || characterCard === null) {
    return "未通过校验的增量事实提案";
  }
  if ("proposedValue" in characterCard && typeof characterCard.proposedValue === "string") {
    return characterCard.proposedValue;
  }
  if ("contradictingEvidence" in characterCard && typeof characterCard.contradictingEvidence === "string") {
    return characterCard.contradictingEvidence;
  }
  return "未通过校验的增量事实提案";
}

/**
 * 角色卡相关抽取复用 F2.12 闸门；其余实体也必须带叙事锚点并禁止性格与台词样本归纳；
 * 所有通过条目只进待确认队列，不直接改真源。
 */
export function mapExtractionResultsToPendingQueue(
  rawResult: ExtractionResult | ExtractionProposalBatch,
): ExtractionQueueMapping {
  const pendingEntries: PendingQueueEntry[] = [];
  const rejectedClaims: RejectedExtraction[] = [];

  if ("proposals" in rawResult) {
    const batch = ExtractionProposalBatchSchema.parse(rawResult);
    for (const rawProposal of batch.proposals) {
      const decision = validateIncrementalFactProposal(rawProposal);
      if (!decision.accepted) {
        const claimId =
          typeof rawProposal === "object" && rawProposal !== null && "proposalId" in rawProposal
            ? String(rawProposal.proposalId)
            : "invalid-proposal";
        rejectedClaims.push(
          RejectedExtractionSchema.parse({
            claimId,
            entityKind: "character_card",
            claimText: describeProposalText(rawProposal),
            reasonCode: decision.reasonCode,
            reason: decision.reason,
          }),
        );
        continue;
      }
      const proposal = decision.proposal;
      const fact = buildIncrementalFactFromProposal(proposal);
      if (fact.narrativeAnchor === undefined) {
        rejectedClaims.push(
          RejectedExtractionSchema.parse({
            claimId: proposal.proposalId,
            entityKind: proposal.entityKind,
            claimText: fact.claim,
            reasonCode: "missing-narrative-anchor",
            reason: "增量事实提案必须携带可用于待确认队列定位的叙事锚点",
          }),
        );
        continue;
      }
      pendingEntries.push(
        PendingQueueEntrySchema.parse({
          entryId: proposal.proposalId,
          operationId: batch.operationId,
          snapshotId: batch.snapshotId,
          entityKind: proposal.entityKind,
          entityId: proposal.characterId,
          entityName: proposal.characterId,
          claimText: fact.claim,
          factKind: fact.kind,
          narrativeAnchor: fact.narrativeAnchor,
          status: "pending_confirmation",
          canWriteSourceOfTruth: false,
        }),
      );
    }
    return ExtractionQueueMappingSchema.parse({ pendingEntries, rejectedClaims });
  }

  const validated = ExtractionResultSchema.parse(rawResult);
  for (const claim of validated.claims) {
    const factDecision = validateIncrementalFact({
      factId: claim.claimId,
      kind: claim.factKind,
      characterId: claim.characterId ?? claim.entityId ?? claim.entityName,
      claim: claim.claim,
      narrativeAnchor: claim.narrativeAnchor ?? undefined,
    });
    if (factDecision.status === "reject") {
      rejectedClaims.push(
        RejectedExtractionSchema.parse({
          claimId: claim.claimId,
          entityKind: claim.entityKind,
          claimText: claim.claim,
          reasonCode: factDecision.reasonCode,
          reason: factDecision.reason,
        }),
      );
      continue;
    }

    const fallbackAnchor: ExtractionNarrativeAnchor =
      claim.narrativeAnchor ?? {
        sceneId: claim.entityId ?? claim.entityName,
        narrativeOrder: 0,
      };
    if (claim.narrativeAnchor === null && claim.entityKind !== "character_card") {
      rejectedClaims.push(
        RejectedExtractionSchema.parse({
          claimId: claim.claimId,
          entityKind: claim.entityKind,
          claimText: claim.claim,
          reasonCode: "missing-narrative-anchor",
          reason: `${claim.entityKind} 抽取条目必须锚定到具体场景与叙事位置`,
        }),
      );
      continue;
    }

    const anchor: ExtractionNarrativeAnchor = fallbackAnchor;

    pendingEntries.push(
      PendingQueueEntrySchema.parse({
        entryId: claim.claimId,
        operationId: validated.operationId,
        snapshotId: validated.snapshotId,
        entityKind: claim.entityKind,
        entityId: claim.entityId,
        entityName: claim.entityName,
        claimText: claim.claim,
        factKind: factDecision.kind,
        narrativeAnchor: anchor,
        status: "pending_confirmation",
        canWriteSourceOfTruth: false,
      }),
    );
  }

  return ExtractionQueueMappingSchema.parse({ pendingEntries, rejectedClaims });
}
