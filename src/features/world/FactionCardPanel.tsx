import { useEffect, useState } from "react";
import { FactionCardSchema, type FactionCard, type FactionStance } from "../../core/world/faction-card";
import {
  createFactionDraft,
  describeFactionRelation,
  FACTION_STANCE_LABELS,
  FACTION_STANCE_ORDER,
  filterFactionCards,
  findFactionRelationConflicts,
  joinStringList,
  parseFactionDraft,
  type FactionCardDraft,
} from "./world-card-ui";
import "./world-card-ui.css";

export interface FactionCardPanelProps {
  readonly cards: readonly FactionCard[];
  readonly characterNamesById?: Readonly<Record<string, string>>;
  readonly locationNamesById?: Readonly<Record<string, string>>;
  readonly selectedFactionId: string | null;
  readonly disabled?: boolean;
  readonly onSelectFaction: (factionId: string) => void;
  readonly onUpdateFaction?: (card: FactionCard) => void;
}

export function FactionCardPanel({
  cards,
  characterNamesById = {},
  locationNamesById = {},
  selectedFactionId,
  disabled = false,
  onSelectFaction,
  onUpdateFaction,
}: FactionCardPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [editing, setEditing] = useState(false);

  const filteredCards = filterFactionCards(cards, { query: searchQuery });
  const selectedCard =
    cards.find((card) => card.factionId === selectedFactionId) ??
    filteredCards[0] ??
    cards[0] ??
    null;

  const [draft, setDraft] = useState<FactionCardDraft | null>(
    selectedCard === null ? null : createFactionDraft(selectedCard),
  );
  const [draftError, setDraftError] = useState<string | null>(null);
  const [newRelationTargetId, setNewRelationTargetId] = useState("");
  const [newRelationStance, setNewRelationStance] = useState<FactionStance>("neutral");
  const [newInternalFactionName, setNewInternalFactionName] = useState("");

  useEffect(() => {
    setEditing(false);
    setDraftError(null);
    setDraft(selectedCard === null ? null : createFactionDraft(selectedCard));
  }, [selectedCard?.factionId, selectedCard?.version]);

  const relationConflicts = selectedCard === null ? [] : findFactionRelationConflicts(selectedCard);

  function saveDraft() {
    if (selectedCard === null || draft === null || onUpdateFaction === undefined) {
      return;
    }
    const updatedCard = parseFactionDraft(selectedCard, draft);
    if (updatedCard === null) {
      setDraftError("全称与简称不能为空；请检查输入");
      return;
    }
    setDraftError(null);
    setEditing(false);
    onUpdateFaction(updatedCard);
  }

  return (
    <section className="xi-world-card-panel" aria-label="组织/势力卡">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">组织/势力卡</h2>
        <p className="feature-panel__scope">F3.2 组织/势力卡 · 宗旨、权力结构、成员、资源弱点与敌友派系</p>
      </header>

      <div className="xi-world-card-panel__filters">
        <label>
          搜索势力
          <input
            type="search"
            value={searchQuery}
            placeholder="全称、简称、宗旨或地域（支持简称检索）"
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
      </div>

      <div className="xi-world-card-panel__body">
        <aside className="xi-world-card-panel__list" aria-label="势力列表">
          <p className="xi-world-card-hint">共 <span className="xi-numeric">{filteredCards.length}</span> 个势力</p>
          {filteredCards.length === 0 ? (
            <p className="xi-world-card-hint">没有符合筛选条件的势力</p>
          ) : (
            <ul>
              {filteredCards.map((card) => (
                <li key={card.factionId}>
                  <button
                    type="button"
                    className={
                      selectedCard?.factionId === card.factionId
                        ? "xi-world-card-list-item--selected"
                        : undefined
                    }
                    onClick={() => onSelectFaction(card.factionId)}
                  >
                    <strong>{card.fullName}</strong>
                    <span>简称：{card.shortName}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="xi-world-card-panel__detail">
          {selectedCard === null ? (
            <p className="xi-world-card-hint">暂无组织/势力卡</p>
          ) : (
            <>
              <div className="xi-world-card-panel__overview">
                <h3>{selectedCard.fullName}</h3>
                <p className="xi-world-card-hint">
                  简称：{selectedCard.shortName} · 版本{" "}
                  <span className="xi-numeric">{selectedCard.version}</span>
                </p>
                {relationConflicts.length > 0 && (
                  <p className="xi-world-card-warning" role="status">
                    同一目标势力的有向关系条目重复：{joinStringList(relationConflicts)}
                  </p>
                )}
                {onUpdateFaction !== undefined && !disabled && (
                  <div className="xi-world-card-form-actions">
                    <button type="button" onClick={() => setEditing((current) => !current)}>
                      {editing ? "取消编辑" : "编辑势力卡"}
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
                      全称
                      <input
                        value={draft.fullName}
                        onChange={(event) => setDraft({ ...draft, fullName: event.target.value })}
                      />
                    </label>
                    <label className="xi-world-card-field">
                      简称
                      <input
                        value={draft.shortName}
                        onChange={(event) => setDraft({ ...draft, shortName: event.target.value })}
                      />
                    </label>
                  </div>
                  <label className="xi-world-card-field">
                    宗旨
                    <textarea
                      value={draft.purpose}
                      onChange={(event) => setDraft({ ...draft, purpose: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    资源（顿号或换行分隔）
                    <textarea
                      value={draft.resources}
                      onChange={(event) => setDraft({ ...draft, resources: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    弱点（顿号或换行分隔）
                    <textarea
                      value={draft.weaknesses}
                      onChange={(event) => setDraft({ ...draft, weaknesses: event.target.value })}
                    />
                  </label>
                  <label className="xi-world-card-field">
                    地域（顿号分隔）
                    <input
                      value={draft.regions}
                      onChange={(event) => setDraft({ ...draft, regions: event.target.value })}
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
                  <section className="xi-world-card-section" aria-label="宗旨与地域">
                    <h4>宗旨与地域</h4>
                    <p>{selectedCard.purpose || "宗旨未填写"}</p>
                    <p className="xi-world-card-hint">
                      地域：
                      {selectedCard.regions.length === 0 ? "未填写" : joinStringList(selectedCard.regions)}
                    </p>
                  </section>

                  <section className="xi-world-card-section" aria-label="权力结构与核心成员">
                    <h4>权力结构与核心成员</h4>
                    {selectedCard.powerStructure.length === 0 ? (
                      <p className="xi-world-card-hint">权力结构未填写</p>
                    ) : (
                      <ul className="xi-world-card-list">
                        {selectedCard.powerStructure.map((entry, index) => (
                          <li className="xi-world-card-entry" key={`${entry.roleTitle}-${index}`}>
                            {entry.roleTitle}
                            {entry.characterId !== null
                              ? `：${characterNamesById[entry.characterId] ?? entry.characterId}`
                              : ""}
                            {entry.responsibility ? ` · ${entry.responsibility}` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="xi-world-card-hint">
                      核心成员：
                      {selectedCard.coreMemberIds.length === 0
                        ? "无"
                        : selectedCard.coreMemberIds
                            .map((characterId) => characterNamesById[characterId] ?? characterId)
                            .join("、")}
                    </p>
                  </section>

                  <section className="xi-world-card-section" aria-label="资源与弱点">
                    <h4>资源与弱点</h4>
                    <p className="xi-world-card-hint">
                      资源：{selectedCard.resources.length === 0 ? "无" : joinStringList(selectedCard.resources)}
                    </p>
                    <p className="xi-world-card-hint">
                      弱点：{selectedCard.weaknesses.length === 0 ? "无" : joinStringList(selectedCard.weaknesses)}
                    </p>
                  </section>

                  <section className="xi-world-card-section" aria-label="敌友关系">
                    <h4>敌友关系</h4>
                    {selectedCard.relations.length === 0 ? (
                      <p className="xi-world-card-hint">暂无有向关系条目</p>
                    ) : (
                      <ul className="xi-world-card-list">
                        {selectedCard.relations.map((relation) => (
                          <li className="xi-world-card-entry" key={relation.targetFactionId}>
                            {describeFactionRelation(
                              relation,
                              cards.find((target) => target.factionId === relation.targetFactionId)
                                ?.shortName,
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {onUpdateFaction !== undefined && !disabled && (
                      <div className="xi-world-card-form-row">
                        <label className="xi-world-card-field">
                          目标势力 ID
                          <input
                            value={newRelationTargetId}
                            onChange={(event) => setNewRelationTargetId(event.target.value)}
                            placeholder="UUIDv7"
                          />
                        </label>
                        <label className="xi-world-card-field">
                          关系立场
                          <select
                            value={newRelationStance}
                            onChange={(event) =>
                              setNewRelationStance(event.target.value as FactionStance)
                            }
                          >
                            {FACTION_STANCE_ORDER.map((stance) => (
                              <option key={stance} value={stance}>
                                {FACTION_STANCE_LABELS[stance]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = FactionCardSchema.safeParse({
                              ...selectedCard,
                              relations: [
                                ...selectedCard.relations,
                                {
                                  targetFactionId: newRelationTargetId,
                                  stance: newRelationStance,
                                },
                              ],
                            });
                            if (!parsed.success) {
                              setDraftError("目标势力 ID 须为有效 UUIDv7 且不可与现有关重复");
                              return;
                            }
                            setDraftError(null);
                            setNewRelationTargetId("");
                            onUpdateFaction(parsed.data);
                          }}
                        >
                          添加关系
                        </button>
                      </div>
                    )}
                  </section>

                  <section className="xi-world-card-section" aria-label="内部派系与关联">
                    <h4>内部派系与关联</h4>
                    {selectedCard.internalFactions.length === 0 ? (
                      <p className="xi-world-card-hint">暂无内部派系</p>
                    ) : (
                      <ul className="xi-world-card-list">
                        {selectedCard.internalFactions.map((internalFaction) => (
                          <li className="xi-world-card-entry" key={internalFaction.name}>
                            {internalFaction.name}
                            {internalFaction.orientation ? ` · ${internalFaction.orientation}` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                    {onUpdateFaction !== undefined && !disabled && (
                      <div className="xi-world-card-form-row">
                        <label className="xi-world-card-field">
                          新增内部派系名称
                          <input
                            value={newInternalFactionName}
                            onChange={(event) => setNewInternalFactionName(event.target.value)}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const name = newInternalFactionName.trim();
                            if (name.length === 0) {
                              return;
                            }
                            const parsed = FactionCardSchema.safeParse({
                              ...selectedCard,
                              internalFactions: [...selectedCard.internalFactions, { name }],
                            });
                            if (!parsed.success) {
                              return;
                            }
                            setNewInternalFactionName("");
                            onUpdateFaction(parsed.data);
                          }}
                        >
                          添加派系
                        </button>
                      </div>
                    )}
                    <p className="xi-world-card-hint">
                      关联地点：
                      {Object.entries(locationNamesById).length === 0 || selectedCard.regions.length === 0
                        ? "无"
                        : Object.entries(locationNamesById)
                            .filter(([locationId]) => selectedCard.regions.includes(locationNamesById[locationId] ?? "") || selectedCard.regions.includes(locationId))
                            .map(([, locationName]) => locationName)
                            .join("、") || "无"}
                    </p>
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
