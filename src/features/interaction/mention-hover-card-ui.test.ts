import { describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import { evaluateEffectiveState, type StateEvent, type StateEventStream } from '../../core/character/state-event-stream';
import type { ResolvedMention } from '../editor-infra/mention-decoration';
import {
  buildMentionHoverCardView,
  createDisplayNameFromMention,
  summarizeEffectiveState,
} from './mention-hover-card-ui';

const characterId = uuidv7();

const shenYanMention: ResolvedMention = {
  displayName: '沈砚',
  kind: 'character',
  summary: '案卷修撰',
  targetEntityId: characterId,
};

const stateEvents: StateEventStream = [
  {
    id: uuidv7(),
    type: 'injury',
    targetCharacterId: characterId,
    narrativeOrder: 3,
    payload: {
      kind: 'injury',
      state: { severity: 'minor', description: '左臂擦伤', bodyParts: ['左臂'] },
    },
  },
  {
    id: uuidv7(),
    type: 'location',
    targetCharacterId: characterId,
    narrativeOrder: 5,
    payload: { kind: 'location', locationId: null, locationName: '藏书阁' },
  },
  {
    id: uuidv7(),
    type: 'death',
    targetCharacterId: characterId,
    narrativeOrder: 9,
    payload: { kind: 'death', state: 'dead', cause: '旧案' },
  },
];

describe('悬停即时状态卡纯函数', () => {
  it('按叙事位置求值即时状态，后续事件不提前生效', () => {
    const beforeInjury = buildMentionHoverCardView({
      mention: shenYanMention,
      narrativeOrder: 2,
      stateEvents,
    });
    expect(beforeInjury.category).toBe('character');
    expect(beforeInjury.categoryLabel).toBe('角色卡');
    expect(beforeInjury.canonicalName).toBe('沈砚');
    expect(beforeInjury.effectiveStateSummary).toBeNull();

    const afterInjury = buildMentionHoverCardView({
      mention: shenYanMention,
      narrativeOrder: 4,
      stateEvents,
    });
    expect(afterInjury.effectiveStateSummary).toBe('伤情：轻伤');

    const afterLocation = buildMentionHoverCardView({
      mention: shenYanMention,
      narrativeOrder: 6,
      stateEvents,
    });
    expect(afterLocation.effectiveStateSummary).toBe('伤情：轻伤；位置：藏书阁');

    const afterDeath = buildMentionHoverCardView({
      mention: shenYanMention,
      narrativeOrder: 10,
      stateEvents,
    });
    expect(afterDeath.effectiveStateSummary).toBe('已故；位置：藏书阁');
  });

  it('疑似人名归类为一键建卡场景，术语不提供建卡动作', () => {
    const suspected: ResolvedMention = { displayName: '沈小砚', kind: 'character' };
    const suspectedView = buildMentionHoverCardView({
      mention: suspected,
      narrativeOrder: 1,
      isSuspectedPerson: true,
    });
    expect(suspectedView.category).toBe('suspected-person');
    expect(suspectedView.categoryLabel).toBe('疑似人名');
    expect(suspectedView.canCreateCharacterCard).toBe(true);
    expect(createDisplayNameFromMention(suspected)).toBe('沈小砚');

    const term: ResolvedMention = { displayName: '玄铁令', kind: 'term', summary: '门派信物' };
    const termView = buildMentionHoverCardView({ mention: term, narrativeOrder: 1 });
    expect(termView.category).toBe('term');
    expect(termView.categoryLabel).toBe('术语');
    expect(termView.canCreateCharacterCard).toBe(false);
    expect(termView.summary).toBe('门派信物');
  });

  it('状态事件按目标角色 ID 过滤，并支持直接传入求值摘要', () => {
    const otherCharacterEvents: StateEvent[] = [
      {
        id: uuidv7(),
        type: 'location',
        targetCharacterId: uuidv7(),
        narrativeOrder: 1,
        payload: { kind: 'location', locationId: null, locationName: '客栈' },
      },
    ];
    const view = buildMentionHoverCardView({
      mention: shenYanMention,
      narrativeOrder: 5,
      stateEvents: otherCharacterEvents,
    });
    expect(view.effectiveStateSummary).toBeNull();

    const presetView = buildMentionHoverCardView({
      mention: { ...shenYanMention, effectiveStateSummary: '伤情：minor' },
      narrativeOrder: 5,
    });
    expect(presetView.effectiveStateSummary).toBe('伤情：minor');
  });

  it('即时状态摘要覆盖持有物与归属', () => {
    const itemEvent: StateEvent = {
      id: uuidv7(),
      type: 'possession',
      targetCharacterId: characterId,
      narrativeOrder: 1,
      payload: { kind: 'possession', itemId: 'item-1', itemName: '玄铁令', acquired: true },
    };
    const factionEvent: StateEvent = {
      id: uuidv7(),
      type: 'faction',
      targetCharacterId: characterId,
      narrativeOrder: 2,
      payload: { kind: 'faction', factionId: 'faction-1', factionName: '藏书阁' },
    };
    const cardView = buildMentionHoverCardView({
      mention: shenYanMention,
      narrativeOrder: 3,
      stateEvents: [itemEvent, factionEvent],
    });
    expect(cardView.evaluatedAtNarrativeOrder).toBe(3);
    const effectiveState = evaluateEffectiveState(
      [itemEvent, factionEvent],
      cardView.evaluatedAtNarrativeOrder,
      null,
      undefined,
      characterId,
    );
    expect(summarizeEffectiveState(effectiveState)).toBe('归属：藏书阁；持有：玄铁令');
  });
});
