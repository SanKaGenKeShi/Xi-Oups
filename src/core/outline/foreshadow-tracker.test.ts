import { describe, expect, it } from "vitest";
import {
  detectAllRecoveryContradictions,
  detectOverdueForeshadows,
  detectRecoveryContradiction,
  ForeshadowEntrySchema,
  listUnresolvedForeshadows,
} from "./foreshadow-tracker";

const ENTRY_ONE = "01900000-0000-7000-8000-000000000020";
const ENTRY_TWO = "01900000-0000-7000-8000-000000000021";
const PLANT_NODE = "01900000-0000-7000-8000-000000000022";
const RECOVER_NODE = "01900000-0000-7000-8000-000000000023";

const SOON_OVERDUE = ForeshadowEntrySchema.parse({
  foreshadowId: ENTRY_ONE,
  type: "key",
  description: "沈砚袖中的半枚铜牌",
  plantedAt: { nodeId: PLANT_NODE, narrativeOrder: 2 },
  expectedRecoveryAt: { nodeId: RECOVER_NODE, narrativeOrder: 6 },
});

const LONG_PLANTED = ForeshadowEntrySchema.parse({
  foreshadowId: ENTRY_TWO,
  type: "chekhov_gun",
  description: "旧宅墙上的挂钟停在子时",
  plantedAt: { nodeId: PLANT_NODE, narrativeOrder: 1 },
});

describe("ForeshadowEntrySchema", () => {
  it("接受中文描述与埋设/预期回收/实际回收锚点", () => {
    const recovered = ForeshadowEntrySchema.parse({
      foreshadowId: ENTRY_ONE,
      type: "misdirection",
      description: "掌柜递来的假账本",
      plantedAt: { nodeId: PLANT_NODE, narrativeOrder: 2 },
      expectedRecoveryAt: { nodeId: RECOVER_NODE, narrativeOrder: 8 },
      actualRecoveryAt: { nodeId: RECOVER_NODE, narrativeOrder: 7 },
      recoveryDescription: "沈砚发现账本页码被改过",
      status: "recovered",
    });
    expect(recovered.recoveryDescription).toBe("沈砚发现账本页码被改过");
  });
});

describe("listUnresolvedForeshadows", () => {
  it("列出未回收且未废弃的伏笔并按埋设顺序排列", () => {
    const abandoned = ForeshadowEntrySchema.parse({
      ...LONG_PLANTED,
      foreshadowId: "01900000-0000-7000-8000-000000000024",
      status: "abandoned",
    });
    const unresolved = listUnresolvedForeshadows(
      [SOON_OVERDUE, LONG_PLANTED, abandoned],
      10,
    );
    expect(unresolved.map((item) => item.entry.foreshadowId)).toEqual([ENTRY_TWO, ENTRY_ONE]);
    expect(unresolved.map((item) => item.elapsedNarrativePositions)).toEqual([9, 8]);
  });
});

describe("detectOverdueForeshadows", () => {
  it("超过 N 个叙事位置或越过预期回收点均报超期", () => {
    const overdue = detectOverdueForeshadows([SOON_OVERDUE, LONG_PLANTED], 10, 5);
    expect(overdue.map((item) => item.entry.foreshadowId)).toEqual([ENTRY_TWO, ENTRY_ONE]);
    expect(overdue[0].overdueByNarrativePositions).toBe(4);

    const withinLimit = detectOverdueForeshadows([SOON_OVERDUE, LONG_PLANTED], 5, 5);
    expect(withinLimit).toEqual([]);
  });
});

describe("detectRecoveryContradiction", () => {
  it("检测回收早于埋设与状态不一致", () => {
    const beforePlant = ForeshadowEntrySchema.parse({
      ...SOON_OVERDUE,
      actualRecoveryAt: { nodeId: PLANT_NODE, narrativeOrder: 1 },
      status: "recovered",
    });
    const contradictions = detectRecoveryContradiction(beforePlant);
    expect(contradictions.map((item) => item.kind)).toContain("recovery_before_planting");

    const missingRecovery = detectRecoveryContradiction({
      ...SOON_OVERDUE,
      status: "recovered",
    });
    expect(missingRecovery.map((item) => item.kind)).toEqual(["status_actual_recovery_mismatch"]);

    expect(detectAllRecoveryContradictions([SOON_OVERDUE, LONG_PLANTED])).toEqual([]);
  });
});
