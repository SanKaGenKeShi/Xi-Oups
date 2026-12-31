import { describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import {
  RelationshipChangeEventSchema,
  RelationshipBaselineSchema,
  type RelationshipBaseline,
  type RelationshipChangeEvent,
} from '../../core/character/relation-events';
import {
  buildRelationEventDraft,
  buildRelationEventEditorState,
  EMPTY_RELATION_EVENT_DRAFT,
  formatRelationDelta,
} from './relation-event-ui';

function createBaseline(): RelationshipBaseline {
  return RelationshipBaselineSchema.parse({
    relationEntryId: uuidv7(),
    ownerCharacterId: uuidv7(),
    targetCharacterId: uuidv7(),
    publicAttitude: '同僚',
    trueAttitude: '戒备',
    trustLevel: -1,
    powerDifference: 0,
  });
}

function createChangeEvent(
  baseline: RelationshipBaseline,
  overrides: Partial<RelationshipChangeEvent> = {},
): RelationshipChangeEvent {
  return RelationshipChangeEventSchema.parse({
    eventId: uuidv7(),
    relationEntryId: baseline.relationEntryId,
    ownerCharacterId: baseline.ownerCharacterId,
    targetCharacterId: baseline.targetCharacterId,
    startSceneId: uuidv7(),
    narrativeOrder: 2,
    trustDelta: 2,
    powerDifferenceDelta: -1,
    trueAttitude: '缓和',
    ...overrides,
  });
}

describe('F2.5 关系变化事件界面辅助', () => {
  it('草稿按基线与叙事位置装配有向事件草案', () => {
    const baseline = createBaseline();
    const sceneId = uuidv7();
    const event = buildRelationEventDraft(baseline, {
      ...EMPTY_RELATION_EVENT_DRAFT,
      narrativeOrderText: '4',
      startSceneId: sceneId,
      trustDeltaText: '-2',
      powerDifferenceDeltaText: '1',
      trueAttitude: '猜忌',
    });

    expect(event).not.toBeNull();
    expect(event?.relationEntryId).toBe(baseline.relationEntryId);
    expect(event?.ownerCharacterId).toBe(baseline.ownerCharacterId);
    expect(event?.targetCharacterId).toBe(baseline.targetCharacterId);
    expect(event?.startSceneId).toBe(sceneId);
    expect(event?.narrativeOrder).toBe(4);
    expect(event?.trustDelta).toBe(-2);
    expect(event?.powerDifferenceDelta).toBe(1);
    expect(formatRelationDelta(-2)).toBe('-2');
    expect(formatRelationDelta(3)).toBe('+3');
    expect(
      buildRelationEventDraft(baseline, {
        ...EMPTY_RELATION_EVENT_DRAFT,
        narrativeOrderText: '不合法',
        startSceneId: sceneId,
      }),
    ).toBeNull();
  });

  it('按叙事位置求值即时关系并报告越界、重复位置与基线不一致冲突', () => {
    const baseline = createBaseline();
    const first = createChangeEvent(baseline, { narrativeOrder: 1, trustDelta: 2, powerDifferenceDelta: -1 });
    const second = createChangeEvent(baseline, { narrativeOrder: 3, trustDelta: 9 });
    const duplicateOrder = createChangeEvent(baseline, { narrativeOrder: 3, trustDelta: 1 });
    const mismatched = createChangeEvent(baseline, {
      narrativeOrder: 4,
      ownerCharacterId: uuidv7(),
    });

    const state = buildRelationEventEditorState(
      baseline,
      [first, second, duplicateOrder, mismatched],
      3,
    );

    expect(state.items.map((item) => item.event.narrativeOrder)).toEqual([1, 3, 3, 4]);
    expect(state.effectiveState.trustLevel).toBe(5);
    expect(state.effectiveState.powerDifference).toBe(-3);
    expect(state.effectiveState.trueAttitude).toBe('缓和');
    expect(state.conflicts.map((conflict) => conflict.kind)).toEqual(
      expect.arrayContaining([
        'trust-out-of-range',
        'duplicate-event-order',
        'mismatched-relation-entry',
      ]),
    );
    expect(state.items.find((item) => item.event.eventId === second.eventId)?.conflicts).not.toHaveLength(0);
  });
});
