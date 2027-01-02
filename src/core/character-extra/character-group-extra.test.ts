import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { CharacterCardSchema, CharacterGroupSchema } from "../character";
import {
  CHARACTER_GROUP_KIND_ORDER,
  computeCharacterGroupEnsembleSummary,
  createCharacterGroupDraftPlan,
  listGroupsForCharacter,
  planCharacterGroupBatchSettingsBatch,
  planGroupMembershipChanges,
} from "./character-group-extra";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_WAN = "01900000-0000-7000-8000-000000000002";
const MISSING_MEMBER = "01900000-0000-7000-8000-000000000099";
const FACTION_GROUP_ID = "01900000-0000-7000-8000-000000000011";
const FAMILY_GROUP_ID = "01900000-0000-7000-8000-000000000012";
const TEAM_GROUP_ID = "01900000-0000-7000-8000-000000000013";

function makeCard(id: string, name: string, importance: "protagonist" | "major", sampleCount: number) {
  return CharacterCardSchema.parse({
    id,
    version: 1,
    canonicalName: name,
    displayName: name,
    identityLayer: { importance },
    voiceSampleLibrary: {
      positiveSamples: Array.from({ length: sampleCount }, (_, index) => ({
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
    groupId: TEAM_GROUP_ID,
    name: "茶馆同盟",
    kind: "team",
    summary: "沈砚与林晚因茶案结盟",
    sharedSettings: { 据点: "茶馆", 暗号: "茶杯" },
    members: [
      { characterId: SHEN_YAN, roleLabel: "牵头人", joinedAtNarrativeOrder: 1 },
      { characterId: LIN_WAN, roleLabel: "联络人", joinedAtNarrativeOrder: 2 },
      { characterId: MISSING_MEMBER, roleLabel: "待建卡" },
    ],
    version: 2,
  });
}

describe("F2.14 分组与群像扩展领域模型", () => {
  it("按草稿创建阵营/家族/团队分组，兼容中文 2 字人名并去重成员", () => {
    expect(CHARACTER_GROUP_KIND_ORDER).toEqual(["faction", "family", "team", "other"]);
    const result = createCharacterGroupDraftPlan(
      {
        name: "沈家",
        kind: "family",
        summary: "沈砚所在家族",
        sharedSettings: { 祖训: "守茶" },
        memberIds: [SHEN_YAN, SHEN_YAN, LIN_WAN],
        roleLabelsByCharacterId: { [SHEN_YAN]: "长子" },
        joinedAtNarrativeOrderByCharacterId: { [SHEN_YAN]: 1 },
        version: 1,
      },
      { groupId: FAMILY_GROUP_ID },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.group.name).toBe("沈家");
      expect(result.group.kind).toBe("family");
      expect(result.group.members).toEqual([
        { characterId: SHEN_YAN, roleLabel: "长子", joinedAtNarrativeOrder: 1 },
        { characterId: LIN_WAN, roleLabel: "", joinedAtNarrativeOrder: null },
      ]);
    }
  });

  it("拒绝空白组名与非法 UUIDv7 分组 ID", () => {
    const result = createCharacterGroupDraftPlan(
      {
        name: "   ",
        kind: "faction",
        summary: "",
        sharedSettings: {},
        memberIds: [],
        roleLabelsByCharacterId: {},
        joinedAtNarrativeOrderByCharacterId: {},
        version: 1,
      },
      { groupId: "invalid-id" },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("成员变更计划只产只读预览，记录新增/移出/分工变更", () => {
    const group = makeGroup();
    const result = planGroupMembershipChanges(group, [SHEN_YAN, LIN_WAN, uuidv7()], {
      roleLabelsByCharacterId: { [SHEN_YAN]: "总牵头人" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.canWriteSourceOfTruth).toBe(false);
      expect(result.plan.beforeVersion).toBe(2);
      expect(result.plan.afterVersion).toBe(3);
      expect(result.plan.changes.map((change) => change.action)).toEqual([
        "removed",
        "role-changed",
        "added",
      ]);
      expect(result.plan.changes[0].characterId).toBe(MISSING_MEMBER);
      expect(result.plan.changes[1].beforeRoleLabel).toBe("牵头人");
      expect(result.plan.changes[1].afterRoleLabel).toBe("总牵头人");
    }
    expect(group.members.map((member) => member.characterId)).toContain(MISSING_MEMBER);
    expect(group.version).toBe(2);
  });

  it("批量设定多组请求逐组产出只读计划或拒绝原因", () => {
    const team = makeGroup();
    const faction = CharacterGroupSchema.parse({
      groupId: FACTION_GROUP_ID,
      name: "茶馆会",
      kind: "faction",
      members: [{ characterId: LIN_WAN, roleLabel: "密探" }],
      version: 1,
    });
    const entries = planCharacterGroupBatchSettingsBatch([team, faction], [
      { groupId: TEAM_GROUP_ID, settings: { 据点: "旧宅" }, memberRoleLabels: { [SHEN_YAN]: "副手" } },
      { groupId: FACTION_GROUP_ID, settings: { 立场: "中立" } },
      { groupId: uuidv7(), settings: { 立场: "未知" } },
    ]);
    expect(entries.map((entry) => entry.ok)).toEqual([true, true, false]);
    expect(entries[0].plan?.canWriteSourceOfTruth).toBe(false);
    expect(entries[0].plan?.roleLabelChanges).toEqual([
      { characterId: SHEN_YAN, beforeRoleLabel: "牵头人", afterRoleLabel: "副手" },
    ]);
    expect(entries[1].groupName).toBe("茶馆会");
    expect(entries[2].reason).toBe("目标分组不存在");
  });

  it("按组与按类型统计成员、跨组重叠与缺卡情况", () => {
    const cards = [makeCard(SHEN_YAN, "沈砚", "protagonist", 4), makeCard(LIN_WAN, "林晚", "major", 5)];
    const team = makeGroup();
    const faction = CharacterGroupSchema.parse({
      groupId: FACTION_GROUP_ID,
      name: "夜茶会",
      kind: "faction",
      members: [{ characterId: LIN_WAN, roleLabel: "联络" }],
      version: 1,
    });
    const family = CharacterGroupSchema.parse({
      groupId: FAMILY_GROUP_ID,
      name: "林氏",
      kind: "family",
      members: [{ characterId: LIN_WAN, roleLabel: "族人" }],
      version: 1,
    });
    const summary = computeCharacterGroupEnsembleSummary([team, faction, family], cards);
    expect(summary.groupCount).toBe(3);
    expect(summary.distinctCharacterCount).toBe(3);
    expect(summary.overlappingCharacterIds).toEqual([LIN_WAN]);
    expect(summary.kindSummaries.map((entry) => entry.kind)).toEqual(["faction", "family", "team"]);
    expect(summary.statisticsByGroupId[TEAM_GROUP_ID].knownMemberCount).toBe(2);
    expect(summary.statisticsByGroupId[TEAM_GROUP_ID].unknownMemberIds).toEqual([MISSING_MEMBER]);
    expect(summary.statisticsByGroupId[TEAM_GROUP_ID].averageVoiceSampleCount).toBe(4.5);
    expect(listGroupsForCharacter(LIN_WAN, [team, faction, family], cards).map((group) => group.groupId))
      .toEqual([TEAM_GROUP_ID, FACTION_GROUP_ID, FAMILY_GROUP_ID]);
  });

  it("中文路径与中文 2 字人名混合场景不影响分组统计与只读计划", () => {
    const cards = [makeCard(SHEN_YAN, "沈砚", "protagonist", 3)];
    const group = CharacterGroupSchema.parse({
      groupId: TEAM_GROUP_ID,
      name: "第一卷/茶寮·夜话/沈砚同盟",
      kind: "other",
      members: [{ characterId: SHEN_YAN, roleLabel: "牵头" }],
      version: 1,
    });
    const summary = computeCharacterGroupEnsembleSummary([group], cards);
    expect(summary.statisticsByGroupId[TEAM_GROUP_ID].groupName).toBe("第一卷/茶寮·夜话/沈砚同盟");
    expect(summary.statisticsByGroupId[TEAM_GROUP_ID].knownMemberCount).toBe(1);
    const plan = planGroupMembershipChanges(group, [SHEN_YAN]);
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.plan.changes).toEqual([]);
    }
  });
});
