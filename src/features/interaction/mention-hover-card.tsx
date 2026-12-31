import type { StateEventStream } from '../../core/character/state-event-stream';
import type { ResolvedMention } from '../editor-infra/mention-decoration';
import {
  buildMentionHoverCardView,
  createDisplayNameFromMention,
  type MentionHoverCardView,
} from './mention-hover-card-ui';

export interface MentionHoverCardProps {
  readonly mention: ResolvedMention;
  readonly narrativeOrder: number;
  readonly stateEvents?: StateEventStream;
  readonly canonicalName?: string | null;
  readonly isSuspectedPerson?: boolean;
  readonly onCreateCharacterCard?: (displayName: string) => void;
}

/** 悬停卡片只展示按叙事位置求值的即时状态；新建角色卡是显式人工动作，不改动正文真源。 */
export function MentionHoverCard({
  mention,
  narrativeOrder,
  stateEvents,
  canonicalName,
  isSuspectedPerson,
  onCreateCharacterCard,
}: MentionHoverCardProps) {
  const view: MentionHoverCardView = buildMentionHoverCardView({
    mention,
    narrativeOrder,
    stateEvents,
    canonicalName,
    isSuspectedPerson,
    canCreateCharacterCard: onCreateCharacterCard !== undefined || isSuspectedPerson === true,
  });

  return (
    <section
      className="interaction-pane"
      aria-label="悬停即时状态卡"
      data-mention-category={view.category}
      data-narrative-order={String(view.evaluatedAtNarrativeOrder)}
    >
      <div className="interaction-pane__header">
        <h3>{view.canonicalName ?? view.displayName}</h3>
        <span className="interaction-pane__badge">{view.categoryLabel}</span>
        {view.canonicalName !== null && view.canonicalName !== view.displayName && (
          <span className="interaction-pane__hint">正文指称：{view.displayName}</span>
        )}
      </div>
      {view.summary !== null && <p className="interaction-pane__hint">{view.summary}</p>}
      {view.effectiveStateSummary !== null ? (
        <p aria-label="即时状态摘要">{view.effectiveStateSummary}</p>
      ) : (
        <p className="interaction-pane__hint" aria-label="即时状态摘要">
          {view.category === 'character' ? (
            <>叙事顺序 <span className="xi-numeric">{view.evaluatedAtNarrativeOrder}</span> 处暂无状态事件</>
          ) : (
            '术语无角色状态事件'
          )}
        </p>
      )}
      {view.category === 'character' && (
        <p className="interaction-pane__hint">
          求值叙事顺序：<span className="xi-numeric">{view.evaluatedAtNarrativeOrder}</span>
        </p>
      )}
      {view.category === 'suspected-person' && (
        <p className="interaction-pane__hint">
          疑似人名尚未绑定角色卡；仅生成建议，不自动修改正文。
        </p>
      )}
      {view.canCreateCharacterCard && (
        <button
          type="button"
          className="xi-feature-button"
          disabled={onCreateCharacterCard === undefined}
          onClick={() => onCreateCharacterCard?.(createDisplayNameFromMention(mention))}
        >
          一键建卡
        </button>
      )}
    </section>
  );
}
