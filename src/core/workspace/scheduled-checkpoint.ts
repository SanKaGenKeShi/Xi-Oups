import { z } from "zod";

export const ScheduledCheckpointPolicySchema = z.strictObject({
  intervalMinutes: z.number().int().positive(),
  onlyWhenSceneDirty: z.boolean().prefault(true),
  excludeLockedSnapshots: z.boolean().prefault(true),
});
export type ScheduledCheckpointPolicy = z.infer<typeof ScheduledCheckpointPolicySchema>;

export const ScheduledCheckpointPolicyDocumentSchema = z.strictObject({
  version: z.literal(1),
  policy: ScheduledCheckpointPolicySchema,
  lastCheckpointAt: z.string().nullable().prefault(null),
});
export type ScheduledCheckpointPolicyDocument = z.infer<typeof ScheduledCheckpointPolicyDocumentSchema>;

export type ScheduledCheckpointState =
  | "disabled"
  | "waiting_for_first_checkpoint"
  | "scene_clean"
  | "waiting_for_interval"
  | "due"
  | "invalid_state";

export interface ScheduledCheckpointStatus {
  state: ScheduledCheckpointState;
  shouldCreate: boolean;
  remainingMs: number | null;
  nextCheckpointAt: string | null;
}

export interface ScheduledCheckpointDecision {
  shouldCreate: boolean;
  reason: "due" | "not_due" | "scene_clean" | "no_interval" | "invalid_timestamps";
}

export interface ScheduledCheckpointEvaluationInput {
  policy: ScheduledCheckpointPolicy;
  lastCheckpointAt: string | null;
  now: string;
  sceneDirty: boolean;
  lockedCount: number;
  enabled?: boolean;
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

/** 与 shouldCreateScheduledCheckpoint 共用同一判定，并把等待原因拆成可展示状态。 */
export function evaluateScheduledCheckpointStatus(
  input: ScheduledCheckpointEvaluationInput,
): ScheduledCheckpointStatus {
  if (input.enabled === false) {
    return { state: "disabled", shouldCreate: false, remainingMs: null, nextCheckpointAt: null };
  }
  const decision = shouldCreateScheduledCheckpoint(
    input.policy,
    input.lastCheckpointAt,
    input.now,
    input.sceneDirty,
    input.lockedCount,
  );
  if (decision.reason === "invalid_timestamps") {
    return { state: "invalid_state", shouldCreate: false, remainingMs: null, nextCheckpointAt: null };
  }
  if (input.lastCheckpointAt === null) {
    return {
      state: "waiting_for_first_checkpoint",
      shouldCreate: false,
      remainingMs: null,
      nextCheckpointAt: null,
    };
  }
  const lastMs = Date.parse(input.lastCheckpointAt);
  const intervalMs = input.policy.intervalMinutes * 60 * 1000;
  const nextCheckpointAt = new Date(lastMs + intervalMs).toISOString();
  if (decision.reason === "scene_clean") {
    return { state: "scene_clean", shouldCreate: false, remainingMs: null, nextCheckpointAt };
  }
  if (decision.shouldCreate) {
    return { state: "due", shouldCreate: true, remainingMs: 0, nextCheckpointAt };
  }
  return {
    state: "waiting_for_interval",
    shouldCreate: false,
    remainingMs: Math.max(0, lastMs + intervalMs - Date.parse(input.now)),
    nextCheckpointAt,
  };
}

export function parseScheduledCheckpointPolicyDocument(
  input: unknown,
): { ok: true; value: ScheduledCheckpointPolicyDocument } | { ok: false; error: string } {
  const parsed = ScheduledCheckpointPolicyDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((issue) => issue.message).join("；"),
    };
  }
  return { ok: true, value: parsed.data };
}

export function serializeScheduledCheckpointPolicyDocument(
  policy: ScheduledCheckpointPolicy,
  lastCheckpointAt: string | null,
): ScheduledCheckpointPolicyDocument {
  return ScheduledCheckpointPolicyDocumentSchema.parse({
    version: 1,
    policy,
    lastCheckpointAt,
  });
}

export function updateScheduledCheckpointPolicy(
  document: ScheduledCheckpointPolicyDocument,
  patch: Partial<ScheduledCheckpointPolicy>,
): ScheduledCheckpointPolicyDocument {
  return serializeScheduledCheckpointPolicyDocument(
    { ...document.policy, ...patch },
    document.lastCheckpointAt,
  );
}

export function recordScheduledCheckpoint(
  document: ScheduledCheckpointPolicyDocument,
  checkpointAt: string,
): ScheduledCheckpointPolicyDocument {
  const checkpointMs = Date.parse(checkpointAt);
  const lastMs = document.lastCheckpointAt === null ? NaN : Date.parse(document.lastCheckpointAt);
  // 事件日志时间不回退：早于或等于上次打点时间的时间戳不推进持久化状态。
  if (!Number.isFinite(checkpointMs) || (Number.isFinite(lastMs) && checkpointMs <= lastMs)) {
    return document;
  }
  return serializeScheduledCheckpointPolicyDocument(document.policy, checkpointAt);
}

export const DEFAULT_SCHEDULED_CHECKPOINT_POLICY: ScheduledCheckpointPolicy =
  ScheduledCheckpointPolicySchema.parse({
    intervalMinutes: 15,
    onlyWhenSceneDirty: true,
    excludeLockedSnapshots: true,
  });

export function createDefaultScheduledCheckpointPolicyDocument(): ScheduledCheckpointPolicyDocument {
  return serializeScheduledCheckpointPolicyDocument(DEFAULT_SCHEDULED_CHECKPOINT_POLICY, null);
}
