import { describe, expect, it } from 'vitest';
import {
  MAX_GRAPH_NODES,
  adaptDualAxisTimeline,
  adaptRelationshipGraph,
  buildPaginationEntries,
  detectCyclicRelations,
  edgeStyleForTrust,
  type CharacterGraphNodeInput,
  type CharacterRelationInput,
  type TimelineEventInput,
} from './graph-data-adapter';

const firstActId = '019a0000-0000-7000-8000-000000000001';
const secondActId = '019a0000-0000-7000-8000-000000000002';
const firstSequenceId = '019a0000-0000-7000-8000-000000000011';
const secondSequenceId = '019a0000-0000-7000-8000-000000000012';

interface NamedCharacter {
  characterId: string;
  canonicalName: string;
}

const twoCharacterNames: NamedCharacter[] = [
  { characterId: '019a0000-0000-7000-8000-000000001001', canonicalName: '沈砚' },
  { characterId: '019a0000-0000-7000-8000-000000001002', canonicalName: '林舟' },
];

function makeCharacters(count: number): CharacterGraphNodeInput[] {
  return Array.from({ length: count }, (_, index) => ({
    characterId: `019a0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
    canonicalName: `角色${index + 1}`,
    actId: firstActId,
  }));
}

function makeEvents(count: number): TimelineEventInput[] {
  return Array.from({ length: count }, (_, index) => ({
    eventId: `event-${index + 1}`,
    title: `场景${index + 1}`,
    narrativeOrder: index,
    actId: firstActId,
    sequenceId: firstSequenceId,
  }));
}

describe('adaptRelationshipGraph', () => {
  it('保留 2 字中文人名与有向关系，并按信任度区分颜色和粗细', () => {
    const [shenYan, linZhou] = twoCharacterNames;
    const relations: CharacterRelationInput[] = [
      {
        relationId: 'rel-1',
        sourceCharacterId: shenYan.characterId,
        targetCharacterId: linZhou.characterId,
        publicAttitude: '客气',
        trueAttitude: '戒备',
        trustLevel: -3,
        startActId: firstActId,
        startSequenceId: firstSequenceId,
      },
      {
        relationId: 'rel-2',
        sourceCharacterId: linZhou.characterId,
        targetCharacterId: shenYan.characterId,
        publicAttitude: '敬重',
        trueAttitude: '信赖',
        trustLevel: 4,
        startActId: firstActId,
        startSequenceId: firstSequenceId,
      },
    ];
    const trueMode = adaptRelationshipGraph(
      twoCharacterNames.map((character) => ({ ...character, actId: firstActId })),
      relations,
      { actId: firstActId },
    );

    expect(trueMode.nodes.map((node) => node.label)).toEqual(['沈砚', '林舟']);
    expect(trueMode.edges).toHaveLength(2);
    expect(trueMode.edges[0]).toMatchObject({
      source: shenYan.characterId,
      target: linZhou.characterId,
      color: edgeStyleForTrust(-3).color,
      strokeWidth: edgeStyleForTrust(-3).strokeWidth,
      markedAsCyclic: true,
    });
    expect(trueMode.edges[0].label).toContain('戒备');
    expect(trueMode.edges[1].label).toContain('信赖');
    expect(trueMode.edges[1].strokeWidth).toBeGreaterThan(trueMode.edges[0].strokeWidth);

    const publicMode = adaptRelationshipGraph(
      twoCharacterNames.map((character) => ({ ...character, actId: firstActId })),
      relations,
      { actId: firstActId, displayMode: 'public' },
    );
    expect(publicMode.edges[0].label).toContain('客气');
    expect(publicMode.edges[1].label).toContain('敬重');
  });

  it('按卷/幕与章/集/场次分页，边界条目不串页', () => {
    const characters: CharacterGraphNodeInput[] = [
      { characterId: '019a0000-0000-7000-8000-000000002001', canonicalName: '沈砚', actId: firstActId, sequenceId: firstSequenceId },
      { characterId: '019a0000-0000-7000-8000-000000002002', canonicalName: '林舟', actId: firstActId, sequenceId: secondSequenceId },
      { characterId: '019a0000-0000-7000-8000-000000002003', canonicalName: '苏青', actId: secondActId, sequenceId: firstSequenceId },
    ];
    const relations: CharacterRelationInput[] = [
      {
        relationId: 'rel-first-sequence',
        sourceCharacterId: characters[0].characterId,
        targetCharacterId: characters[1].characterId,
        trustLevel: 2,
        startActId: firstActId,
        startSequenceId: firstSequenceId,
      },
      {
        relationId: 'rel-second-act',
        sourceCharacterId: characters[1].characterId,
        targetCharacterId: characters[2].characterId,
        trustLevel: 1,
        startActId: secondActId,
        startSequenceId: firstSequenceId,
      },
    ];

    const firstSequence = adaptRelationshipGraph(characters, relations, {
      actId: firstActId,
      sequenceId: firstSequenceId,
    });
    expect(firstSequence.nodes.map((node) => node.label)).toEqual(['沈砚']);
    expect(firstSequence.edges).toHaveLength(0);

    const firstAct = adaptRelationshipGraph(characters, relations, { actId: firstActId });
    expect(firstAct.nodes.map((node) => node.label)).toEqual(['沈砚', '林舟']);
    expect(firstAct.edges.map((edge) => edge.id)).toEqual(['rel-first-sequence']);

    const secondAct = adaptRelationshipGraph(characters, relations, { actId: secondActId });
    expect(secondAct.nodes.map((node) => node.label)).toEqual(['苏青']);
    expect(secondAct.edges).toHaveLength(0);
  });

  it('对 1000 节点上限做截断保护并报告截断数', () => {
    const characters = makeCharacters(MAX_GRAPH_NODES + 25);
    const result = adaptRelationshipGraph(characters, [], { actId: firstActId });

    expect(result.nodes).toHaveLength(MAX_GRAPH_NODES);
    expect(result.truncatedNodes).toBe(25);
    expect(result.nodes.every((node) => node.isolated)).toBe(true);
  });

  it('检测有向环状关系且不误报单向链与自环', () => {
    const relations: CharacterRelationInput[] = [
      { relationId: 'a-to-b', sourceCharacterId: 'a', targetCharacterId: 'b', trustLevel: 0 },
      { relationId: 'b-to-c', sourceCharacterId: 'b', targetCharacterId: 'c', trustLevel: 0 },
      { relationId: 'c-to-a', sourceCharacterId: 'c', targetCharacterId: 'a', trustLevel: 0 },
      { relationId: 'c-to-d', sourceCharacterId: 'c', targetCharacterId: 'd', trustLevel: 0 },
    ];
    expect(new Set(detectCyclicRelations(relations))).toEqual(
      new Set(['a-to-b', 'b-to-c', 'c-to-a']),
    );
    expect(detectCyclicRelations(relations.slice(0, 2))).toEqual([]);
  });
});

describe('adaptDualAxisTimeline', () => {
  it('按故事时间与叙事顺序双轴映射并标出倒叙事件', () => {
    const timelineEvents: TimelineEventInput[] = [
      {
        eventId: 'scene-1',
        title: '开篇',
        narrativeOrder: 0,
        storyTimeKey: { precision: 'day', startTick: 20, endTick: 20, anchor: null, narrativeOrderFallback: null },
        actId: firstActId,
        sequenceId: firstSequenceId,
      },
      {
        eventId: 'scene-2',
        title: '倒叙往事',
        narrativeOrder: 1,
        storyTimeKey: { precision: 'day', startTick: 5, endTick: 5, anchor: null, narrativeOrderFallback: null },
        actId: firstActId,
        sequenceId: firstSequenceId,
      },
    ];
    const result = adaptDualAxisTimeline(timelineEvents, { actId: firstActId });

    expect(result.events).toHaveLength(2);
    expect(result.events[0].orderMismatch).toBe(true);
    expect(result.events[1].orderMismatch).toBe(true);
    expect(result.orderMismatchCount).toBe(2);
    expect(result.events[0].storyMillis).toBeGreaterThan(result.events[1].storyMillis!);
    expect(result.events[0].narrativeMillis).toBeLessThan(result.events[1].narrativeMillis);
    expect(result.events[0].storyTimeRange).toBe('刻度 20');
  });

  it('按卷/幕分页并保护 1000 条时间线事件上限', () => {
    const events = makeEvents(MAX_GRAPH_NODES + 15);
    const firstPage = adaptDualAxisTimeline(events, {
      actId: firstActId,
      sequenceId: firstSequenceId,
    });
    expect(firstPage.events).toHaveLength(MAX_GRAPH_NODES);
    expect(firstPage.truncatedEvents).toBe(15);

    const emptySecondAct = adaptDualAxisTimeline(events, { actId: secondActId });
    expect(emptySecondAct.events).toHaveLength(0);
  });

  it('生成卷/幕分页目录与页标签', () => {
    const entries = buildPaginationEntries(
      [
        { eventId: 'e1', title: '', narrativeOrder: 0, actId: firstActId, sequenceId: firstSequenceId },
        { eventId: 'e2', title: '', narrativeOrder: 1, actId: firstActId, sequenceId: secondSequenceId },
      ],
      new Map([[firstActId, '第一卷']]),
      new Map([[firstSequenceId, '第一章']]),
    );
    expect(entries.map((entry) => entry.actLabel)).toEqual(['第一卷', '第一卷', '第一卷']);
    expect(entries.map((entry) => entry.sequenceLabel)).toEqual(['全卷/幕', '第一章', '章/集/场次 019a0000']);
  });
});
