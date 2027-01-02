import { describe, expect, it } from "vitest";
import {
  buildUnifiedTimeline,
  EMPTY_TIMELINE_FILTER,
  filterTimelineRows,
  sanitizeTimelineSummary,
  summarizeTimelineByCategory,
} from "./operation-timeline";

const ENTITY_STRUCTURE = "01950000-0000-7000-8000-000000000001";
const ENTITY_CARD = "01950000-0000-7000-8000-000000000002";
const ENTITY_RENAME = "01950000-0000-7000-8000-000000000003";
const ENTITY_STATUS = "01950000-0000-7000-8000-000000000004";
const ENTITY_SUGGESTION = "01950000-0000-7000-8000-000000000005";
const ENTITY_OTHER = "01950000-0000-7000-8000-000000000006";

const events = [
  {
    id: "01950000-0000-7000-8000-000000000101",
    entityId: ENTITY_STRUCTURE,
    entityType: "structure_node",
    version: 1,
    occurredAt: "2027-01-01T08:00:00Z",
    source: "human",
    autonomyLevel: "L0",
    adoptionStatus: "not_applicable",
    sourceOperationId: null,
    summary: "新增场景节点",
  },
  {
    id: "01950000-0000-7000-8000-000000000102",
    entityId: ENTITY_CARD,
    entityType: "character_card",
    version: 2,
    occurredAt: "2027-01-01T09:00:00Z",
    source: "human",
    autonomyLevel: "L0",
    adoptionStatus: "not_applicable",
    sourceOperationId: null,
    summary: "更新角色卡职业",
  },
  {
    id: "01950000-0000-7000-8000-000000000103",
    entityId: ENTITY_RENAME,
    entityType: "global_rename",
    version: 3,
    occurredAt: "2027-01-01T10:00:00Z",
    source: "human",
    autonomyLevel: "L0",
    adoptionStatus: "not_applicable",
    sourceOperationId: null,
    summary: "全局改名林岚为林清岚",
  },
  {
    id: "01950000-0000-7000-8000-000000000104",
    entityId: ENTITY_STATUS,
    entityType: "status_transition",
    version: 4,
    occurredAt: "2027-01-01T11:00:00Z",
    source: "human",
    autonomyLevel: "L0",
    adoptionStatus: "not_applicable",
    sourceOperationId: null,
    summary: "场景状态转为已定稿",
  },
  {
    id: "01950000-0000-7000-8000-000000000105",
    entityId: ENTITY_SUGGESTION,
    entityType: "ai_suggestion",
    version: 5,
    occurredAt: "2027-01-01T12:00:00Z",
    source: "ai",
    autonomyLevel: "L2",
    adoptionStatus: "accepted",
    sourceOperationId: "op-1",
    summary: "AI 建议块经人工确认采纳，api_key=sk-should-not-appear",
  },
  {
    id: "01950000-0000-7000-8000-000000000106",
    entityId: ENTITY_OTHER,
    entityType: "unknown_domain",
    version: 1,
    occurredAt: "2027-01-01T07:00:00Z",
    source: "human",
    autonomyLevel: "L0",
    adoptionStatus: "not_applicable",
    sourceOperationId: null,
    summary: "其他事件",
  },
];

describe("统一事件时间线", () => {
  it("映射结构、卡片、改名、状态流转、AI 采纳并过滤非法事件", () => {
    const rows = buildUnifiedTimeline([...events, { id: "invalid" }]);
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.category)).toEqual([
      "ai_adoption",
      "status_flow",
      "rename",
      "card",
      "structure",
      "other",
    ]);
    expect(rows.find((row) => row.category === "ai_adoption")?.adoptionStatus).toBe("accepted");
    expect(summarizeTimelineByCategory(rows)).toEqual({
      structure: 1,
      card: 1,
      rename: 1,
      status_flow: 1,
      ai_adoption: 1,
      other: 1,
    });
  });

  it("同一时刻按版本升序、rowId 升序稳定排序", () => {
    const sameMoment = [
      { ...events[0], id: "01950000-0000-7000-8000-000000000202", version: 2 },
      { ...events[0], id: "01950000-0000-7000-8000-000000000201", version: 1 },
    ];
    const rows = buildUnifiedTimeline(sameMoment);
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
  });

  it("按分类、来源、采纳状态、实体、时间窗与关键词筛选", () => {
    const rows = buildUnifiedTimeline(events);
    expect(filterTimelineRows(rows, { ...EMPTY_TIMELINE_FILTER, categories: ["card", "rename"] })
      .map((row) => row.category)).toEqual(["rename", "card"]);
    expect(filterTimelineRows(rows, { ...EMPTY_TIMELINE_FILTER, sources: ["ai"] })
      .map((row) => row.rowId)).toEqual(["event:01950000-0000-7000-8000-000000000105"]);
    expect(filterTimelineRows(rows, { ...EMPTY_TIMELINE_FILTER, adoptionStatuses: ["accepted"] }))
      .toHaveLength(1);
    expect(filterTimelineRows(rows, { ...EMPTY_TIMELINE_FILTER, entityId: ENTITY_CARD }))
      .toHaveLength(1);
    expect(filterTimelineRows(rows, {
      ...EMPTY_TIMELINE_FILTER,
      since: "2027-01-01T09:00:00Z",
      until: "2027-01-01T11:00:00Z",
    })).toHaveLength(3);
    expect(filterTimelineRows(rows, { ...EMPTY_TIMELINE_FILTER, keyword: "定稿" }))
      .toHaveLength(1);
    expect(filterTimelineRows(rows, { ...EMPTY_TIMELINE_FILTER, limit: 2 })).toHaveLength(2);
  });

  it("合并 AI 调用记录并脱敏事件摘要", () => {
    const rows = buildUnifiedTimeline(events, [{
      operationId: "op-2",
      startedAt: "2027-01-01T13:00:00Z",
      slotId: "continue_writing",
      status: "completed",
      autonomyLevel: "L2",
      projectId: "01950000-0000-7000-8000-000000000999",
    }]);
    expect(rows).toHaveLength(7);
    expect(rows[0].rowId).toBe("operation:op-2");
    expect(rows[0].category).toBe("ai_adoption");
    expect(rows[0].source).toBe("ai");
    expect(sanitizeTimelineSummary("authorization: Bearer secretvalue")).toBe("[已脱敏]");
    expect(rows.find((row) => row.sourceOperationId === "op-1")?.summary).toContain("[已脱敏]");
  });
});
