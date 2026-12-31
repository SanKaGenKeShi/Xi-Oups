import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import {
  IncrementalFactProposalBatchSchema,
  validateIncrementalFactProposal,
} from "./incremental-fact-proposals";

const CHARACTER_ID = "01900000-0000-7000-8000-000000000001";
const SCENE_ID = "01900000-0000-7000-8000-000000000011";

const NARRATIVE_ANCHOR = {
  sceneId: SCENE_ID,
  narrativeOrder: 20,
  quote: "沈砚左肩缠着渗血的布带",
};

describe("F2.12 AI 增量事实三类建议", () => {
  it("接收新增身份事实、带叙事锚点的状态变更与卡面矛盾三类建议", () => {
    const proposals = [
      {
        proposalId: v7(),
        kind: "identity-addition",
        characterId: CHARACTER_ID,
        field: "职业",
        proposedValue: "藏书阁案卷修撰",
        evidenceQuote: "沈砚在阁中整理案卷",
      },
      {
        proposalId: v7(),
        kind: "anchored-state-change",
        characterId: CHARACTER_ID,
        eventType: "injury",
        description: "沈砚左肩受刃伤",
        narrativeAnchor: NARRATIVE_ANCHOR,
      },
      {
        proposalId: v7(),
        kind: "card-contradiction",
        characterId: CHARACTER_ID,
        cardFieldPath: "identityLayer.affiliation",
        cardValue: "藏书阁",
        contradictingEvidence: "沈砚佩带御史台腰牌",
        narrativeAnchor: NARRATIVE_ANCHOR,
      },
    ];
    const batch = IncrementalFactProposalBatchSchema.parse({
      sourceOperationId: v7(),
      proposals,
      rejectedGeneralizations: [],
    });
    expect(batch.proposals).toHaveLength(3);
    for (const proposal of proposals) {
      expect(validateIncrementalFactProposal(proposal).accepted).toBe(true);
    }
  });

  it("显式拒绝「他压力下会摔杯」等行为、情绪与口吻归纳", () => {
    const behaviorGeneralization = {
      proposalId: v7(),
      kind: "identity-addition",
      characterId: CHARACTER_ID,
      field: "行为倾向",
      proposedValue: "他压力下会摔杯",
    };
    const decision = validateIncrementalFactProposal(behaviorGeneralization);
    expect(decision.accepted).toBe(false);
    if (!decision.accepted) {
      expect(decision.reasonCode).toBe("behavior-generalization");
    }
    expect(
      validateIncrementalFactProposal({
        proposalId: v7(),
        kind: "identity-addition",
        characterId: CHARACTER_ID,
        field: "说话风格",
        proposedValue: "说话简短冷淡",
      }).accepted,
    ).toBe(false);
  });

  it("拒绝无叙事锚点的状态变更与第四类建议", () => {
    const missingAnchor = validateIncrementalFactProposal({
      proposalId: v7(),
      kind: "anchored-state-change",
      characterId: CHARACTER_ID,
      eventType: "location",
      description: "沈砚去了集市",
    });
    expect(missingAnchor.accepted).toBe(false);
    if (!missingAnchor.accepted) {
      expect(missingAnchor.reasonCode).toBe("missing-narrative-anchor");
    }

    const disallowedKind = validateIncrementalFactProposal({
      proposalId: v7(),
      kind: "personality-summary",
      characterId: CHARACTER_ID,
      claim: "沈砚谨慎",
    });
    expect(disallowedKind.accepted).toBe(false);
    if (!disallowedKind.accepted) {
      expect(disallowedKind.reasonCode).toBe("disallowed-kind");
    }
  });
});
