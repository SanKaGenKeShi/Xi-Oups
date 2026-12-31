import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import { ItemCardSchema, type ItemCard } from "../../core/item/item-card";
import type { PossessionEvent } from "../../core/item/possession-stream";
import {
  collectPossessionConflictNotices,
  filterItemCards,
  matchesItemSearch,
  sortPossessionTimelineEvents,
} from "./item-card-ui";

const SHEN_YAN_ID = "01900000-0000-7000-8000-000000000001" as const;
const LU_QING_ID = "01900000-0000-7000-8000-000000000002" as const;

function createJadePendantCard(overrides: Record<string, unknown> = {}): ItemCard {
  return ItemCardSchema.parse({
    id: v7(),
    version: 1,
    name: "玉佩",
    aliasTable: [{ id: v7(), text: "旧玉", type: "nickname" }],
    appearance: "青白温润",
    properties: { ruleText: "开启藏书阁暗格" },
    origin: { summary: "沈母遗留" },
    notes: { text: "资料室/案卷/玉佩.md" },
    importance: "key",
    ...overrides,
  });
}

function createPossessionEvent(
  overrides: Partial<PossessionEvent> & { eventId: string; narrativeOrder: number },
): PossessionEvent {
  return {
    itemId: "01900000-0000-7000-8000-000000000010",
    holderKind: "character",
    holderId: SHEN_YAN_ID,
    action: "acquired",
    sourceSceneId: null,
    note: "",
    ...overrides,
  };
}

describe("物品卡界面辅助函数", () => {
  it("支持 2 字中文物品名「玉佩」「卷宗」按规范名、别名与规则检索", () => {
    const jadePendant = createJadePendantCard();
    const dossier = createJadePendantCard({
      name: "卷宗",
      aliasTable: [{ id: v7(), text: "旧档", type: "abbreviation" }],
      appearance: "泛黄纸页",
      properties: { ruleText: "不得外借" },
      origin: { summary: "案卷库" },
      notes: { text: "" },
    });

    expect(matchesItemSearch(jadePendant, "玉佩")).toBe(true);
    expect(matchesItemSearch(jadePendant, "旧玉")).toBe(true);
    expect(matchesItemSearch(jadePendant, "玉")).toBe(true);
    expect(matchesItemSearch(jadePendant, "藏书阁")).toBe(true);
    expect(matchesItemSearch(jadePendant, "卷宗")).toBe(false);
    expect(filterItemCards([jadePendant, dossier], "卷宗")).toEqual([dossier]);
    expect(filterItemCards([jadePendant, dossier], "旧档")).toEqual([dossier]);
  });

  it("冲突文案包含事件 ID 与叙事位置并仅返回当前物品冲突", () => {
    const itemId = "01900000-0000-7000-8000-000000000010" as const;
    const otherItemId = "01900000-0000-7000-8000-000000000011" as const;
    const notices = collectPossessionConflictNotices(
      [
        createPossessionEvent({
          eventId: "01900000-0000-7000-8000-000000000301",
          narrativeOrder: 3,
          holderId: SHEN_YAN_ID,
        }),
        createPossessionEvent({
          eventId: "01900000-0000-7000-8000-000000000302",
          narrativeOrder: 3,
          holderId: LU_QING_ID,
        }),
        createPossessionEvent({
          eventId: "01900000-0000-7000-8000-000000000303",
          itemId: otherItemId,
          narrativeOrder: 4,
          action: "transferred",
        }),
      ],
      itemId,
    );

    expect(notices).toHaveLength(1);
    expect(notices[0]?.kind).toBe("multiple_holders_at_same_order");
    expect(notices[0]?.message).toContain("叙事顺序 3");
    expect(notices[0]?.message).toContain("01900000-0000-7000-8000-000000000301");
    expect(notices[0]?.suppressionKey).toContain(itemId);
    expect(notices[0]?.suppressionKey).toContain("01900000-0000-7000-8000-000000000302");
  });

  it("流转时间线按叙事顺序排序并在同一位置使用稳定 ID", () => {
    const firstId = "01900000-0000-7000-8000-000000000401";
    const secondId = "01900000-0000-7000-8000-000000000402";
    const thirdId = "01900000-0000-7000-8000-000000000403";

    const sorted = sortPossessionTimelineEvents([
      createPossessionEvent({ eventId: thirdId, narrativeOrder: 12 }),
      createPossessionEvent({ eventId: secondId, narrativeOrder: 3 }),
      createPossessionEvent({ eventId: firstId, narrativeOrder: 3 }),
    ]);

    expect(sorted.map((event) => event.eventId)).toEqual([firstId, secondId, thirdId]);
    expect(sorted.map((event) => event.narrativeOrder)).toEqual([3, 3, 12]);
  });
});
