import { describe, expect, it } from "vitest";
import { v7 } from "uuid";
import { CharacterCardSchema } from "./character-card";
import {
  CHARACTER_GROUP_KIND_LABELS,
  CharacterGroupSchema,
  computeCharacterGroupStatistics,
  listCardGroups,
  planCharacterGroupBatchSettings,
} from "./character-group";

const SHEN_YAN = "01900000-0000-7000-8000-000000000001";
const LIN_WAN = "01900000-0000-7000-8000-000000000002";
const GROUP_ID = "01900000-0000-7000-8000-000000000011";
const MISSING_MEMBER = "01900000-0000-7000-8000-000000000099";

function makeCard(id: string, name: string, importance: "protagonist" | "major", sampleCount: number) {
  return CharacterCardSchema.parse({
    id,
    version: 1,
    canonicalName: name,
    displayName: name,
    identityLayer: { importance },
    voiceSampleLibrary: {
      positiveSamples: Array.from({ length: sampleCount }, (_, index) => ({
        id: v7(),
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
    summary: "沈砚与林晚因茶案结盟",
    sharedSettings: { 据点: "茶馆", 暗号: "茶杯" },
    members: [
      { characterId: SHEN_YAN, roleLabel: "牵头人", joinedAtNarrativeOrder: 1 },
      { characterId: LIN_WAN, roleLabel: "联络人", joinedAtNarrativeOrder: 2 },
    ],
    version: 2,
  });
}

describe("F2.14 分组与群像领域模型", () => {
  it("四类分组标签与稳定 UUIDv7 ID 正确解析，兼容中文 2 字人名", () => {
    expect(CHARACTER_GROUP_KIND_LABELS.faction).toBe("阵营");
    expect(CHARACTER_GROUP_KIND_LABELS.family).toBe("家族");
    expect(CHARACTER_GROUP_KIND_LABELS.team).toBe("团队");
    expect(CHARACTER_GROUP_KIND_LABELS.other).toBe("其他");
    const group = makeGroup();
    expect(group.groupId).toBe(GROUP_ID);
    expect(group.members.map((member) => member.characterId)).toEqual([SHEN_YAN, LIN_WAN]);
  });

  it("按组批量设定只产出只读计划，不改分组或角色卡", () => {
    const group = makeGroup();
    const result = planCharacterGroupBatchSettings(group, {
      groupId: GROUP_ID,
      settings: { 据点: "旧宅", 纪律: "不得独自行动" },
      memberRoleLabels: { [LIN_WAN]: "副牵头人" },
    });
    expect(result.ok).toBe(true);
    expect(result.plan?.kind).toBe("group-batch-setting-plan");
    expect(result.plan?.canWriteSourceOfTruth).toBe(false);
    expect(result.plan?.memberIds).toEqual([SHEN_YAN, LIN_WAN]);
    expect(result.plan?.settings).toEqual({ 据点: "旧宅", 纪律: "不得独自行动" });
    expect(result.plan?.roleLabelChanges).toEqual([
      {
        characterId: LIN_WAN,
        beforeRoleLabel: "联络人",
        afterRoleLabel: "副牵头人",
      },
    ]);
    expect(group.sharedSettings).toEqual({ 据点: "茶馆", 暗号: "茶杯" });
    expect(group.members[1].roleLabel).toBe("联络人");
  });

  it("拒绝组 ID 不匹配与成员不在组内的批量设定", () => {
    const group = makeGroup();
    expect(
      planCharacterGroupBatchSettings(group, {
        groupId: v7(),
        settings: { 据点: "旧宅" },
      }).ok,
    ).toBe(false);
    expect(
      planCharacterGroupBatchSettings(group, {
        groupId: GROUP_ID,
        settings: { 据点: "旧宅" },
        memberRoleLabels: { [MISSING_MEMBER]: "外来者" },
      }).ok,
    ).toBe(false);
  });

  it("统计成员覆盖、重要度分布、台词样本均值与共享设定数量", () => {
    const group = makeGroup();
    const cards = [
      makeCard(SHEN_YAN, "沈砚", "protagonist", 4),
      makeCard(LIN_WAN, "林晚", "major", 3),
    ];
    const stats = computeCharacterGroupStatistics(group, cards);
    expect(stats.memberCount).toBe(2);
    expect(stats.knownMemberCount).toBe(2);
    expect(stats.unknownMemberIds).toEqual([]);
    expect(stats.importanceCounts).toEqual({ protagonist: 1, major: 1 });
    expect(stats.averageVoiceSampleCount).toBe(3.5);
    expect(stats.settingCount).toBe(2);
    expect(listCardGroups(cards[0], [group])).toEqual([group]);
  });

  it("未建卡的成员引用只进入未知清单，不抛错", () => {
    const group = CharacterGroupSchema.parse({
      ...makeGroup(),
      members: [
        ...makeGroup().members,
        { characterId: MISSING_MEMBER, roleLabel: "待建卡" },
      ],
    });
    const stats = computeCharacterGroupStatistics(group, [makeCard(SHEN_YAN, "沈砚", "major", 3)]);
    expect(stats.memberCount).toBe(3);
    expect(stats.knownMemberCount).toBe(1);
    expect(stats.unknownMemberIds).toEqual([LIN_WAN, MISSING_MEMBER]);
    expect(stats.averageVoiceSampleCount).toBe(3);
  });
});
