import { describe, expect, it } from 'vitest';
import {
  buildSettingNetworkLayout,
  settingNetworkPageRanges,
  type SettingNetworkEntity,
  type SettingNetworkReference,
} from './setting-network-graph';

const entities: readonly SettingNetworkEntity[] = [
  { entityId: 'loc-01', displayName: '茶寮', kind: 'location' },
  { entityId: 'fac-01', displayName: '沈门', kind: 'faction' },
  { entityId: 'item-01', displayName: '玄铁', kind: 'item' },
  { entityId: 'char-01', displayName: '沈砚', kind: 'character' },
  { entityId: 'char-02', displayName: '林清', kind: 'character' },
];

const references: readonly SettingNetworkReference[] = [
  {
    referenceId: 'ref-01',
    sourceEntityId: 'char-01',
    targetEntityId: 'loc-01',
    relationLabel: '到访',
  },
  {
    referenceId: 'ref-02',
    sourceEntityId: 'char-02',
    targetEntityId: 'fac-01',
    relationLabel: '隶属',
  },
  {
    referenceId: 'ref-03',
    sourceEntityId: 'fac-01',
    targetEntityId: 'item-01',
    relationLabel: '持有',
  },
];

describe('设定关联网络纯布局', () => {
  it('保留中文 2 字实体名并正确连接四类设定引用', () => {
    const layout = buildSettingNetworkLayout(entities, references);
    expect(layout.nodes.map((node) => node.data.label)).toEqual([
      '茶寮',
      '沈门',
      '玄铁',
      '沈砚',
      '林清',
    ]);
    expect(layout.edges.map((edge) => [edge.source, edge.target, edge.label])).toEqual([
      ['char-01', 'loc-01', '到访'],
      ['char-02', 'fac-01', '隶属'],
      ['fac-01', 'item-01', '持有'],
    ]);
    expect(layout.truncatedNodes).toBe(0);
    expect(layout.truncatedEdges).toBe(0);
  });

  it('忽略未知实体与重复引用，不生成悬空边', () => {
    const layout = buildSettingNetworkLayout(entities, [
      ...references,
      { referenceId: 'ref-04', sourceEntityId: 'char-01', targetEntityId: 'unknown', relationLabel: '误引用' },
      { referenceId: 'ref-05', sourceEntityId: 'char-01', targetEntityId: 'loc-01', relationLabel: '重复' },
    ]);
    expect(layout.edges).toHaveLength(3);
    expect(layout.truncatedEdges).toBe(1);
    expect(layout.edges.every((edge) => edge.source !== 'unknown' && edge.target !== 'unknown')).toBe(true);
  });

  it('节点上限截断并统计未显示实体', () => {
    const layout = buildSettingNetworkLayout(entities, references, 3);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.truncatedNodes).toBe(2);
    expect(layout.edges.map((edge) => edge.id)).toEqual(['ref-03']);
  });

  it('分页标签保留中文 2 字实体名', () => {
    const ranges = settingNetworkPageRanges(entities);
    expect(ranges.length).toBeGreaterThan(0);
    expect(ranges.some((range) => range.pageLabel.includes('茶寮'))).toBe(true);
    expect(ranges.some((range) => range.pageLabel.includes('沈砚'))).toBe(true);
  });
});
