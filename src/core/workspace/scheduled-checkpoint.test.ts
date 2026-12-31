import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
  ScheduledCheckpointPolicySchema,
  shouldCreateScheduledCheckpoint,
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
