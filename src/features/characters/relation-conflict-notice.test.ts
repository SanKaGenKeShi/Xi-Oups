import { describe, expect, it } from "vitest";
import {
  RelationConflictSchema,
  type RelationConflict,
} from "../../core/character/relation-conflicts";
import { formatRelationConflictLabel } from "./RelationConflictNotice";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_WAN = "01900000-0000-7000-8000-000000000002";

const SAMPLE_CONFLICT: RelationConflict = RelationConflictSchema.parse({
  conflictId: "attitude-contradiction:沈砚:林晚:scene-1:3",
  code: "attitude-contradiction",
  severity: "warning",
  message: "沈砚对林晚的公开态度与真实态度矛盾",
  evidence: {
    ownerCharacterId: SHEN_YAN,
    targetCharacterId: LIN_WAN,
    relationEntryId: null,
    eventIds: [],
    narrativeOrder: 3,
    sceneId: "scene-1",
    utf16StartOffset: 0,
    utf16EndOffset: 4,
    anchorText: "沈砚在茶馆",
  },
});

describe("RelationConflictNotice 只读展示辅助", () => {
  it("为三类冲突提供中文标签", () => {
    expect(formatRelationConflictLabel("attitude-contradiction")).toBe("态度矛盾");
    expect(formatRelationConflictLabel("timeline-conflict")).toBe("时间线冲突");
    expect(formatRelationConflictLabel("bidirectional-inconsistency")).toBe("双向不一致");
  });

  it("保留实体引用与 UTF-16 偏移供定位，不提供写入回调", () => {
    expect(SAMPLE_CONFLICT.evidence.ownerCharacterId).toBe(SHEN_YAN);
    expect(SAMPLE_CONFLICT.evidence.targetCharacterId).toBe(LIN_WAN);
    expect(SAMPLE_CONFLICT.evidence.utf16StartOffset).toBe(0);
    expect(SAMPLE_CONFLICT.evidence.utf16EndOffset).toBe(4);
    expect(SAMPLE_CONFLICT.evidence.anchorText).toBe("沈砚在茶馆");
    expect(Object.keys(SAMPLE_CONFLICT)).not.toContain("onApply");
  });
});
