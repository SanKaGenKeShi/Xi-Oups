import { describe, expect, it } from "vitest";
import {
  planFinalizationSnapshot,
  shouldCreateFinalizationSnapshot,
} from "./finalization-policy";
import type { ExistingSnapshot, FinalizationTransition } from "./finalization-policy";

const NODE_ID = "01900000-0000-7000-8000-000000000081";
const SNAPSHOT_ID = "01900000-0000-7000-8000-000000000082";
const OTHER_SNAPSHOT_ID = "01900000-0000-7000-8000-000000000083";

function createTransition(overrides: Partial<FinalizationTransition> = {}): FinalizationTransition {
  return {
    nodeId: NODE_ID,
    previousStatus: "revising",
    nextStatus: "finalized",
    contentHash: "sha256:aaa111",
    ...overrides,
  };
}

function createSnapshot(overrides: Partial<ExistingSnapshot> = {}): ExistingSnapshot {
  return {
    snapshotId: SNAPSHOT_ID,
    nodeId: NODE_ID,
    contentHash: "sha256:aaa111",
    label: "定稿前快照：沈砚叩门",
    createdAt: "2027-01-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("shouldCreateFinalizationSnapshot", () => {
  it("进入定稿且无同哈希快照时触发自动快照", () => {
    const decision = shouldCreateFinalizationSnapshot(createTransition(), []);
    expect(decision).toEqual({
      shouldCreateSnapshot: true,
      reason: "finalized",
      duplicateSnapshotId: null,
    });
  });

  it("已有同哈希快照时跳过，保证幂等", () => {
    const decision = shouldCreateFinalizationSnapshot(
      createTransition(),
      [createSnapshot()],
    );
    expect(decision.shouldCreateSnapshot).toBe(false);
    expect(decision.reason).toBe("already_snapped");
    expect(decision.duplicateSnapshotId).toBe(SNAPSHOT_ID);
  });

  it("同哈希但属于其他节点或其他内容时不跳过", () => {
    const otherNodeSnapshot = createSnapshot({
      nodeId: "01900000-0000-7000-8000-000000000084",
    });
    const otherHashSnapshot = createSnapshot({
      snapshotId: OTHER_SNAPSHOT_ID,
      contentHash: "sha256:bbb222",
    });
    expect(
      shouldCreateFinalizationSnapshot(createTransition(), [otherNodeSnapshot]).shouldCreateSnapshot,
    ).toBe(true);
    expect(
      shouldCreateFinalizationSnapshot(createTransition(), [otherHashSnapshot]).shouldCreateSnapshot,
    ).toBe(true);
  });

  it("非进入定稿的状态流转不触发", () => {
    expect(
      shouldCreateFinalizationSnapshot(
        createTransition({ previousStatus: "finalized", nextStatus: "revising" }),
        [],
      ),
    ).toEqual({
      shouldCreateSnapshot: false,
      reason: "not_finalization",
      duplicateSnapshotId: null,
    });
    expect(
      shouldCreateFinalizationSnapshot(
        createTransition({ previousStatus: "draft", nextStatus: "revising" }),
        [],
      ).reason,
    ).toBe("not_finalization");
  });
});

describe("planFinalizationSnapshot", () => {
  it("产出中文快照标签与内容哈希", () => {
    const plan = planFinalizationSnapshot(createTransition(), [], "沈砚叩门");
    expect(plan.decision.shouldCreateSnapshot).toBe(true);
    expect(plan.label).toBe("定稿前快照：沈砚叩门");
    expect(plan.contentHash).toBe("sha256:aaa111");
  });
});
