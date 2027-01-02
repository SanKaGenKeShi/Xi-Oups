import { describe, expect, it } from "vitest";
import {
  validateExtractionBatchForQueue,
  validateExtractionResultsForQueue,
} from "./extraction-queue-validation";

const OPERATION_ID = "0198e5c0-0000-7000-8000-0000000000b1";
const SNAPSHOT_ID = "snapshot-extraction-001";

describe("F8.6 抽取结果入待确认队列纯校验", () => {
  it("带叙事锚点的身份事实与状态变更通过校验并只生成待确认条目", () => {
    const result = validateExtractionResultsForQueue({
      operationId: OPERATION_ID,
      snapshotId: SNAPSHOT_ID,
      claims: [
        {
          claimId: "claim-identity-001",
          entityKind: "character_card",
          entityId: "0198e5c0-0000-7000-8000-0000000000c1",
          entityName: "沈砚",
          characterId: "0198e5c0-0000-7000-8000-0000000000c1",
          claim: "沈砚曾任长安旧吏。",
          factKind: "identity-addition",
          narrativeAnchor: { sceneId: "scene-001", narrativeOrder: 2 },
        },
        {
          claimId: "claim-state-001",
          entityKind: "character_card",
          entityId: "0198e5c0-0000-7000-8000-0000000000c1",
          entityName: "沈砚",
          characterId: "0198e5c0-0000-7000-8000-0000000000c1",
          claim: "沈砚左肩中剑。",
          factKind: "anchored-state-change",
          narrativeAnchor: { sceneId: "scene-002", narrativeOrder: 3 },
        },
        {
          claimId: "claim-behavior-001",
          entityKind: "character_card",
          entityId: "0198e5c0-0000-7000-8000-0000000000c1",
          entityName: "沈砚",
          characterId: "0198e5c0-0000-7000-8000-0000000000c1",
          claim: "他压力下会摔杯。",
          factKind: "identity-addition",
          narrativeAnchor: { sceneId: "scene-002", narrativeOrder: 3 },
        },
        {
          claimId: "claim-scene-001",
          entityKind: "scene_card",
          entityId: "scene-002",
          entityName: "雨夜叩门",
          characterId: null,
          claim: "场景目标是拿到卷宗。",
          factKind: "identity-addition",
          narrativeAnchor: null,
        },
      ],
    });
    expect(result.accepted).toBe(true);
    expect(result.mapping?.pendingEntries.map((entry) => entry.entryId)).toEqual([
      "claim-identity-001",
      "claim-state-001",
    ]);
    expect(result.mapping?.pendingEntries.every((entry) =>
      entry.status === "pending_confirmation" && entry.canWriteSourceOfTruth === false)).toBe(true);
    expect(result.mapping?.rejectedClaims.map((claim) => claim.claimId)).toContain("claim-behavior-001");
    expect(result.mapping?.rejectedClaims.map((claim) => claim.claimId)).toContain("claim-scene-001");
  });

  it("拒绝缺字段结构与任何凭据字段，不返回可入队映射", () => {
    expect(validateExtractionResultsForQueue({ operationId: OPERATION_ID, claims: [] }).accepted).toBe(false);
    const withSecret = validateExtractionResultsForQueue({
      operationId: OPERATION_ID,
      snapshotId: SNAPSHOT_ID,
      claims: [],
      apiKey: "sk-secret-value",
    });
    expect(withSecret.accepted).toBe(false);
    expect(withSecret.reasonCode).toBe("credential_field_rejected");
    expect(JSON.stringify(withSecret)).not.toContain("sk-secret-value");
  });

  it("批量校验汇总多条抽取结果的待确认条目与拒绝原因", () => {
    const mapping = validateExtractionBatchForQueue({
      operationId: OPERATION_ID,
      snapshotId: SNAPSHOT_ID,
      results: [
        {
          operationId: OPERATION_ID,
          snapshotId: SNAPSHOT_ID,
          claims: [{
            claimId: "claim-001",
            entityKind: "character_card",
            entityId: "0198e5c0-0000-7000-8000-0000000000c1",
            entityName: "沈砚",
            characterId: "0198e5c0-0000-7000-8000-0000000000c1",
            claim: "沈砚是长安旧吏。",
            factKind: "identity-addition",
            narrativeAnchor: { sceneId: "scene-001", narrativeOrder: 1 },
          }],
        },
        {
          operationId: OPERATION_ID,
          snapshotId: SNAPSHOT_ID,
          claims: [],
        },
      ],
    });
    expect(mapping.pendingEntries).toHaveLength(1);
    expect(mapping.rejectedClaims).toHaveLength(0);
  });
});
