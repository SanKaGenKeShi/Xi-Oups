import { z } from "zod";

export const ScheduledCheckpointPolicySchema = z.strictObject({
  intervalMinutes: z.number().int().positive(),
  onlyWhenSceneDirty: z.boolean().prefault(true),
  excludeLockedSnapshots: z.boolean().prefault(true),
});
export type ScheduledCheckpointPolicy = z.infer<typeof ScheduledCheckpointPolicySchema>;

export interface ScheduledCheckpointDecision {
  shouldCreate: boolean;
  reason: "due" | "not_due" | "scene_clean" | "no_interval" | "invalid_timestamps";
}

export function shouldCreateScheduledCheckpoint(
  policy: ScheduledCheckpointPolicy,
  lastCheckpointAt: string | null,
  now: string,
  sceneDirty: boolean,
  lockedCount: number,
): ScheduledCheckpointDecision {
  const validatedPolicy = ScheduledCheckpointPolicySchema.parse(policy);
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) {
    return { shouldCreate: false, reason: "invalid_timestamps" };
  }
  const lastMs = lastCheckpointAt === null ? NaN : Date.parse(lastCheckpointAt);
  if (lastCheckpointAt !== null && !Number.isFinite(lastMs)) {
    return { shouldCreate: false, reason: "invalid_timestamps" };
  }

  // 无上一次打点时，定时策略不立即触发，避免刚建作品就产生空快照。
  if (lastCheckpointAt === null) {
    return { shouldCreate: false, reason: "not_due" };
  }
  if (validatedPolicy.onlyWhenSceneDirty && !sceneDirty) {
    return { shouldCreate: false, reason: "scene_clean" };
  }
  if (lastMs > nowMs || lockedCount < 0) {
    return { shouldCreate: false, reason: "invalid_timestamps" };
  }

  const intervalMs = validatedPolicy.intervalMinutes * 60 * 1000;
  if (nowMs - lastMs < intervalMs) {
    return { shouldCreate: false, reason: "not_due" };
  }
  return { shouldCreate: true, reason: "due" };
}

export const DEFAULT_SCHEDULED_CHECKPOINT_POLICY: ScheduledCheckpointPolicy =
  ScheduledCheckpointPolicySchema.parse({
    intervalMinutes: 15,
    onlyWhenSceneDirty: true,
    excludeLockedSnapshots: true,
  });
