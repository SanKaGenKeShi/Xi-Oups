import { z } from "zod";
import { NodeStatusSchema } from "./project-model";
import type { NodeStatus } from "./project-model";

const StableIdSchema = z.uuidv7();

export const ExistingSnapshotSchema = z.object({
  snapshotId: StableIdSchema,
  nodeId: StableIdSchema,
  contentHash: z.string().min(1),
  label: z.string().prefault(""),
  createdAt: z.iso.datetime(),
});
export type ExistingSnapshot = z.infer<typeof ExistingSnapshotSchema>;

export const FinalizationTransitionSchema = z.object({
  nodeId: StableIdSchema,
  previousStatus: NodeStatusSchema,
  nextStatus: NodeStatusSchema,
  contentHash: z.string().min(1),
});
export type FinalizationTransition = z.infer<typeof FinalizationTransitionSchema>;

export interface FinalizationSnapshotDecision {
  shouldCreateSnapshot: boolean;
  reason: "finalized" | "already_snapped" | "not_finalization";
  duplicateSnapshotId: string | null;
}

export interface FinalizationSnapshotPlan {
  decision: FinalizationSnapshotDecision;
  label: string;
  contentHash: string;
}

export const FINALIZED_STATUS: NodeStatus = "finalized";

function isEnteringFinalized(transition: FinalizationTransition): boolean {
  return (
    transition.previousStatus !== FINALIZED_STATUS &&
    transition.nextStatus === FINALIZED_STATUS
  );
}

export function shouldCreateFinalizationSnapshot(
  transition: FinalizationTransition,
  snapshots: readonly ExistingSnapshot[],
): FinalizationSnapshotDecision {
  if (!isEnteringFinalized(transition)) {
    return {
      shouldCreateSnapshot: false,
      reason: "not_finalization",
      duplicateSnapshotId: null,
    };
  }

  const matchingSnapshot = snapshots.find(
    (snapshot) =>
      snapshot.nodeId === transition.nodeId &&
      snapshot.contentHash === transition.contentHash,
  );
  if (matchingSnapshot) {
    return {
      shouldCreateSnapshot: false,
      reason: "already_snapped",
      duplicateSnapshotId: matchingSnapshot.snapshotId,
    };
  }

  return {
    shouldCreateSnapshot: true,
    reason: "finalized",
    duplicateSnapshotId: null,
  };
}

export function planFinalizationSnapshot(
  transition: FinalizationTransition,
  snapshots: readonly ExistingSnapshot[],
  displayTitle: string,
): FinalizationSnapshotPlan {
  const decision = shouldCreateFinalizationSnapshot(transition, snapshots);
  return {
    decision,
    label: `定稿前快照：${displayTitle}`,
    contentHash: transition.contentHash,
  };
}
