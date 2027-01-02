export const MAX_DERIVATION_CACHE_ENTRIES = 8;

interface CacheEntry<Result> {
  readonly inputs: readonly unknown[];
  readonly result: Result;
}

/**
 * 可视化派生只在同一批不可变输入上复用结果；按引用判等使缓存与渲染帧同步失效，
 * 避免用串行化键对整本正文做额外全量遍历。
 */
export function createDerivationCache<Input extends readonly unknown[], Result>(
  compute: (...inputs: Input) => Result,
  maxEntries = MAX_DERIVATION_CACHE_ENTRIES,
): (...inputs: Input) => Result {
  let entries: CacheEntry<Result>[] = [];
  return (...inputs: Input): Result => {
    const hit = entries.find((entry) =>
      entry.inputs.length === inputs.length &&
      entry.inputs.every((input, index) => input === inputs[index]),
    );
    if (hit !== undefined) {
      return hit.result;
    }
    const result = compute(...inputs);
    entries = [{ inputs: [...inputs], result }, ...entries].slice(0, Math.max(1, maxEntries));
    return result;
  };
}
