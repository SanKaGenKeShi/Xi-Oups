import { z } from "zod";
import {
  IncrementalFactKindSchema,
  validateIncrementalFact,
  type IncrementalFactKind,
} from "../consistency/incremental-fact-validator";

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

export const ExtractionClaimSchema = z.strictObject({
  claimId: z.string().min(1),
  entityKind: ExtractionQueueEntityKindSchema,
  entityId: z.string().min(1).nullable(),
  entityName: z.string().min(1),
  characterId: z.string().min(1).nullable(),
  claim: z.string().min(1),
  factKind: z.string().min(1),
  narrativeAnchor: z
    .strictObject({
      sceneId: z.string().min(1),
      narrativeOrder: z.number().int().nonnegative(),
    })
    .nullable(),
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
  narrativeAnchor: ExtractionClaimSchema.shape.narrativeAnchor,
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

/**
 * 角色卡相关抽取复用 F2.12 闸门；场景卡、道具卡、地点卡、伏笔与时间线事件也必须带叙事锚点，
 * 且同样禁止性格与台词样本归纳；所有通过条目只进待确认队列，不直接改真源。
 */
export function mapExtractionResultsToPendingQueue(
  result: ExtractionResult,
): ExtractionQueueMapping {
  const validated = ExtractionResultSchema.parse(result);
  const pendingEntries: PendingQueueEntry[] = [];
  const rejectedClaims: RejectedExtraction[] = [];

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

    if (claim.entityKind !== "character_card" && claim.narrativeAnchor === null) {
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

    pendingEntries.push(
      PendingQueueEntrySchema.parse({
        entryId: claim.claimId,
        operationId: validated.operationId,
        snapshotId: validated.snapshotId,
        entityKind: claim.entityKind,
        entityId: claim.entityId,
        entityName: claim.entityName,
        claimText: claim.claim,
        factKind: factDecision.kind as IncrementalFactKind,
        narrativeAnchor: claim.narrativeAnchor,
        status: "pending_confirmation",
        canWriteSourceOfTruth: false,
      }),
    );
  }

  return ExtractionQueueMappingSchema.parse({ pendingEntries, rejectedClaims });
}
