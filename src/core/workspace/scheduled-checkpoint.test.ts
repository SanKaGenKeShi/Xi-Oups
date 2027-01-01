import { describe, expect, it } from "vitest";
import {
  createDefaultScheduledCheckpointPolicyDocument,
  DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
  evaluateScheduledCheckpointStatus,
  ScheduledCheckpointPolicySchema,
  parseScheduledCheckpointPolicyDocument,
  recordScheduledCheckpoint,
  serializeScheduledCheckpointPolicyDocument,
  shouldCreateScheduledCheckpoint,
  updateScheduledCheckpointPolicy,
} from "./scheduled-checkpoint";

const LAST_AT = "2027-01-01T08:00:00.000Z";

describe("ScheduledCheckpointPolicySchema", () => {
  it("提供默认定时策略并拒绝非正间隔", () => {
    expect(DEFAULT_SCHEDULED_CHECKPOINT_POLICY).toEqual({
      intervalMinutes: 15,
      onlyWhenSceneDirty: true,
      excludeLockedSnapshots: true,
    });
    expect(ScheduledCheckpointPolicySchema.safeParse({ intervalMinutes: 0 }).success).toBe(false);
    expect(ScheduledCheckpointPolicySchema.safeParse({ intervalMinutes: 30.5 }).success).toBe(false);
  });
});

describe("shouldCreateScheduledCheckpoint", () => {
  it("间隔届满且场景有修改时触发打点", () => {
    expect(
      shouldCreateScheduledCheckpoint(
        { intervalMinutes: 15, onlyWhenSceneDirty: true, excludeLockedSnapshots: true },
        LAST_AT,
        "2027-01-01T08:15:00.000Z",
        true,
        0,
      ),
    ).toEqual({ shouldCreate: true, reason: "due" });
  });

  it("间隔未满时不触发，仅场景修改策略为假时可无条件按间隔触发", () => {
    expect(
      shouldCreateScheduledCheckpoint(
        DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        LAST_AT,
        "2027-01-01T08:14:59.000Z",
        true,
        0,
      ),
    ).toEqual({ shouldCreate: false, reason: "not_due" });

    expect(
      shouldCreateScheduledCheckpoint(
        { intervalMinutes: 15, onlyWhenSceneDirty: false, excludeLockedSnapshots: true },
        LAST_AT,
        "2027-01-01T08:20:00.000Z",
        false,
        0,
      ),
    ).toEqual({ shouldCreate: true, reason: "due" });
  });

  it("仅场景修改后触发时，场景干净不触发", () => {
    expect(
      shouldCreateScheduledCheckpoint(
        DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        LAST_AT,
        "2027-01-01T09:00:00.000Z",
        false,
        0,
      ),
    ).toEqual({ shouldCreate: false, reason: "scene_clean" });
  });

  it("无上次打点时间与非法时间戳均不触发", () => {
    expect(
      shouldCreateScheduledCheckpoint(
        DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        null,
        "2027-01-01T09:00:00.000Z",
        true,
        0,
      ),
    ).toEqual({ shouldCreate: false, reason: "not_due" });

    expect(
      shouldCreateScheduledCheckpoint(
        DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        "not-a-date",
        "2027-01-01T09:00:00.000Z",
        true,
        0,
      ),
    ).toEqual({ shouldCreate: false, reason: "invalid_timestamps" });
  });
});

describe("定时打点策略持久化与状态计算", () => {
  it("序列化、解析与编辑策略文档时保留 lastCheckpointAt", () => {
    const created = createDefaultScheduledCheckpointPolicyDocument();
    expect(created).toEqual({
      version: 1,
      policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
      lastCheckpointAt: null,
    });
    const updated = updateScheduledCheckpointPolicy(created, { intervalMinutes: 30 });
    expect(updated.policy.intervalMinutes).toBe(30);
    const recorded = recordScheduledCheckpoint(updated, "2027-01-01T08:30:00.000Z");
    expect(parseScheduledCheckpointPolicyDocument(recorded)).toEqual({ ok: true, value: recorded });
    expect(parseScheduledCheckpointPolicyDocument({ version: 2 }).ok).toBe(false);
  });

  it("打点时间不回退，且不覆盖更晚的持久化时间", () => {
    const initial = serializeScheduledCheckpointPolicyDocument(
      DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
      "2027-01-01T08:00:00.000Z",
    );
    expect(recordScheduledCheckpoint(initial, "2027-01-01T07:59:00.000Z")).toBe(initial);
    expect(recordScheduledCheckpoint(initial, "2027-01-01T08:00:00.000Z")).toBe(initial);
    expect(recordScheduledCheckpoint(initial, "2027-01-01T08:15:00.000Z").lastCheckpointAt)
      .toBe("2027-01-01T08:15:00.000Z");
  });

  it("场景 dirty 时按间隔给出 due、等待与下次打点时间", () => {
    const status = evaluateScheduledCheckpointStatus({
      policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
      lastCheckpointAt: LAST_AT,
      now: "2027-01-01T08:10:00.000Z",
      sceneDirty: true,
      lockedCount: 0,
    });
    expect(status).toEqual({
      state: "waiting_for_interval",
      shouldCreate: false,
      remainingMs: 5 * 60 * 1000,
      nextCheckpointAt: "2027-01-01T08:15:00.000Z",
    });

    expect(
      evaluateScheduledCheckpointStatus({
        policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        lastCheckpointAt: LAST_AT,
        now: "2027-01-01T08:15:00.000Z",
        sceneDirty: true,
        lockedCount: 0,
      }).state,
    ).toBe("due");

    expect(
      evaluateScheduledCheckpointStatus({
        policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        lastCheckpointAt: LAST_AT,
        now: "2027-01-01T08:15:00.000Z",
        sceneDirty: false,
        lockedCount: 0,
      }).state,
    ).toBe("scene_clean");
  });

  it("禁用策略、首次打点前与非法时间戳给出稳定状态", () => {
    expect(
      evaluateScheduledCheckpointStatus({
        policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        lastCheckpointAt: LAST_AT,
        now: "2027-01-01T08:15:00.000Z",
        sceneDirty: true,
        lockedCount: 0,
        enabled: false,
      }).state,
    ).toBe("disabled");
    expect(
      evaluateScheduledCheckpointStatus({
        policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        lastCheckpointAt: null,
        now: "2027-01-01T08:15:00.000Z",
        sceneDirty: true,
        lockedCount: 0,
      }).state,
    ).toBe("waiting_for_first_checkpoint");
    expect(
      evaluateScheduledCheckpointStatus({
        policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
        lastCheckpointAt: "invalid",
        now: "2027-01-01T08:15:00.000Z",
        sceneDirty: true,
        lockedCount: 0,
      }).state,
    ).toBe("invalid_state");
  });
});
