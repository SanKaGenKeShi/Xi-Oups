import { describe, expect, it } from "vitest";
import {
  APPEARANCE_ALERT_CODE_LABELS,
  APPEARANCE_ALERT_KIND_LABELS,
  computeAppearanceAlerts,
  summarizeAppearanceAlerts,
  type AppearanceSceneInput,
} from "./appearance-alerts";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_WAN = "01900000-0000-7000-8000-000000000002";
const LU_QING = "01900000-0000-7000-8000-000000000003";

function makeRow(narrativeOrder: number, overrides: Partial<AppearanceSceneInput> = {}): AppearanceSceneInput {
  return {
    sceneId: "01900000-0000-7000-8000-000000000021",
    sceneTitle: `第 ${narrativeOrder} 场`,
    narrativeOrder,
    isPointOfView: false,
    isPresent: false,
    isMentioned: false,
    dialogueLineCount: 0,
    dialogueCharacterCount: 0,
    ...overrides,
  };
}

describe("F2.11 久未出现提醒与关系图孤立节点提醒", () => {
  it("标签文案与告警编码一致", () => {
    expect(APPEARANCE_ALERT_KIND_LABELS["long-absence"]).toBe("久未出现提醒");
    expect(APPEARANCE_ALERT_KIND_LABELS["isolated-relation"]).toBe("关系图孤立节点提醒");
    expect(APPEARANCE_ALERT_CODE_LABELS["no-appearance"]).toBe("从未出场");
    expect(APPEARANCE_ALERT_CODE_LABELS["absence-exceeds-threshold"]).toBe("超过连续未出场阈值");
    expect(APPEARANCE_ALERT_CODE_LABELS["isolated-in-relation-graph"]).toBe("关系图无任何连接");
  });

  it("中文 2 字人名超出连续未出场阈值与从未出场分别告警", () => {
    const summary = computeAppearanceAlerts({
      characters: [
        { id: SHEN_YAN, canonicalName: "沈砚" },
        { id: LIN_WAN, canonicalName: "林晚" },
        { id: LU_QING, canonicalName: "陆青" },
      ],
      appearanceRows: {
        [SHEN_YAN]: [makeRow(2, { isPresent: true }), makeRow(10, { isMentioned: false })],
        [LIN_WAN]: [makeRow(1, { dialogueLineCount: 2, dialogueCharacterCount: 12 })],
        [LU_QING]: [makeRow(1, { isPresent: false })],
      },
      relations: [
        { sourceCharacterId: SHEN_YAN, targetCharacterId: LIN_WAN },
        { sourceCharacterId: LIN_WAN, targetCharacterId: SHEN_YAN },
      ],
      currentNarrativeOrder: 12,
      absenceThreshold: 5,
    });

    expect(summary.longAbsenceCount).toBe(3);
    expect(summary.isolatedRelationCount).toBe(1);
    expect(summary.affectedCharacterIds).toEqual([SHEN_YAN, LIN_WAN, LU_QING]);
    const shenAbsence = summary.alerts.find(
      (alert) => alert.characterId === SHEN_YAN && alert.kind === "long-absence",
    );
    expect(shenAbsence?.code).toBe("absence-exceeds-threshold");
    expect(shenAbsence?.lastAppearanceNarrativeOrder).toBe(2);
    expect(shenAbsence?.gapInNarrativePositions).toBe(10);
    expect(shenAbsence?.message).toContain("沈砚");

    const neverAppeared = summary.alerts.find((alert) => alert.characterId === LU_QING && alert.kind === "long-absence");
    expect(neverAppeared?.code).toBe("no-appearance");
    expect(neverAppeared?.gapInNarrativePositions).toBeNull();

    const isolated = summary.alerts.find((alert) => alert.kind === "isolated-relation");
    expect(isolated?.characterId).toBe(LU_QING);
    expect(isolated?.canonicalName).toBe("陆青");
  });

  it("视点、在场、提及、台词任一出现即刷新最近出场叙事位置，刚出场不误报", () => {
    const summary = computeAppearanceAlerts({
      characters: [{ id: SHEN_YAN, canonicalName: "沈砚" }],
      appearanceRows: {
        [SHEN_YAN]: [
          makeRow(1, { isPresent: true }),
          makeRow(3, { isPointOfView: true }),
          makeRow(5, { isMentioned: true }),
          makeRow(8, { dialogueLineCount: 1, dialogueCharacterCount: 4 }),
        ],
      },
      relations: [{ sourceCharacterId: SHEN_YAN, targetCharacterId: SHEN_YAN }],
      currentNarrativeOrder: 10,
      absenceThreshold: 5,
    });
    expect(summary.alerts).toEqual([]);
    expect(summarizeAppearanceAlerts(summary.alerts)).toEqual({
      alerts: [],
      longAbsenceCount: 0,
      isolatedRelationCount: 0,
      affectedCharacterIds: [],
    });
  });

  it("忽略当前叙事位置之后的未来场景行，不把未来出场算作已出场", () => {
    const summary = computeAppearanceAlerts({
      characters: [{ id: SHEN_YAN, canonicalName: "沈砚" }],
      appearanceRows: {
        [SHEN_YAN]: [makeRow(1, { isPresent: true }), makeRow(30, { isPresent: true })],
      },
      relations: [{ sourceCharacterId: SHEN_YAN, targetCharacterId: LIN_WAN }],
      currentNarrativeOrder: 10,
      absenceThreshold: 5,
    });
    expect(summary.longAbsenceCount).toBe(1);
    expect(summary.alerts[0].lastAppearanceNarrativeOrder).toBe(1);
    expect(summary.alerts[0].gapInNarrativePositions).toBe(9);
  });

  it("阈值至少为 1，中文路径与中文人名告警文案稳定", () => {
    const summary = computeAppearanceAlerts({
      characters: [{ id: LIN_WAN, canonicalName: "林晚" }],
      appearanceRows: {
        [LIN_WAN]: [makeRow(1, { isPresent: true })],
      },
      relations: [],
      currentNarrativeOrder: 1,
      absenceThreshold: 0,
    });
    expect(summary.alerts.map((alert) => alert.code).sort()).toEqual([
      "isolated-in-relation-graph",
    ]);
    expect(summary.alerts.every((alert) => alert.threshold === 1)).toBe(true);
    expect(summary.alerts[0].message).toContain("林晚");
  });
});
