import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { CharacterCardSchema, CharacterGroupSchema } from "../../core/character";
import {
  buildCharacterGroupBatchPlanFromDraft,
  computeCharacterGroupPanelData,
  formatGroupRoleLabels,
  formatGroupSettingPairs,
  parseGroupRoleLabels,
  parseGroupSettingPairs,
} from "./character-group-panel";
import { formatAppearanceAlert, formatAppearanceAlerts } from "./appearance-alerts";
import { computeAppearanceAlerts } from "../../core/character-extra";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_WAN = "01900000-0000-7000-8000-000000000002";
const GROUP_ID = "01900000-0000-7000-8000-000000000011";

function makeCard(id: string, name: string) {
  return CharacterCardSchema.parse({
    id,
    version: 1,
    canonicalName: name,
    displayName: name,
    identityLayer: { importance: "protagonist" },
    voiceSampleLibrary: {
      positiveSamples: Array.from({ length: 3 }, (_, index) => ({
        id: uuidv7(),
        text: `${name}台词${index + 1}`,
        isPositiveExample: true,
      })),
      negativeSamples: [],
    },
  });
}

function makeGroup() {
  return CharacterGroupSchema.parse({
    groupId: GROUP_ID,
    name: "茶馆同盟",
    kind: "team",
    summary: "沈砚与林晚结盟",
    sharedSettings: { 据点: "茶馆" },
    members: [
      { characterId: SHEN_YAN, roleLabel: "牵头人", joinedAtNarrativeOrder: 1 },
      { characterId: LIN_WAN, roleLabel: "联络人", joinedAtNarrativeOrder: 2 },
    ],
    version: 2,
  });
}

describe("characters-extra 纯 UI 派生逻辑", () => {
  it("设置与分工文本往返一致，兼容中文冒号与中文 2 字人名", () => {
    const settingsText = "据点: 第一卷/茶寮·夜话\n暗号：茶杯";
    expect(parseGroupSettingPairs(settingsText)).toEqual({ 据点: "第一卷/茶寮·夜话", 暗号: "茶杯" });
    expect(formatGroupSettingPairs({ 据点: "茶馆", 暗号: "茶杯" })).toBe("据点: 茶馆\n暗号: 茶杯");

    const group = makeGroup();
    const cards = [makeCard(SHEN_YAN, "沈砚"), makeCard(LIN_WAN, "林晚")];
    const roleText = formatGroupRoleLabels(group, cards);
    expect(roleText).toContain(`${SHEN_YAN}: 沈砚 / 牵头人`);
    expect(roleText).toContain(`${LIN_WAN}: 林晚 / 联络人`);
    expect(parseGroupRoleLabels(roleText)).toEqual({
      [SHEN_YAN]: "牵头人",
      [LIN_WAN]: "联络人",
    });
  });

  it("面板数据按聚焦角色过滤并汇总分组统计，不修改传入分组", () => {
    const group = makeGroup();
    const cards = [makeCard(SHEN_YAN, "沈砚"), makeCard(LIN_WAN, "林晚")];
    const all = computeCharacterGroupPanelData([group], cards, null);
    expect(all.visibleGroups).toHaveLength(1);
    expect(all.statsByGroupId[GROUP_ID].memberCount).toBe(2);
    expect(all.ensembleSummary.groupCount).toBe(1);

    const focused = computeCharacterGroupPanelData([group], cards, SHEN_YAN);
    expect(focused.visibleGroups.map((entry) => entry.groupId)).toEqual([GROUP_ID]);
    expect(group.sharedSettings).toEqual({ 据点: "茶馆" });
  });

  it("从文本草稿生成只读批量设定计划，非法成员 ID 被拒绝", () => {
    const group = makeGroup();
    const result = buildCharacterGroupBatchPlanFromDraft(
      group,
      "据点: 旧宅",
      `${SHEN_YAN}: 沈砚 / 总牵头人`,
    );
    expect(result.ok).toBe(true);
    expect(result.plan?.canWriteSourceOfTruth).toBe(false);
    expect(result.plan?.settings).toEqual({ 据点: "旧宅" });
    expect(result.plan?.roleLabelChanges).toEqual([
      { characterId: SHEN_YAN, beforeRoleLabel: "牵头人", afterRoleLabel: "总牵头人" },
    ]);

    const invalid = buildCharacterGroupBatchPlanFromDraft(group, "据点: 旧宅", `${uuidv7()}: 路人 / 甲`);
    expect(invalid.ok).toBe(false);
    expect(invalid.reason).toContain("不在分组内");
  });

  it("角色体检提醒文案只做只读派生且中文 2 字人名不被吞掉", () => {
    const summary = computeAppearanceAlerts({
      characters: [
        { id: SHEN_YAN, canonicalName: "沈砚" },
        { id: LIN_WAN, canonicalName: "林晚" },
      ],
      appearanceRows: { [SHEN_YAN]: [], [LIN_WAN]: [] },
      relations: [],
      currentNarrativeOrder: 8,
      absenceThreshold: 3,
    });
    expect(formatAppearanceAlerts(summary.alerts)).toEqual(summary.alerts.map(formatAppearanceAlert));
    expect(formatAppearanceAlert(summary.alerts[0])).toContain("沈砚");
    expect(formatAppearanceAlert(summary.alerts[2])).toContain("林晚");
  });
});
