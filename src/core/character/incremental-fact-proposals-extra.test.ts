import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  buildIncrementalFactFromProposal,
  validateIncrementalFactProposal,
} from "./incremental-fact-proposals";
import {
  mapExtractionResultsToPendingQueue,
  type ExtractionProposalBatch,
} from "../ai/card-extraction-queue";

const CHARACTER_ID = "01900000-0000-7000-8000-000000000001";
const SCENE_ID = "01900000-0000-7000-8000-000000000011";

describe("F8.6 结构化提案与待确认队列", () => {
  it("两类提案的默认状态均为 pending_confirmation 且不可写真源", () => {
    const identity = {
      proposalId: v7(),
      kind: "identity-addition",
      characterId: CHARACTER_ID,
      field: "职业",
      proposedValue: "藏书阁案卷修撰",
    };
    const anchored = {
      proposalId: v7(),
      kind: "anchored-state-change",
      characterId: CHARACTER_ID,
      eventType: "injury",
      description: "沈砚左肩受刃伤",
      narrativeAnchor: { sceneId: SCENE_ID, narrativeOrder: 20 },
    };
    const identityDecision = validateIncrementalFactProposal(identity);
    const anchoredDecision = validateIncrementalFactProposal(anchored);
    expect(identityDecision.accepted).toBe(true);
    expect(anchoredDecision.accepted).toBe(true);
    if (identityDecision.accepted && anchoredDecision.accepted) {
      expect(identityDecision.proposal.status).toBe("pending_confirmation");
      expect(identityDecision.proposal.canWriteSourceOfTruth).toBe(false);
      expect(identityDecision.proposal.entityKind).toBe("character_card");
      expect(anchoredDecision.proposal.status).toBe("pending_confirmation");
      expect(anchoredDecision.proposal.canWriteSourceOfTruth).toBe(false);
      expect(buildIncrementalFactFromProposal(anchoredDecision.proposal).narrativeAnchor).toEqual({
        sceneId: SCENE_ID,
        narrativeOrder: 20,
      });
    }
  });

  it("提案批次映射保留结构化 entityKind/factKind/narrativeAnchor 且拒绝归纳", () => {
    const batch = {
      operationId: v7(),
      snapshotId: "snapshot-card-extraction-002",
      proposals: [
        {
          proposalId: v7(),
          kind: "anchored-state-change",
          entityKind: "character_card",
          characterId: CHARACTER_ID,
          eventType: "injury",
          description: "沈砚左肩受刃伤",
          narrativeAnchor: { sceneId: SCENE_ID, narrativeOrder: 20, quote: "" },
        },
        {
          proposalId: v7(),
          kind: "identity-addition",
          entityKind: "character_card",
          characterId: CHARACTER_ID,
          field: "行为倾向",
          proposedValue: "他压力下会摔杯",
          evidenceQuote: "",
          riskLevel: "high",
          status: "pending_confirmation",
          canWriteSourceOfTruth: false,
        },
      ],
    } as const;
    const mapping = mapExtractionResultsToPendingQueue(
      batch as unknown as ExtractionProposalBatch,
    );
    expect(mapping.pendingEntries).toHaveLength(1);
    expect(mapping.pendingEntries[0].entityKind).toBe("character_card");
    expect(mapping.pendingEntries[0].factKind).toBe("anchored-state-change");
    expect(mapping.pendingEntries[0].narrativeAnchor).toEqual({
      sceneId: SCENE_ID,
      narrativeOrder: 20,
    });
    expect(mapping.pendingEntries[0].status).toBe("pending_confirmation");
    expect(mapping.pendingEntries[0].canWriteSourceOfTruth).toBe(false);
    expect(mapping.rejectedClaims[0].reasonCode).toBe("behavior-generalization");
  });
});
