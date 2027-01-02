import { useMemo, useState } from "react";
import type { CharacterCard } from "../../core/character/character-card";
import type { RelationConflict } from "../../core/character/relation-conflicts";
import type { RelationshipChangeEvent } from "../../core/character/relation-events";
import type { StateEvent, StateEventStream } from "../../core/character/state-event-stream";
import { CharacterCardEditor, type CharacterCardChange } from "./CharacterCardEditor";
import {
  CHARACTER_TEMPLATE_PRESETS,
  CHARACTER_TEMPLATE_PRESET_BY_KIND,
  summarizeCharacterHealth,
  type CharacterAppearanceRow,
  type CharacterTemplateKind,
} from "./character-card-hub";
import {
  computeCardCompletion,
  filterCharacterCards,
  findAliasConflicts,
  IMPORTANCE_LABELS,
  IMPORTANCE_ORDER,
} from "./character-card-view";
import { RelationConflictNotice } from "./RelationConflictNotice";
import { StateEventTimeline } from "./StateEventTimeline";
import { VoiceSampleEditor } from "./VoiceSampleEditor";
import "./character-card-ui.css";

export interface CharacterCardPanelProps {
  readonly cards: readonly CharacterCard[];
  readonly stateEvents: StateEventStream;
  readonly selectedCharacterId: string | null;
  readonly currentNarrativeOrder?: number | null;
  /** 改名影响预览所需的正文/大纲/标签文本；界面不直接读取真源。 */
  readonly globalRenameTexts?: readonly { readonly label: string; readonly text: string }[];
  /** 全局改名走影响预览与单事务计划，不直接覆盖规范名。 */
  readonly onRequestGlobalRename?: (characterId: string, nextCanonicalName: string) => void;
  readonly onRequestGlobalRenameWithAlias?: (
    characterId: string,
    nextCanonicalName: string,
    includeOldNameAsAlias: boolean,
  ) => void;
  readonly onCreateFromTemplate?: (
    templateKind: CharacterTemplateKind,
    displayName: string,
  ) => void;
  readonly onDeriveCharacter?: (sourceCharacterId: string, displayName: string) => void;
  readonly appearanceRowsByCharacter?: Readonly<Record<string, readonly CharacterAppearanceRow[]>>;
  readonly disabled?: boolean;
  readonly onSelectCharacter: (characterId: string) => void;
  readonly onUpdateCard: (characterId: string, change: CharacterCardChange) => void;
  readonly onAddStateEvent: (event: StateEvent) => void;
  readonly onDeleteStateEvent: (eventId: string) => void;
  readonly relationEvents?: readonly RelationshipChangeEvent[];
  readonly onAddRelationEvent?: (event: RelationshipChangeEvent) => void;
  readonly onDeleteRelationEvent?: (eventId: string) => void;
  readonly relationConflicts?: readonly RelationConflict[];
  readonly characterNamesById?: Readonly<Record<string, string>>;
}

export function CharacterCardPanel({
  cards,
  stateEvents,
  selectedCharacterId,
  currentNarrativeOrder,
  globalRenameTexts = [],
  onRequestGlobalRename,
  onRequestGlobalRenameWithAlias,
  onCreateFromTemplate,
  onDeriveCharacter,
  appearanceRowsByCharacter = {},
  disabled = false,
  onSelectCharacter,
  onUpdateCard,
  onAddStateEvent,
  onDeleteStateEvent,
  relationEvents,
  onAddRelationEvent,
  onDeleteRelationEvent,
  relationConflicts,
  characterNamesById,
}: CharacterCardPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [importanceFilter, setImportanceFilter] = useState<CharacterCard["identityLayer"]["importance"] | "all">("all");
  const [activeTab, setActiveTab] = useState<"card" | "voice" | "timeline">("card");
  const [newCardDisplayName, setNewCardDisplayName] = useState("");
  const [deriveDisplayName, setDeriveDisplayName] = useState("");
  const [templateKind, setTemplateKind] = useState<CharacterTemplateKind>("protagonist");

  const filteredCards = useMemo(
    () => filterCharacterCards(cards, { query: searchQuery, importance: importanceFilter }),
    [cards, searchQuery, importanceFilter],
  );

  const selectedCard =
    cards.find((card) => card.id === selectedCharacterId) ?? filteredCards[0] ?? cards[0] ?? null;
  const selectedEvents = useMemo(
    () =>
      selectedCard === null
        ? []
        : stateEvents.filter((event) => event.targetCharacterId === selectedCard.id),
    [selectedCard, stateEvents],
  );
  const resolvedNarrativeOrder =
    currentNarrativeOrder ??
    (selectedCard === null
      ? 0
      : Math.max(
          0,
          ...stateEvents
            .filter((stateEvent) => stateEvent.targetCharacterId === selectedCard.id)
            .map((stateEvent) => stateEvent.narrativeOrder),
        ));
  const completion = selectedCard === null ? null : computeCardCompletion(selectedCard);
  const healthSummary =
    selectedCard === null
      ? null
      : summarizeCharacterHealth(
          appearanceRowsByCharacter[selectedCard.id] ?? [],
          completion?.missingSections ?? [],
          completion?.percent ?? 0,
        );
  const aliasConflicts =
    selectedCard === null ? [] : findAliasConflicts(selectedCard.canonicalName, selectedCard.aliasTable);

  return (
    <section className="feature-panel xi-character-panel" aria-label="角色卡">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">角色卡</h2>
        <p className="feature-panel__scope">F2 角色卡系统 · 中心枢纽</p>
      </header>

      {(onCreateFromTemplate !== undefined || onDeriveCharacter !== undefined) && (
        <div className="xi-character-panel__filters" aria-label="模板与派生">
          {onCreateFromTemplate !== undefined && (
            <>
              <label>
                模板
                <select
                  value={templateKind}
                  disabled={disabled}
                  onChange={(event) => setTemplateKind(event.target.value as CharacterTemplateKind)}
                >
                  {CHARACTER_TEMPLATE_PRESETS.map((preset) => (
                    <option key={preset.kind} value={preset.kind}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                新角色显示名
                <input
                  type="text"
                  value={newCardDisplayName}
                  disabled={disabled}
                  placeholder="按模板新建角色卡"
                  onChange={(event) => setNewCardDisplayName(event.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={disabled || newCardDisplayName.trim().length === 0}
                onClick={() => {
                  onCreateFromTemplate(templateKind, newCardDisplayName.trim());
                  setNewCardDisplayName("");
                }}
              >
                按模板新建
              </button>
              <p className="xi-character-hint" aria-label="模板说明">
                {CHARACTER_TEMPLATE_PRESET_BY_KIND[templateKind].description}
              </p>
            </>
          )}
          {onDeriveCharacter !== undefined && (
            <>
              <label>
                派生自角色
                <select
                  value={selectedCard?.id ?? ""}
                  disabled={disabled || cards.length === 0}
                  onChange={(event) => onSelectCharacter(event.target.value)}
                >
                  {cards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.canonicalName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                派生显示名
                <input
                  type="text"
                  value={deriveDisplayName}
                  disabled={disabled || selectedCard === null}
                  placeholder="从已有卡派生"
                  onChange={(event) => setDeriveDisplayName(event.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={
                  disabled || selectedCard === null || deriveDisplayName.trim().length === 0
                }
                onClick={() => {
                  if (selectedCard === null) {
                    return;
                  }
                  onDeriveCharacter(selectedCard.id, deriveDisplayName.trim());
                  setDeriveDisplayName("");
                }}
              >
                派生角色卡
              </button>
              {selectedCard !== null && (
                <p className="xi-character-hint" aria-label="派生说明">
                  派生将继承「{selectedCard.canonicalName}」的设定层，但不复制别名与关系层
                </p>
              )}
            </>
          )}
        </div>
      )}

      <div className="xi-character-panel__filters">
        <label>
          搜索角色
          <input
            type="search"
            value={searchQuery}
            placeholder="规范名、显示名或别名（支持 2 字中文人名）"
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>
        <label>
          重要度
          <select
            value={importanceFilter}
            onChange={(event) =>
              setImportanceFilter(
                event.target.value as CharacterCard["identityLayer"]["importance"] | "all",
              )
            }
          >
            <option value="all">全部</option>
            {IMPORTANCE_ORDER.map((importance) => (
              <option key={importance} value={importance}>
                {IMPORTANCE_LABELS[importance]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="xi-character-panel__body">
        <aside className="xi-character-panel__list" aria-label="角色列表">
          <p className="xi-character-hint">共 {filteredCards.length} 位角色</p>
          {filteredCards.length === 0 ? (
            <p className="xi-character-hint">没有符合筛选条件的角色</p>
          ) : (
            <ul>
              {filteredCards.map((card) => {
                const cardCompletion = computeCardCompletion(card);
                return (
                  <li key={card.id}>
                    <button
                      type="button"
                      className={
                        selectedCard?.id === card.id ? "xi-character-list-item--selected" : undefined
                      }
                      onClick={() => onSelectCharacter(card.id)}
                    >
                      <strong>{card.canonicalName}</strong>
                      <span>{IMPORTANCE_LABELS[card.identityLayer.importance]}</span>
                      <span className="xi-numeric">完成度 {cardCompletion.percent}%</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <div className="xi-character-panel__detail">
          {selectedCard === null ? (
            <p className="xi-character-hint">暂无角色卡</p>
          ) : (
            <>
              <div className="xi-character-panel__overview">
                <h3>{selectedCard.canonicalName}</h3>
                {completion !== null && (
                  <p className="xi-character-hint">
                    卡片完成度 <span className="xi-numeric">{completion.completedSections}/{completion.totalSections}</span>（
                    <span className="xi-numeric">{completion.percent}%</span>）
                    {completion.missingSections.length > 0
                      ? ` · 待补：${completion.missingSections.join("、")}`
                      : ""}
                  </p>
                )}
                {healthSummary !== null && appearanceRowsByCharacter[selectedCard.id] !== undefined && (
                  <div aria-label="角色体检汇总">
                    <p className="xi-character-hint">
                      <span className="xi-character-badge">出场矩阵</span>
                      出场 <span className="xi-numeric">{healthSummary.presenceSceneCount}</span> 场 ·
                      视点 <span className="xi-numeric">{healthSummary.pointOfViewSceneCount}</span> 场 ·
                      台词 <span className="xi-numeric">{healthSummary.totalDialogueLineCount}</span> 行 /{" "}
                      <span className="xi-numeric">{healthSummary.totalDialogueCharacterCount}</span> 字 ·
                      平均句长 <span className="xi-numeric">{healthSummary.averageDialogueLineLength}</span> 字 ·
                      完成度 <span className="xi-numeric">{healthSummary.completionPercent}%</span>
                    </p>
                    {healthSummary.appearanceRows.length > 0 && (
                      <ul className="xi-character-tag-list">
                        {healthSummary.appearanceRows.map((row) => (
                          <li key={row.sceneId} className="xi-numeric">
                            {row.sceneTitle}（叙事位置 {row.narrativeOrder}）·
                            {row.isPointOfView ? "视点" : row.isPresent ? "在场" : row.isMentioned ? "提及" : "未出场"} ·
                            台词 {row.dialogueLineCount} 行 / {row.dialogueCharacterCount} 字
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {aliasConflicts.length > 0 && (
                  <p className="xi-character-warning" role="status">
                    别名冲突 {aliasConflicts.length} 处，请处理后再用于正文绑定
                  </p>
                )}
              </div>

              <nav className="xi-character-panel__tabs" aria-label="角色卡视图">
                <button
                  type="button"
                  aria-selected={activeTab === "card"}
                  onClick={() => setActiveTab("card")}
                >
                  卡面分层
                </button>
                <button
                  type="button"
                  aria-selected={activeTab === "voice"}
                  onClick={() => setActiveTab("voice")}
                >
                  台词样本库
                </button>
                <button
                  type="button"
                  aria-selected={activeTab === "timeline"}
                  onClick={() => setActiveTab("timeline")}
                >
                  状态事件流
                </button>
              </nav>

              {activeTab === "card" && (
                <CharacterCardEditor
                  card={selectedCard}
                  allCards={cards}
                  stateEvents={selectedEvents}
                  currentNarrativeOrder={resolvedNarrativeOrder}
                  globalRenameTexts={globalRenameTexts}
                  onRequestGlobalRename={onRequestGlobalRename}
                  onRequestGlobalRenameWithAlias={onRequestGlobalRenameWithAlias}
                  disabled={disabled}
                  onChange={(change) => onUpdateCard(selectedCard.id, change)}
                  onAddStateEvent={onAddStateEvent}
                  onDeleteStateEvent={onDeleteStateEvent}
                  relationEvents={relationEvents}
                  onAddRelationEvent={onAddRelationEvent}
                  onDeleteRelationEvent={onDeleteRelationEvent}
                />
              )}
              {activeTab === "voice" && (
                <VoiceSampleEditor
                  library={selectedCard.voiceSampleLibrary}
                  disabled={disabled}
                  onChange={(voiceSampleLibrary) =>
                    onUpdateCard(selectedCard.id, {
                      patch: { voiceSampleLibrary },
                      summary: "修改台词样本库",
                    })
                  }
                />
              )}
              {activeTab === "timeline" && (
                <StateEventTimeline
                  events={selectedEvents}
                  targetCharacterId={selectedCard.id}
                  currentNarrativeOrder={resolvedNarrativeOrder}
                  disabled={disabled}
                  onAddEvent={onAddStateEvent}
                  onDeleteEvent={onDeleteStateEvent}
                />
              )}
            </>
          )}
        </div>
      </div>
      {relationConflicts !== undefined && (
        <RelationConflictNotice
          conflicts={relationConflicts}
          characterNamesById={characterNamesById}
          disabled={disabled}
        />
      )}
    </section>
  );
}
