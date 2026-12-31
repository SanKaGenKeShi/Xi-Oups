import { z } from "zod";
import { ForeshadowAnchorSchema } from "./scene-card";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const ForeshadowTypeSchema = z.enum([
  "key",
  "misdirection",
  "red_herring",
  "chekhov_gun",
  "callback",
]);
export type ForeshadowType = z.infer<typeof ForeshadowTypeSchema>;

export const ForeshadowStatusSchema = z.enum(["planted", "recovered", "abandoned"]);
export type ForeshadowStatus = z.infer<typeof ForeshadowStatusSchema>;

export const ForeshadowEntrySchema = z.object({
  foreshadowId: StableIdSchema,
  type: ForeshadowTypeSchema,
  description: NonEmptyTextSchema,
  plantedAt: ForeshadowAnchorSchema,
  expectedRecoveryAt: ForeshadowAnchorSchema.nullable().prefault(null),
  actualRecoveryAt: ForeshadowAnchorSchema.nullable().prefault(null),
  recoveryDescription: z.string().prefault(""),
  status: ForeshadowStatusSchema.prefault("planted"),
});
export type ForeshadowEntry = z.infer<typeof ForeshadowEntrySchema>;

export interface UnresolvedForeshadow {
  entry: ForeshadowEntry;
  elapsedNarrativePositions: number;
}

export function listUnresolvedForeshadows(
  entries: readonly ForeshadowEntry[],
  currentNarrativeOrder: number,
): UnresolvedForeshadow[] {
  return entries
    .filter((entry) => entry.actualRecoveryAt === null && entry.status !== "abandoned")
    .map((entry) => ({
      entry,
      elapsedNarrativePositions: Math.max(
        0,
        currentNarrativeOrder - entry.plantedAt.narrativeOrder,
      ),
    }))
    .sort(
      (left, right) =>
        left.entry.plantedAt.narrativeOrder - right.entry.plantedAt.narrativeOrder ||
        left.entry.foreshadowId.localeCompare(right.entry.foreshadowId),
    );
}

export interface OverdueForeshadow {
  entry: ForeshadowEntry;
  overdueByNarrativePositions: number;
}

export function detectOverdueForeshadows(
  entries: readonly ForeshadowEntry[],
  currentNarrativeOrder: number,
  maxNarrativePositions: number,
): OverdueForeshadow[] {
  if (maxNarrativePositions < 0) {
    return [];
  }
  return listUnresolvedForeshadows(entries, currentNarrativeOrder)
    .filter(
      (unresolved) =>
        unresolved.elapsedNarrativePositions > maxNarrativePositions ||
        (unresolved.entry.expectedRecoveryAt !== null &&
          currentNarrativeOrder > unresolved.entry.expectedRecoveryAt.narrativeOrder),
    )
    .map((unresolved) => ({
      entry: unresolved.entry,
      overdueByNarrativePositions:
        unresolved.elapsedNarrativePositions - maxNarrativePositions,
    }));
}

export type RecoveryContradictionKind =
  | "recovery_before_planting"
  | "expected_after_actual_recovery"
  | "recovery_after_abandonment"
  | "status_actual_recovery_mismatch";

export interface RecoveryContradiction {
  foreshadowId: string;
  kind: RecoveryContradictionKind;
  reason: string;
}

export function detectRecoveryContradiction(
  entry: ForeshadowEntry,
): RecoveryContradiction[] {
  const contradictions: RecoveryContradiction[] = [];
  const report = (kind: RecoveryContradictionKind, reason: string): void => {
    contradictions.push({ foreshadowId: entry.foreshadowId, kind, reason });
  };

  if (entry.actualRecoveryAt !== null) {
    if (entry.actualRecoveryAt.narrativeOrder < entry.plantedAt.narrativeOrder) {
      report("recovery_before_planting", "回收点早于埋设点");
    }
    if (
      entry.expectedRecoveryAt !== null &&
      entry.expectedRecoveryAt.narrativeOrder < entry.actualRecoveryAt.narrativeOrder
    ) {
      report("expected_after_actual_recovery", "预期回收点晚于实际回收点");
    }
    if (entry.status === "abandoned") {
      report("recovery_after_abandonment", "已标废弃却仍填写实际回收点");
    }
    if (entry.status === "planted") {
      report("status_actual_recovery_mismatch", "已有实际回收点却仍标为未回收");
    }
  } else if (entry.status === "recovered") {
    report("status_actual_recovery_mismatch", "标为已回收却缺少实际回收点");
  }

  return contradictions;
}

export function detectAllRecoveryContradictions(
  entries: readonly ForeshadowEntry[],
): RecoveryContradiction[] {
  return entries.flatMap((entry) => detectRecoveryContradiction(entry));
}
