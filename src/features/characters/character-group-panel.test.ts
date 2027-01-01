import { describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { CharacterCardSchema, type CharacterCard } from '../../core/character/character-card';
import {
  CharacterGroupSchema,
  computeCharacterGroupStatistics,
  listCardGroups,
  planCharacterGroupBatchSettings,
} from '../../core/character/character-group';

function makeCard(id: string, canonicalName: string, sampleCount: number): CharacterCard {
  return CharacterCardSchema.parse({
    id,
    version: 1,
    canonicalName,
    displayName: canonicalName,
    identityLayer: { importance: 'protagonist', affiliation: '茶馆' },
    voiceSampleLibrary: {
      positiveSamples: Array.from({ length: sampleCount }, (_, index) => ({
        id: uuidv7(),
        text: `${canonicalName}正例${index + 1}`,
        isPositiveExample: true,
      })),
      negativeSamples: [],
    },
  });
}

describe('F2.14 分组与群像只读 UI 领域联动', () => {
  it('2 字中文人名「沈砚」与分组统计、所属分组过滤一致', () => {
    const shenYan = makeCard('01900000-0000-7000-8000-000000000001', '沈砚', 4);
    const linWan = makeCard('01900000-0000-7000-8000-000000000002', '林晚', 5);
    const group = CharacterGroupSchema.parse({
      groupId: '01900000-0000-7000-8000-000000000011',
      name: '茶馆同盟',
      kind: 'team',
      summary: '沈砚与林晚因茶案结盟',
      sharedSettings: { 据点: '茶馆', 暗号: '茶杯' },
      members: [
        { characterId: shenYan.id, roleLabel: '牵头人', joinedAtNarrativeOrder: 1 },
        { characterId: linWan.id, roleLabel: '联络人', joinedAtNarrativeOrder: 2 },
        { characterId: '01900000-0000-7000-8000-000000000099', roleLabel: '待建卡' },
      ],
      version: 2,
    });

    const statistics = computeCharacterGroupStatistics(group, [shenYan, linWan]);
    expect(statistics.groupName).toBe('茶馆同盟');
    expect(statistics.memberCount).toBe(3);
    expect(statistics.knownMemberCount).toBe(2);
    expect(statistics.unknownMemberIds).toEqual(['01900000-0000-7000-8000-000000000099']);
    expect(statistics.averageVoiceSampleCount).toBe(4.5);
    expect(statistics.settingCount).toBe(2);
    expect(statistics.importanceCounts).toEqual({ protagonist: 2 });
    expect(listCardGroups(shenYan, [group]).map((entry) => entry.groupId)).toEqual([group.groupId]);
    expect(listCardGroups(makeCard(uuidv7(), '陆青', 3), [group])).toEqual([]);
  });

  it('批量设定预览计划只读且 canWriteSourceOfTruth=false，非法成员拒绝生成', () => {
    const shenYan = makeCard('01900000-0000-7000-8000-000000000001', '沈砚', 3);
    const group = CharacterGroupSchema.parse({
      groupId: '01900000-0000-7000-8000-000000000011',
      name: '茶馆同盟',
      kind: 'faction',
      sharedSettings: { 据点: '茶馆' },
      members: [{ characterId: shenYan.id, roleLabel: '牵头人', joinedAtNarrativeOrder: 1 }],
      version: 3,
    });

    const valid = planCharacterGroupBatchSettings(group, {
      groupId: group.groupId,
      settings: { 据点: '旧码头', 暗号: '灯影' },
      memberRoleLabels: { [shenYan.id]: '主事人' },
    });
    expect(valid.ok).toBe(true);
    expect(valid.plan?.canWriteSourceOfTruth).toBe(false);
    expect(valid.plan?.groupVersion).toBe(3);
    expect(valid.plan?.settings).toEqual({ 据点: '旧码头', 暗号: '灯影' });
    expect(valid.plan?.roleLabelChanges).toEqual([
      { characterId: shenYan.id, beforeRoleLabel: '牵头人', afterRoleLabel: '主事人' },
    ]);
    expect(group.sharedSettings).toEqual({ 据点: '茶馆' });
    expect(group.members[0]?.roleLabel).toBe('牵头人');

    const invalid = planCharacterGroupBatchSettings(group, {
      groupId: group.groupId,
      settings: {},
      memberRoleLabels: { [uuidv7()]: '无名' },
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.plan).toBeNull();
    expect(invalid.reason).toContain('不在分组内');
  });
});
