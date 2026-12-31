import { useEffect, useState } from "react";
import type {
  LocationAccessibilityLevel,
  LocationCard,
  LocationType,
} from "../../core/world/location-card";
import type { WorldRule } from "../../core/world/world-rules";
import {
  ACCESSIBILITY_LABELS,
  ACCESSIBILITY_ORDER,
  collectLocationSensoryDetails,
  createLocationDraft,
  filterLocationCards,
  findLocationAliasConflicts,
  joinStringList,
  LOCATION_TYPE_LABELS,
  LOCATION_TYPE_ORDER,
  parseLocationDraft,
  RULE_VISIBILITY_LABELS,
  type LocationCardDraft,
} from "./world-card-ui";
import "./world-card-ui.css";

export interface LocationCardPanelProps {
  readonly cards: readonly LocationCard[];
  readonly characterNamesById?: Readonly<Record<string, string>>;
  readonly sceneTitlesById?: Readonly<Record<string, string>>;
  readonly worldRules?: readonly WorldRule[];
  readonly selectedLocationId: string | null;
  readonly disabled?: boolean;
  readonly onSelectLocation: (locationId: string) => void;
  readonly onUpdateLocation?: (card: LocationCard) => void;
}

export function LocationCardPanel({
  cards,
  characterNamesById = {},
  sceneTitlesById = {},
  worldRules = [],
  selectedLocationId,
  disabled = false,
  onSelectLocation,
  onUpdateLocation,
}: LocationCardPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<LocationType | "all">("all");
  const [editing, setEditing] = useState(false);

  const filteredCards = filterLocationCards(cards, { query: searchQuery, locationType: typeFilter });
  const selectedCard =
    cards.find((card) => card.locationId === selectedLocationId) ??
    filteredCards[0] ??
    cards[0] ??
    null;

  const [draft, setDraft] = useState<LocationCardDraft | null>(
    selectedCard === null ? null : createLocationDraft(selectedCard),
  );
  const [draftError, setDraftError] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setDraftError(null);
    setDraft(selectedCard === null ? null : createLocationDraft(selectedCard));
  }, [selectedCard?.locationId, selectedCard?.version]);

  const aliasConflicts = selectedCard === null ? [] : findLocationAliasConflicts(selectedCard);
  const sensoryDetails = selectedCard === null ? [] : collectLocationSensoryDetails(selectedCard);
  const relatedRules = selectedCard === null
    ? []
    : worldRules.filter((rule) => rule.relatedLocationIds.includes(selectedCard.locationId));

  function saveDraft() {
    if (selectedCard === null || draft === null || onUpdateLocation === undefined) {
      return;
    }
    const updatedCard = parseLocationDraft(selectedCard, draft);
    if (updatedCard === null) {
      setDraftError("规范名不能为空，别名与氛围词不能重复；请检查输入");
      return;
    }
    setDraftError(null);
    setEditing(false);
    onUpdateLocation(updatedCard);
  }

  return (
    <section className="xi-world-card-panel" aria-label="地点卡">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">地点卡</h2>
        <p className="feature-panel__scope">F3.1 地点卡 · 名称别名、风貌感官、氛围、社会规则与关联</p>
      </header>

      <div className="xi-world-card-panel__filters">
        <label>
          搜索地点
          <input
            type="search"
            value={searchQuery}
            placeholder="规范名、别名、地理位置或氛围词（支持 2 字中文地点名）"
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
        <label>
          地点类型
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as LocationType | "all")}
          >
            <option value="all">全部</option>
            {LOCATION_TYPE_ORDER.map((locationType) => (
              <option key={locationType} value={locationType}>
                {LOCATION_TYPE_LABELS[locationType]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="xi-world-card-panel__body">
        <aside className="xi-world-card-panel__list" aria-label="地点列表">
          <p className="xi-world-card-hint">共 <span className="xi-numeric">{filteredCards.length}</span> 处地点</p>
          {filteredCards.length === 0 ? (
            <p className="xi-world-card-hint">没有符合筛选条件的地点</p>
          ) : (
            <ul>
              {filteredCards.map((card) => (
                <li key={card.locationId}>
                  <button
                    type="button"
                    className={
                      selectedCard?.locationId === card.locationId
                        ? "xi-world-card-list-item--selected"
                        : undefined
                    }
                    onClick={() => onSelectLocation(card.locationId)}
                  >
                    <strong>{card.canonicalName}</strong>
                    <span>{LOCATION_TYPE_LABELS[card.locationType]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="xi-world-card-panel__detail">
          {selectedCard === null ? (
            <p className="xi-world-card-hint">暂无地点卡</p>
          ) : (
            <>
              <div className="xi-world-card-panel__overview">
                <h3>{selectedCard.canonicalName}</h3>
                <p className="xi-world-card-hint">
                  类型：{LOCATION_TYPE_LABELS[selectedCard.locationType]} · 可达性：
                  {ACCESSIBILITY_LABELS[selectedCard.accessibility.level]} · 版本{" "}
                  <span className="xi-numeric">{selectedCard.version}</span>
                </p>
                {aliasConflicts.length > 0 && (
                  <p className="xi-world-card-warning" role="status">
                    别名与规范名或其他别名重复：{aliasConflicts.join("、")}
                  </p>
                )}
                {onUpdateLocation !== undefined && !disabled && (
                  <div className="xi-world-card-form-actions">
                    <button type="button" onClick={() => setEditing((current) => !current)}>
                      {editing ? "取消编辑" : "编辑地点卡"}
                    </button>
                  </div>
                )}
              </div>

              {editing && draft !== null ? (
                <form
                  className="xi-world-card-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveDraft();
                  }}
                >
                  <div className="xi-world-card-form-row">
                    <label className="xi-world-card-field">
                      规范名
                      <input
                        value={draft.canonicalName}
                        onChange={(event) => setDraft({ ...draft, canonicalName: event.target.value })}
                      />
                    </label>
                    <label className="xi-world-card-field">
                      地点类型
                      <select
                        value={draft.locationType}
                        onChange={(event) =>
                          setDraft({ ...draft, locationType: event.target.value as LocationType })
                        }
                      >
                        {LOCATION_TYPE_ORDER.map((locationType) => (
                          <option key={locationType} value={locationType}>
                            {LOCATION_TYPE_LABELS[locationType]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="xi-world-card-field">
                    别名（顿号或逗号分隔）
                    <input
                      value={draft.aliases}
                      onChange={(event) => setDraft({ ...draft, aliases: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    地理位置
                    <input
                      value={draft.geography}
                      onChange={(event) => setDraft({ ...draft, geography: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    风貌
                    <textarea
                      value={draft.appearance}
                      onChange={(event) => setDraft({ ...draft, appearance: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    氛围词（顿号分隔）
                    <input
                      value={draft.moodWords}
                      onChange={(event) => setDraft({ ...draft, moodWords: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    社会规则（顿号或换行分隔）
                    <textarea
                      value={draft.socialRules}
                      onChange={(event) => setDraft({ ...draft, socialRules: event.target.value })}
                    />
                  </label>
                  <div className="xi-world-card-form-row">
                    <label className="xi-world-card-field">
                      可达性等级
                      <select
                        value={draft.accessibilityLevel}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            accessibilityLevel: event.target.value as LocationAccessibilityLevel,
                          })
                        }
                      >
                        {ACCESSIBILITY_ORDER.map((level) => (
                          <option key={level} value={level}>
                            {ACCESSIBILITY_LABELS[level]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="xi-world-card-field">
                      可达条件
                      <input
                        value={draft.accessibilityConditions}
                        onChange={(event) =>
                          setDraft({ ...draft, accessibilityConditions: event.target.value })
                        }
                      />
                    </label>
                  </div>
                  <label className="xi-world-card-field">
                    通行路径（顿号分隔）
                    <input
                      value={draft.accessibilityRoutes}
                      onChange={(event) =>
                        setDraft({ ...draft, accessibilityRoutes: event.target.value })
                      }
                    />
                  </label>
                  <label className="xi-world-card-field">
                    自由笔记
                    <textarea
                      value={draft.freeNotes}
                      onChange={(event) => setDraft({ ...draft, freeNotes: event.target.value })}
                    />
                  </label>
                  {draftError !== null && (
                    <p className="xi-world-card-warning" role="alert">
                      {draftError}
                    </p>
                  )}
                  <div className="xi-world-card-form-actions">
                    <button type="submit" className="xi-feature-button--active">
                      保存修改
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <section className="xi-world-card-section" aria-label="名称别名与地理位置">
                    <h4>名称别名与地理位置</h4>
                    {selectedCard.aliases.length > 0 && (
                      <ul className="xi-world-card-tags">
                        {selectedCard.aliases.map((alias) => (
                          <li key={alias}>{alias}</li>
                        ))}
                      </ul>
                    )}
                    <p>{selectedCard.geography || "地理位置未填写"}</p>
                  </section>

                  <section className="xi-world-card-section" aria-label="风貌与感官细节">
                    <h4>风貌与感官细节</h4>
                    <p>{selectedCard.appearance || "风貌未填写"}</p>
                    {sensoryDetails.length > 0 && (
                      <ul className="xi-world-card-tags">
                        {sensoryDetails.map((detail) => (
                          <li key={detail}>{detail}</li>
                        ))}
                      </ul>
                    )}
                    {selectedCard.moodWords.length > 0 && (
                      <p className="xi-world-card-hint">氛围词：{joinStringList(selectedCard.moodWords)}</p>
                    )}
                  </section>

                  <section className="xi-world-card-section" aria-label="社会规则与可达性">
                    <h4>社会规则与可达性</h4>
                    {selectedCard.socialRules.length > 0 ? (
                      <ul className="xi-world-card-list">
                        {selectedCard.socialRules.map((rule) => (
                          <li className="xi-world-card-entry" key={rule}>
                            {rule}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="xi-world-card-hint">社会规则未填写</p>
                    )}
                    <p className="xi-world-card-hint">
                      可达性：{ACCESSIBILITY_LABELS[selectedCard.accessibility.level]}
                      {selectedCard.accessibility.conditions
                        ? ` · 条件：${selectedCard.accessibility.conditions}`
                        : ""}
                    </p>
                    {selectedCard.accessibility.routes.length > 0 && (
                      <p className="xi-world-card-hint">
                        通行路径：{joinStringList(selectedCard.accessibility.routes)}
                      </p>
                    )}
                  </section>

                  <section className="xi-world-card-section" aria-label="关联展示">
                    <h4>关联展示</h4>
                    <p className="xi-world-card-hint">
                      关联角色：
                      {selectedCard.relatedCharacterIds.length === 0
                        ? "无"
                        : selectedCard.relatedCharacterIds
                            .map((characterId) => characterNamesById[characterId] ?? characterId)
                            .join("、")}
                    </p>
                    <p className="xi-world-card-hint">
                      出场场景：
                      {selectedCard.appearanceSceneIds.length === 0
                        ? "无"
                        : selectedCard.appearanceSceneIds
                            .map((sceneId) => sceneTitlesById[sceneId] ?? sceneId)
                            .join("、")}
                    </p>
                    <p className="xi-world-card-hint">
                      关联世界观规则：
                      {relatedRules.length === 0
                        ? "无"
                        : relatedRules
                            .map(
                              (rule) =>
                                `${rule.title}（${RULE_VISIBILITY_LABELS[rule.visibility]}）`,
                            )
                            .join("、")}
                    </p>
                    {selectedCard.freeNotes.trim().length > 0 && (
                      <p className="xi-world-card-hint">自由笔记：{selectedCard.freeNotes}</p>
                    )}
                  </section>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
