import { describe, expect, it, vi } from 'vitest';
import { createDerivationCache } from './derivation-cache';

describe('createDerivationCache', () => {
  it('同一批不可变输入命中缓存，输入变化后重新计算', () => {
    const compute = vi.fn((items: readonly string[], limit: number) => items.slice(0, limit));
    const cached = createDerivationCache(compute);
    const first = ['沈砚', '林舟'];

    expect(cached(first, 1)).toEqual(['沈砚']);
    expect(cached(first, 1)).toEqual(['沈砚']);
    expect(compute).toHaveBeenCalledTimes(1);

    expect(cached([...first], 1)).toEqual(['沈砚']);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(cached(first, 2)).toEqual(['沈砚', '林舟']);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('缓存有界，不随不同输入无限增长', () => {
    const compute = vi.fn((key: string) => ({ key }));
    const cached = createDerivationCache(compute, 2);

    cached('沈砚');
    cached('林舟');
    cached('苏青');
    expect(cached('沈砚')).toEqual({ key: '沈砚' });
    expect(compute).toHaveBeenCalledTimes(4);
  });
});
