import { useMemo, useState } from "react";
import { v7 } from "uuid";
import {
  ITEM_IMPORTANCE_LABELS,
  ITEM_IMPORTANCE_ORDER,
  type ItemCard,
  type ItemImportance,
} from "../../core/item/item-card";
import {
  buildPossessionDraft,
  describePossessionEvent,
  evaluateItemPossession,
  HOLDER_KIND_LABELS,
  POSSESSION_ACTION_LABELS,
  type HolderKind,
  type PossessionAction,
  type PossessionEvent,
} from "../../core/item/possession-stream";
import {
  collectPossessionConflictNotices,
  filterItemCards,
  sortPossessionTimelineEvents,
} from "./item-card-ui";
import "./item-card-ui.css";

export interface ItemCardPanelProps {
  readonly cards: readonly ItemCard[];
  readonly possessionEvents: readonly PossessionEvent[];
  readonly selectedItemId: string | null;
  readonly currentNarrativeOrder?: number | null;
  readonly disabled?: boolean;
  readonly onSelectItem: (itemId: string) => void;
  readonly onCreateItem: () => void;
  readonly onUpdateItem: (itemId: string, patch: Partial<ItemCard>) => void;
  readonly onAddPossessionEvent: (event: PossessionEvent) => void;
}

export function ItemCardPanel({
  cards,
  possessionEvents,
  selectedItemId,
  currentNarrativeOrder,
  disabled = false,
  onSelectItem,
  onCreateItem,
  onUpdateItem,
  onAddPossessionEvent,
}: ItemCardPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [importanceFilter, setImportanceFilter] = useState<ItemImportance | "all">("all");
  const [draftAction, setDraftAction] = useState<PossessionAction>("acquired");
  const [draftHolderKind, setDraftHolderKind] = useState<HolderKind>("character");
  const [draftHolderId, setDraftHolderId] = useState("");
  const [draftOrder, setDraftOrder] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [draftError, setDraftError] = useState("");

  const visibleCards = useMemo(() => {
    const searched = filterItemCards(cards, searchQuery);
    return importanceFilter === "all"
      ? searched
      : searched.filter((card) => card.importance === importanceFilter);
  }, [cards, searchQuery, importanceFilter]);

  const selectedCard =
    cards.find((card) => card.id === selectedItemId) ?? visibleCards[0] ?? null;

  const selectedEvents = useMemo(
    () =>
      selectedCard === null
        ? []
        : sortPossessionTimelineEvents(
            possessionEvents.filter((event) => event.itemId === selectedCard.id),
          ),
    [possessionEvents, selectedCard],
  );

  const conflictNotices = useMemo(
    () =>
      selectedCard === null
        ? []
        : collectPossessionConflictNotices(possessionEvents, selectedCard.id),
    [possessionEvents, selectedCard],
  );

  const effectivePossession =
    selectedCard === null || currentNarrativeOrder === undefined || currentNarrativeOrder === null
      ? null
      : evaluateItemPossession(
          possessionEvents,
          currentNarrativeOrder,
          selectedCard.id,
        );

  function handleAddPossessionEvent() {
    if (selectedCard === null || disabled) {
      return;
    }
    const draft = buildPossessionDraft(selectedCard.id, {
      eventId: v7(),
      narrativeOrderText: draftOrder,
      action: draftAction,
      holderKind: draftHolderKind,
      holderIdText: draftHolderId,
      note: draftNote,
    });
    if (draft === null) {
      setDraftError("请填写非负整数叙事顺序；角色与地点持有者须填写稳定 ID");
      return;
    }
    setDraftError("");
    onAddPossessionEvent(draft);
    setDraftOrder("");
    setDraftHolderId("");
    setDraftNote("");
  }

  function updateSelectedCard(patch: Partial<ItemCard>) {
    if (selectedCard !== null && !disabled) {
      onUpdateItem(selectedCard.id, patch);
    }
  }

  return (
    <section className="xi-feature-panel xi-item-panel" aria-label="物品卡">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">物品卡</h2>
        <p className="xi-feature-panel__scope">F3.3 世界设定库 · 第一类实体</p>
      </header>

      <div className="xi-item-panel__filters">
        <label>
          搜索物品
          <input
            type="search"
            value={searchQuery}
            placeholder="规范名、别名、外观或规则（支持 2 字中文物品名）"
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
        <label>
          重要度
          <select
            value={importanceFilter}
            onChange={(event) =>
              setImportanceFilter(event.target.value as ItemImportance | "all")
            }
          >
            <option value="all">全部</option>
            {ITEM_IMPORTANCE_ORDER.map((importance) => (
              <option key={importance} value={importance}>
                {ITEM_IMPORTANCE_LABELS[importance]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="xi-feature-button"
          disabled={disabled}
          onClick={onCreateItem}
        >
          新建物品卡
        </button>
      </div>

      <div className="xi-item-panel__body">
        <aside className="xi-item-panel__list" aria-label="物品列表">
          <p className="xi-item-hint">共 <span className="xi-numeric">{visibleCards.length}</span> 件物品</p>
          {visibleCards.length === 0 ? (
            <p className="xi-item-hint">没有符合筛选条件的物品</p>
          ) : (
            <ul>
              {visibleCards.map((card) => (
                <li key={card.id}>
                  <button
                    type="button"
                    className={
                      selectedCard?.id === card.id
                        ? "xi-character-list-item--selected"
                        : undefined
                    }
                    onClick={() => onSelectItem(card.id)}
                  >
                    <strong>{card.name}</strong>
                    <span>{ITEM_IMPORTANCE_LABELS[card.importance]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="xi-item-panel__detail">
          {selectedCard === null ? (
            <p className="xi-item-hint">暂无物品卡</p>
          ) : (
            <>
              <div className="xi-item-panel__overview">
                <h3>{selectedCard.name}</h3>
                <p className="xi-item-hint">
                  版本 <span className="xi-numeric">{selectedCard.version}</span> · {ITEM_IMPORTANCE_LABELS[selectedCard.importance]}
                  {effectivePossession !== null &&
                    ` · 叙事顺序 ${currentNarrativeOrder} 持有者：${
                      effectivePossession.holderId ??
                      (effectivePossession.isDestroyed ? "已销毁" : HOLDER_KIND_LABELS.unknown)
                    }`}
                </p>
                {conflictNotices.length > 0 && (
                  <div className="xi-item-warning" role="alert">
                    <p>持有者流转冲突 <span className="xi-numeric">{conflictNotices.length}</span> 处，须人工裁决：</p>
                    <ul className="xi-item-panel__conflict-list">
                      {conflictNotices.map((notice) => (
                        <li key={notice.suppressionKey}>{notice.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <section className="xi-feature-section xi-item-form" aria-label="卡片表单">
                <h4>卡片详情</h4>
                <div className="xi-item-form-row">
                  <label>
                    规范名
                    <input
                      type="text"
                      value={selectedCard.name}
                      disabled={disabled}
                      onChange={(event) => updateSelectedCard({ name: event.target.value })}
                    />
                  </label>
                  <label>
                    重要度
                    <select
                      value={selectedCard.importance}
                      disabled={disabled}
                      onChange={(event) =>
                        updateSelectedCard({
                          importance: event.target.value as ItemImportance,
                        })
                      }
                    >
                      {ITEM_IMPORTANCE_ORDER.map((importance) => (
                        <option key={importance} value={importance}>
                          {ITEM_IMPORTANCE_LABELS[importance]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    制造者
                    <input
                      type="text"
                      value={selectedCard.maker}
                      disabled={disabled}
                      onChange={(event) => updateSelectedCard({ maker: event.target.value })}
                    />
                  </label>
                </div>
                <div className="xi-item-form-row">
                  <label>
                    外观
                    <textarea
                      rows={2}
                      value={selectedCard.appearance}
                      disabled={disabled}
                      onChange={(event) =>
                        updateSelectedCard({ appearance: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    规则文本
                    <textarea
                      rows={2}
                      value={selectedCard.properties.ruleText}
                      disabled={disabled}
                      onChange={(event) =>
                        updateSelectedCard({
                          properties: {
                            ...selectedCard.properties,
                            ruleText: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                <div className="xi-item-form-row">
                  <label>
                    来历
                    <textarea
                      rows={2}
                      value={selectedCard.origin.summary}
                      disabled={disabled}
                      onChange={(event) =>
                        updateSelectedCard({
                          origin: { ...selectedCard.origin, summary: event.target.value },
                        })
                      }
                    />
                  </label>
                  <label>
                    自由笔记
                    <textarea
                      rows={2}
                      value={selectedCard.notes.text}
                      disabled={disabled}
                      onChange={(event) =>
                        updateSelectedCard({
                          notes: { ...selectedCard.notes, text: event.target.value },
                        })
                      }
                    />
                  </label>
                </div>
                {selectedCard.properties.restrictions.length > 0 && (
                  <ul className="xi-item-panel__restrictions">
                    {selectedCard.properties.restrictions.map((restriction) => (
                      <li key={restriction.id}>
                        <strong>{restriction.text}</strong>
                        {restriction.condition.length > 0 && ` · 条件：${restriction.condition}`}
                        {restriction.consequence.length > 0 && ` · 后果：${restriction.consequence}`}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="xi-feature-section xi-item-form" aria-label="持有者流转时间线">
                <h4>持有者流转时间线</h4>
                {selectedEvents.length === 0 ? (
                  <p className="xi-item-hint">暂无持有者流转事件</p>
                ) : (
                  <ul className="xi-item-panel__timeline">
                    {selectedEvents.map((event) => (
                      <li key={event.eventId} className="xi-item-form-row">
                        <span className="xi-feature-badge xi-feature-badge--active">
                          叙事顺序 <span className="xi-numeric">{event.narrativeOrder}</span>
                        </span>
                        <span>{describePossessionEvent(event)}</span>
                        {event.note.length > 0 && (
                          <span className="xi-item-hint">{event.note}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="xi-item-event-form">
                  <div className="xi-item-form-row">
                    <label>
                      叙事顺序
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draftOrder}
                        disabled={disabled}
                        onChange={(event) => setDraftOrder(event.target.value)}
                      />
                    </label>
                    <label>
                      流转动作
                      <select
                        value={draftAction}
                        disabled={disabled}
                        onChange={(event) =>
                          setDraftAction(event.target.value as PossessionAction)
                        }
                      >
                        {Object.entries(POSSESSION_ACTION_LABELS).map(([action, label]) => (
                          <option key={action} value={action}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      持有者类别
                      <select
                        value={draftHolderKind}
                        disabled={disabled}
                        onChange={(event) =>
                          setDraftHolderKind(event.target.value as HolderKind)
                        }
                      >
                        {Object.entries(HOLDER_KIND_LABELS).map(([kind, label]) => (
                          <option key={kind} value={kind}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="xi-item-form-row">
                    <label>
                      持有者稳定 ID
                      <input
                        type="text"
                        value={draftHolderId}
                        disabled={disabled || draftHolderKind === "unknown"}
                        placeholder="角色 ID 或地点 ID"
                        onChange={(event) => setDraftHolderId(event.target.value)}
                      />
                    </label>
                    <label>
                      备注
                      <input
                        type="text"
                        value={draftNote}
                        disabled={disabled}
                        onChange={(event) => setDraftNote(event.target.value)}
                      />
                    </label>
                  </div>
                  {draftError.length > 0 && (
                    <p className="xi-item-warning" role="alert">
                      {draftError}
                    </p>
                  )}
                  <div className="xi-item-form-row">
                    <button
                      type="button"
                      className="xi-feature-button"
                      disabled={disabled}
                      onClick={handleAddPossessionEvent}
                    >
                      新增流转事件
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
