import { describe, expect, it } from 'vitest';
import { deriveIncrementalFactQueueItems } from './use-review-derivations';
import type { ConsistencyIssue } from '../core/consistency/rule-engine';

function issue(ruleId: string, characterId: string | null = '01950000-0000-7000-8000-000000000001'): ConsistencyIssue {
  return {
    ruleId,
    severity: 'error',
    title: '一致性问题',
    message: '待确认事实候选',
    narrativeOrder: 3,
    sceneId: '01950000-0000-7000-8000-000000000002',
    characterId,
    suppressionKey: `candidate:${ruleId}`,
    evidence: {},
  };
}

describe('F2.12 incremental fact derivation from consistency issues', () => {
  it('maps real rule IDs to pending fact candidates without writing truth source', () => {
    const candidates = deriveIncrementalFactQueueItems([
      issue('f7.1.name-alias-spelling'),
      issue('f7.1.deceased-appearance'),
      issue('f7.1.time-inversion'),
      issue('f7.2.knowledge-boundary'),
      issue('f7.1.item-possession-conflict'),
      issue('f7.3.overdue-foreshadow'),
    ]);

    expect(candidates.map((item) => item.incrementalFact?.kind)).toEqual([
      'identity-addition',
      'card-contradiction',
      'anchored-state-change',
      'anchored-state-change',
    ]);
    expect(candidates.every((item) => item.incrementalFact?.characterId !== undefined)).toBe(true);
    expect(candidates.every((item) => item.incrementalFact?.narrativeAnchor?.narrativeOrder === 3)).toBe(true);
    expect(candidates.every((item) => item.reviewNote?.includes('人工确认'))).toBe(true);
  });

  it('excludes issues without a bound character', () => {
    const candidates = deriveIncrementalFactQueueItems([
      issue('f7.1.deceased-appearance', null),
      issue('f7.1.name-alias-spelling'),
    ]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].incrementalFact?.kind).toBe('identity-addition');
  });
});
