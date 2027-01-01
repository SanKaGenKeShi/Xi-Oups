import { describe, expect, it } from "vitest";
import {
  mapExtractionResultsToPendingQueue,
  type ExtractionResult,
} from "./card-extraction-queue";

const SHEN_YAN_ID = "0198e5c0-0000-7000-8000-000000000001";
const ANCHOR = { sceneId: "scene-chapter-3", narrativeOrder: 3 };

function makeResult(claims: ExtractionResult["claims"]): ExtractionResult {
  return {
    operationId: "018f4c2a-0000-7000-8000-000000000041",
    snapshotId: "snapshot-card-extraction-001",
    claims,
  };
}

describe("F8.6 卡片与大纲抽取映射", () => {
  it("六类实体抽取均映射为待确认条目且不写真源，2 字中文人名保真", () => {
    const result = makeResult([
      {
        claimId: "claim-character",
        entityKind: "character_card",
        entityId: SHEN_YAN_ID,
        entityName: "沈砚",
        characterId: SHEN_YAN_ID,
        claim: "沈砚原籍江南，曾任镖师",
        factKind: "identity-addition",
        narrativeAnchor: null,
      },
      {
        claimId: "claim-scene",
        entityKind: "scene_card",
        entityId: "scene-chapter-3",
        entityName: "第三章·夜雨",
        characterId: null,
        claim: "沈砚在第三章左肩受伤",
        factKind: "anchored-state-change",
        narrativeAnchor: ANCHOR,
      },
      {
        claimId: "claim-prop",
        entityKind: "prop_card",
        entityId: "prop-celadon-cup",
        entityName: "青瓷杯",
        characterId: null,
        claim: "青瓷杯在第三章被沈砚推到桌沿",
        factKind: "anchored-state-change",
        narrativeAnchor: ANCHOR,
      },
      {
        claimId: "claim-location",
        entityKind: "location_card",
        entityId: "loc-yu-city",
        entityName: "夜雨之城",
        characterId: null,
        claim: "夜雨之城在第三章出现城主府",
        factKind: "anchored-state-change",
        narrativeAnchor: ANCHOR,
      },
      {
        claimId: "claim-foreshadow",
        entityKind: "foreshadow",
        entityId: "foreshadow-missing-lord",
        entityName: "城主失踪",
        characterId: null,
        claim: "第三章埋设城主失踪线索",
        factKind: "anchored-state-change",
        narrativeAnchor: ANCHOR,
      },
      {
        claimId: "claim-timeline",
        entityKind: "timeline_event",
        entityId: "event-night-rain",
        entityName: "夜雨夜谈",
        characterId: null,
        claim: "沈砚于第三章夜里与林清对谈",
        factKind: "anchored-state-change",
        narrativeAnchor: ANCHOR,
      },
    ]);

    const mapping = mapExtractionResultsToPendingQueue(result);
    expect(mapping.rejectedClaims).toEqual([]);
    expect(mapping.pendingEntries).toHaveLength(6);
    expect(new Set(mapping.pendingEntries.map((entry) => entry.entityKind)).size).toBe(6);
    for (const entry of mapping.pendingEntries) {
      expect(entry.status).toBe("pending_confirmation");
      expect(entry.canWriteSourceOfTruth).toBe(false);
    }
    expect(mapping.pendingEntries[0].entityName).toBe("沈砚");
    expect(mapping.pendingEntries[0].claimText).toContain("沈砚");
  });

  it("拒绝行为习惯、情绪反应、口吻归纳与无锚点状态变更", () => {
    const result = makeResult([
      {
        claimId: "claim-behavior",
        entityKind: "character_card",
        entityId: SHEN_YAN_ID,
        entityName: "沈砚",
        characterId: SHEN_YAN_ID,
        claim: "他压力下会摔杯",
        factKind: "anchored-state-change",
        narrativeAnchor: ANCHOR,
      },
      {
        claimId: "claim-voice",
        entityKind: "character_card",
        entityId: SHEN_YAN_ID,
        entityName: "沈砚",
        characterId: SHEN_YAN_ID,
        claim: "沈砚说话风格冷峻简短",
        factKind: "identity-addition",
        narrativeAnchor: null,
      },
      {
        claimId: "claim-no-anchor",
        entityKind: "scene_card",
        entityId: "scene-chapter-3",
        entityName: "第三章·夜雨",
        characterId: null,
        claim: "沈砚左肩受伤",
        factKind: "anchored-state-change",
        narrativeAnchor: null,
      },
    ]);

    const mapping = mapExtractionResultsToPendingQueue(result);
    expect(mapping.pendingEntries).toEqual([]);
    expect(mapping.rejectedClaims.map((claim) => claim.reasonCode)).toEqual([
      "behavior-generalization",
      "voice-tone-generalization",
      "missing-narrative-anchor",
    ]);
    expect(mapping.rejectedClaims[0].claimText).toContain("摔杯");
  });

  it("允许带锚点的状态变更与卡面矛盾，并拒绝非 character_card 的无锚点条目", () => {
    const result = makeResult([
      {
        claimId: "claim-contradiction",
        entityKind: "character_card",
        entityId: SHEN_YAN_ID,
        entityName: "沈砚",
        characterId: SHEN_YAN_ID,
        claim: "卡面记沈砚未受伤，第三章正文写沈砚左肩中剑",
        factKind: "card-contradiction",
        narrativeAnchor: ANCHOR,
      },
      {
        claimId: "claim-foreshadow-no-anchor",
        entityKind: "foreshadow",
        entityId: "foreshadow-1",
        entityName: "失踪线索",
        characterId: null,
        claim: "城主失踪",
        factKind: "identity-addition",
        narrativeAnchor: null,
      },
    ]);

    const mapping = mapExtractionResultsToPendingQueue(result);
    expect(mapping.pendingEntries.map((entry) => entry.entryId)).toEqual(["claim-contradiction"]);
    expect(mapping.pendingEntries[0].factKind).toBe("card-contradiction");
    expect(mapping.rejectedClaims.map((claim) => claim.reasonCode)).toEqual([
      "missing-narrative-anchor",
    ]);
  });
});
