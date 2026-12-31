import {
  evaluateEffectiveState,
  type EffectiveState,
  type StateEventStream,
} from '../../core/character/state-event-stream';
import type { ResolvedMention } from '../editor-infra/mention-decoration';

export type MentionCategory = 'character' | 'term' | 'suspected-person';

export interface MentionHoverCardView {
  readonly displayName: string;
  readonly canonicalName: string | null;
  readonly category: MentionCategory;
  readonly categoryLabel: string;
  readonly summary: string | null;
  readonly effectiveStateSummary: string | null;
  readonly canCreateCharacterCard: boolean;
  readonly evaluatedAtNarrativeOrder: number;
}

const CATEGORY_LABELS: Readonly<Record<MentionCategory, string>> = {
  character: '角色卡',
  term: '术语',
  'suspected-person': '疑似人名',
};

const INJURY_SEVERITY_LABELS: Readonly<Record<string, string>> = {
  unharmed: '无伤',
  bruised: '擦伤',
  minor: '轻伤',
  moderate: '中伤',
  severe: '重伤',
  critical: '危重',
};

/** 仅汇总展示字段；即时状态由状态事件流按叙事位置求值，不读取或改写正文真源。 */
export function summarizeEffectiveState(effectiveState: EffectiveState): string | null {
  const fragments: string[] = [];
  if (effectiveState.lifeState === 'dead') {
    fragments.push('已故');
  }
  if (effectiveState.injurySeverity !== 'unharmed') {
    fragments.push(`伤情：${INJURY_SEVERITY_LABELS[effectiveState.injurySeverity] ?? effectiveState.injurySeverity}`);
  }
  if (effectiveState.location !== null) {
    fragments.push(`位置：${effectiveState.location.locationName}`);
  }
  if (effectiveState.faction !== null) {
    fragments.push(`归属：${effectiveState.faction.factionName}`);
  }
  if (effectiveState.possessions.size > 0) {
    const itemNames = [...effectiveState.possessions.values()].map((item) => item.itemName);
    fragments.push(`持有：${itemNames.join('、')}`);
  }
  return fragments.length === 0 ? null : fragments.join('；');
}

export interface BuildMentionHoverCardOptions {
  readonly mention: ResolvedMention;
  readonly narrativeOrder: number;
  readonly stateEvents?: StateEventStream;
  readonly canonicalName?: string | null;
  readonly isSuspectedPerson?: boolean;
  readonly canCreateCharacterCard?: boolean;
}

export function buildMentionHoverCardView(
  options: BuildMentionHoverCardOptions,
): MentionHoverCardView {
  const { mention, narrativeOrder } = options;
  const isSuspectedPerson = options.isSuspectedPerson === true;
  const category: MentionCategory = isSuspectedPerson
    ? 'suspected-person'
    : mention.kind === 'term'
      ? 'term'
      : 'character';
  const summary = mention.summary?.trim() ?? '';
  let effectiveStateSummary = mention.effectiveStateSummary?.trim() ?? '';

  if (category === 'character' && mention.targetEntityId !== undefined && options.stateEvents !== undefined) {
    const effectiveState = evaluateEffectiveState(
      options.stateEvents,
      narrativeOrder,
      null,
      undefined,
      mention.targetEntityId,
    );
    effectiveStateSummary = summarizeEffectiveState(effectiveState) ?? '';
  }

  return {
    displayName: mention.displayName,
    canonicalName: options.canonicalName ?? (category === 'character' ? mention.displayName : null),
    category,
    categoryLabel: CATEGORY_LABELS[category],
    summary: summary.length > 0 ? summary : null,
    effectiveStateSummary: effectiveStateSummary.length > 0 ? effectiveStateSummary : null,
    canCreateCharacterCard: options.canCreateCharacterCard ?? isSuspectedPerson,
    evaluatedAtNarrativeOrder: narrativeOrder,
  };
}

export function createDisplayNameFromMention(mention: ResolvedMention): string {
  return mention.displayName.trim();
}
