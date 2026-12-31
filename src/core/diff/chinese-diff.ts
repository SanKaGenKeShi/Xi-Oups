import { diffWords, type Change } from "diff";

export type ChineseDiffKind = "added" | "removed" | "unchanged";

export interface ChineseDiffPart {
  readonly kind: ChineseDiffKind;
  readonly text: string;
}

export interface ChineseDiffResult {
  readonly parts: readonly ChineseDiffPart[];
  readonly hasChanges: boolean;
}

const CHINESE_WORD_SEGMENTER = new Intl.Segmenter("zh", { granularity: "word" });

function classifyChange(change: Change): ChineseDiffKind {
  if (change.added) {
    return "added";
  }
  if (change.removed) {
    return "removed";
  }
  return "unchanged";
}

export function computeChineseDiff(oldText: string, newText: string): ChineseDiffResult {
  const changes = diffWords(oldText, newText, {
    intlSegmenter: CHINESE_WORD_SEGMENTER,
  });
  const parts = changes.map((change) => ({
    kind: classifyChange(change),
    text: change.value,
  }));
  return {
    parts,
    hasChanges: parts.some((part) => part.kind !== "unchanged"),
  };
}
