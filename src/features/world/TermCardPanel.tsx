import { useEffect, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { TERM_CATEGORY_LABELS, type TermCard, type TermCategory } from "../../core/world/term-card";
import {
  createTermDraft,
  filterTermCardsByQuery,
  findTermDraftConflicts,
  parseTermDraft,
  type TermCardDraft,
} from "./term-card-ui";

export const TERM_CATEGORY_ORDER: readonly TermCategory[] = [
  "properNoun",
  "abbreviation",
  "loanword",
  "other",
];

export interface TermCardPanelProps {
  readonly cards: readonly TermCard[];
  readonly selectedTermId?: string | null;
  readonly disabled?: boolean;
  readonly onSelectTerm?: (termId: string) => void;
  readonly onCreateTerm?: (card: TermCard) => void;
  readonly onUpdateTerm?: (card: TermCard) => void;
  readonly onDeleteTerm?: (termId: string) => void;
}

function emptyDraft(): TermCardDraft {
  return {
    canonicalName: "",
    category: "properNoun",
    definition: "",
    aliases: "",
    firstAppearanceLabel: "",
    forbiddenMisspellings: "",
  };
}

export function TermCardPanel({
  cards,
  selectedTermId = null,
  disabled = false,
  onSelectTerm,
  onCreateTerm,
  onUpdateTerm,
  onDeleteTerm,
}: TermCardPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<TermCardDraft>(emptyDraft);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filteredCards = filterTermCardsByQuery(cards, searchQuery);
  const selectedCard =
    cards.find((card) => card.termId === selectedTermId) ?? filteredCards[0] ?? cards[0] ?? null;

  useEffect(() => {
    setEditing(false);
    setCreating(false);
    setErrorMessage(null);
    setDraft(selectedCard === null ? emptyDraft() : createTermDraft(selectedCard));
  }, [selectedCard?.termId, selectedCard?.version]);

  const conflicts = findTermDraftConflicts(draft);
  const canEdit = !disabled && onUpdateTerm !== undefined;

  function beginCreate() {
    setCreating(true);
    setEditing(false);
    setErrorMessage(null);
    setDraft(emptyDraft());
  }

  function save() {
    const baseCard: TermCard =
      selectedCard ?? {
        termId: uuidv7(),
        version: 1,
        canonicalName: "",
        category: "properNoun",
        definition: "",
        aliases: [],
        firstAppearanceSceneId: null,
        firstAppearanceLabel: "",
        forbiddenMisspellings: [],
      };
    const parsed = parseTermDraft(baseCard, draft, { createNew: creating });
    if (parsed === null) {
      setErrorMessage("规范名与释义不能为空，且别名不可重复");
      return;
    }
    setErrorMessage(null);
    if (creating && onCreateTerm !== undefined) {
      onCreateTerm(parsed);
      onSelectTerm?.(parsed.termId);
    } else if (canEdit && selectedCard !== null) {
      onUpdateTerm?.(parsed);
    }
    setCreating(false);
    setEditing(false);
  }

  return (
    <section className="xi-world-card-panel" aria-label="术语词典">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">术语词典</h2>
        <p className="xi-feature-panel__scope">F3.4 术语词典 · 专名/缩写/外来语、释义、首现章节与禁用误写</p>
      </header>

      <div className="xi-world-card-panel__filters">
        <label>
          搜索术语
          <input
            type="search"
            value={searchQuery}
            placeholder="规范名、别名、释义或禁用误写（支持 2 字中文术语）"
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
      </div>

      {!disabled && onCreateTerm !== undefined && (
        <div className="xi-world-card-form-actions">
          <button type="button" onClick={beginCreate}>
            新建术语卡
          </button>
        </div>
      )}

      <div className="xi-world-card-panel__body">
        <aside className="xi-world-card-panel__list" aria-label="术语列表">
          <p className="xi-world-card-hint">
            共 <span className="xi-numeric">{filteredCards.length}</span> 条术语
          </p>
          {filteredCards.length === 0 ? (
            <p className="xi-world-card-hint">没有符合筛选条件的术语</p>
          ) : (
            <ul>
              {filteredCards.map((card) => (
                <li key={card.termId}>
                  <button
                    type="button"
                    className={
                      selectedCard?.termId === card.termId && !creating
                        ? "xi-world-card-list-item--selected"
                        : undefined
                    }
                    onClick={() => onSelectTerm?.(card.termId)}
                  >
                    <strong>{card.canonicalName}</strong>
                    <span>{TERM_CATEGORY_LABELS[card.category]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="xi-world-card-panel__detail">
          {creating ? (
            <form
              className="xi-world-card-form"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <h3 className="xi-feature-section__title">新建术语卡</h3>
              <div className="xi-world-card-form-row">
                <label className="xi-world-card-field">
                  规范名
                  <input
                    value={draft.canonicalName}
                    onChange={(event) => setDraft({ ...draft, canonicalName: event.target.value })}
                  />
                </label>
                <label className="xi-world-card-field">
                  术语类别
                  <select
                    value={draft.category}
                    onChange={(event) =>
                      setDraft({ ...draft, category: event.target.value as TermCategory })
                    }
                  >
                    {TERM_CATEGORY_ORDER.map((category) => (
                      <option key={category} value={category}>
                        {TERM_CATEGORY_LABELS[category]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="xi-world-card-field">
                释义
                <textarea
                  value={draft.definition}
                  onChange={(event) => setDraft({ ...draft, definition: event.target.value })}
                />
              </label>
              <label className="xi-world-card-field">
                别名（顿号或逗号分隔）
                <input
                  value={draft.aliases}
                  onChange={(event) => setDraft({ ...draft, aliases: event.target.value })}
                />
              </label>
              <label className="xi-world-card-field">
                首现章节
                <input
                  value={draft.firstAppearanceLabel}
                  onChange={(event) =>
                    setDraft({ ...draft, firstAppearanceLabel: event.target.value })
                  }
                />
              </label>
              <label className="xi-world-card-field">
                禁用误写（顿号或换行分隔）
                <textarea
                  value={draft.forbiddenMisspellings}
                  onChange={(event) =>
                    setDraft({ ...draft, forbiddenMisspellings: event.target.value })
                  }
                />
              </label>
              {conflicts.length > 0 && (
                <p className="xi-world-card-warning" role="status">
                  规范名、别名与禁用误写冲突：{conflicts.join("、")}
                </p>
              )}
              {errorMessage !== null && (
                <p className="xi-world-card-warning" role="alert">
                  {errorMessage}
                </p>
              )}
              <div className="xi-world-card-form-actions">
                <button type="submit">保存术语卡</button>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setErrorMessage(null);
                    setDraft(selectedCard === null ? emptyDraft() : createTermDraft(selectedCard));
                  }}
                >
                  取消
                </button>
              </div>
            </form>
          ) : selectedCard === null ? (
            <p className="xi-world-card-hint">暂无术语卡</p>
          ) : editing ? (
            <form
              className="xi-world-card-form"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <h3 className="xi-feature-section__title">{selectedCard.canonicalName}</h3>
              <div className="xi-world-card-form-row">
                <label className="xi-world-card-field">
                  规范名
                  <input
                    value={draft.canonicalName}
                    onChange={(event) => setDraft({ ...draft, canonicalName: event.target.value })}
                  />
                </label>
                <label className="xi-world-card-field">
                  术语类别
                  <select
                    value={draft.category}
                    onChange={(event) =>
                      setDraft({ ...draft, category: event.target.value as TermCategory })
                    }
                  >
                    {TERM_CATEGORY_ORDER.map((category) => (
                      <option key={category} value={category}>
                        {TERM_CATEGORY_LABELS[category]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="xi-world-card-field">
                释义
                <textarea
                  value={draft.definition}
                  onChange={(event) => setDraft({ ...draft, definition: event.target.value })}
                />
              </label>
              <label className="xi-world-card-field">
                别名（顿号或逗号分隔）
                <input
                  value={draft.aliases}
                  onChange={(event) => setDraft({ ...draft, aliases: event.target.value })}
                />
              </label>
              <label className="xi-world-card-field">
                首现章节
                <input
                  value={draft.firstAppearanceLabel}
                  onChange={(event) =>
                    setDraft({ ...draft, firstAppearanceLabel: event.target.value })
                  }
                />
              </label>
              <label className="xi-world-card-field">
                禁用误写（顿号或换行分隔）
                <textarea
                  value={draft.forbiddenMisspellings}
                  onChange={(event) =>
                    setDraft({ ...draft, forbiddenMisspellings: event.target.value })
                  }
                />
              </label>
              {conflicts.length > 0 && (
                <p className="xi-world-card-warning" role="status">
                  规范名、别名与禁用误写冲突：{conflicts.join("、")}
                </p>
              )}
              {errorMessage !== null && (
                <p className="xi-world-card-warning" role="alert">
                  {errorMessage}
                </p>
              )}
              <div className="xi-world-card-form-actions">
                <button type="submit">保存修改</button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setErrorMessage(null);
                    setDraft(createTermDraft(selectedCard));
                  }}
                >
                  取消
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="xi-world-card-panel__overview">
                <h3 className="xi-feature-section__title">{selectedCard.canonicalName}</h3>
                <p className="xi-world-card-hint">
                  类别：{TERM_CATEGORY_LABELS[selectedCard.category]} · 版本{" "}
                  <span className="xi-numeric">{selectedCard.version}</span>
                </p>
                {canEdit && (
                  <div className="xi-world-card-form-actions">
                    <button type="button" onClick={() => setEditing(true)}>
                      编辑术语卡
                    </button>
                  </div>
                )}
              </div>

              <section className="xi-world-card-section" aria-label="释义">
                <h4 className="xi-feature-section__title">释义</h4>
                <p>{selectedCard.definition}</p>
              </section>

              <section className="xi-world-card-section" aria-label="别名与首现章节">
                <h4 className="xi-feature-section__title">别名与首现章节</h4>
                {selectedCard.aliases.length > 0 ? (
                  <ul className="xi-world-card-tags">
                    {selectedCard.aliases.map((alias) => (
                      <li key={alias.aliasId}>{alias.text}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="xi-world-card-hint">暂无别名</p>
                )}
                <p className="xi-world-card-hint">
                  首现章节：{selectedCard.firstAppearanceLabel || "未填写"}
                </p>
              </section>

              <section className="xi-world-card-section" aria-label="禁用误写">
                <h4 className="xi-feature-section__title">禁用误写</h4>
                {selectedCard.forbiddenMisspellings.length > 0 ? (
                  <ul className="xi-world-card-tags">
                    {selectedCard.forbiddenMisspellings.map((misspelling) => (
                      <li key={misspelling}>{misspelling}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="xi-world-card-hint">暂无禁用误写</p>
                )}
                {!disabled && onDeleteTerm !== undefined && (
                  <div className="xi-world-card-form-actions">
                    <button type="button" onClick={() => onDeleteTerm(selectedCard.termId)}>
                      删除术语卡
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
