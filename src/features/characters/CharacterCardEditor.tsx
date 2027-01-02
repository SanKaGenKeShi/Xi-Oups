import { useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { evaluateEffectiveState, type StateEventStream } from "../../core/character/state-event-stream";
import type {
  AddressDictionary,
  AliasEntry,
  AliasType,
  CharacterCard,
  CharacterRelationEntry,
  FreeNotes,
  KnowledgeBoundary,
} from "../../core/character/character-card";
import type { RelationshipBaseline, RelationshipChangeEvent } from "../../core/character/relation-events";
import {
  ALIAS_TYPE_LABELS,
  findAliasConflicts,
  IMPORTANCE_LABELS,
  IMPORTANCE_ORDER,
  VOICE_EMOTION_LABELS,
} from "./character-card-view";
import {
  createGlobalRenamePlanFromCards,
  INITIAL_GLOBAL_RENAME_DRAFT,
  isValidColorValue,
  isValidReferenceImageUrl,
  validateGlobalRenameRequest,
  type GlobalRenameDraftState,
} from "./character-card-hub";
import { RelationEventEditor } from "./RelationEventEditor";
import { StateEventTimeline } from "./StateEventTimeline";
import { VoiceSampleEditor } from "./VoiceSampleEditor";

export interface CharacterCardChange {
  readonly patch: Partial<CharacterCard>;
  readonly summary: string;
  readonly includeOldNameAsAlias?: boolean;
}

export interface CharacterCardEditorProps {
  readonly card: CharacterCard;
  readonly allCards: readonly CharacterCard[];
  readonly stateEvents: StateEventStream;
  readonly currentNarrativeOrder: number;
  /** 改名影响预览所需的正文/大纲/标签文本，由父层提供；界面不读真源。 */
  readonly globalRenameTexts?: readonly { readonly label: string; readonly text: string }[];
  readonly onRequestGlobalRename?: (characterId: string, nextCanonicalName: string) => void;
  readonly onRequestGlobalRenameWithAlias?: (
    characterId: string,
    nextCanonicalName: string,
    includeOldNameAsAlias: boolean,
  ) => void;
  /** 关系变化事件编辑区；未提供事件与回调时不显示，保持向后兼容。 */
  readonly relationEvents?: readonly RelationshipChangeEvent[];
  readonly onAddRelationEvent?: (event: RelationshipChangeEvent) => void;
  readonly onDeleteRelationEvent?: (eventId: string) => void;
  readonly disabled?: boolean;
  readonly onChange: (change: CharacterCardChange) => void;
  readonly onAddStateEvent: (event: StateEventStream[number]) => void;
  readonly onDeleteStateEvent: (eventId: string) => void;
}

const ALIAS_TYPE_OPTIONS = Object.entries(ALIAS_TYPE_LABELS) as [AliasType, string][];

/** 关系层条目的初始基线直接来自卡面，变化事件在其上按叙事位置求值。 */
function buildRelationshipBaselines(
  ownerCharacterId: string,
  relations: readonly CharacterRelationEntry[],
): RelationshipBaseline[] {
  return relations.map((relation) => ({
    relationEntryId: relation.id,
    ownerCharacterId,
    targetCharacterId: relation.targetCharacterId,
    publicAttitude: relation.publicAttitude,
    trueAttitude: relation.trueAttitude,
    trustLevel: relation.trustLevel,
    powerDifference: relation.powerDifference,
  }));
}

const INJURY_LABELS: Readonly<Record<string, string>> = {
  unharmed: "无伤",
  bruised: "擦伤",
  minor: "轻伤",
  moderate: "中伤",
  severe: "重伤",
  critical: "危重",
};

function TextFieldList({
  title,
  items,
  placeholder,
  disabled,
  onChange,
}: {
  readonly title: string;
  readonly items: readonly string[];
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly onChange: (nextItems: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const addItem = () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      return;
    }
    onChange([...items, trimmed]);
    setDraft("");
  };

  return (
    <div className="xi-character-section__block">
      <h5>{title}</h5>
      <ul className="xi-character-tag-list">
        {items.map((item, index) => (
          <li key={`${index}-${item}`}>
            <span>{item}</span>
            <button
              type="button"
              disabled={disabled}
              aria-label={`移除${title}：${item}`}
              onClick={() => onChange(items.filter((candidate) => candidate !== item))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="xi-character-inline-row">
        <input
          type="text"
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="button" disabled={disabled || draft.trim().length === 0} onClick={addItem}>
          添加
        </button>
      </div>
    </div>
  );
}

function StringListEditor({
  title,
  items,
  disabled,
  onChange,
}: {
  readonly title: string;
  readonly items: readonly string[];
  readonly disabled: boolean;
  readonly onChange: (nextItems: string[]) => void;
}) {
  return (
    <TextFieldList
      title={title}
      items={items}
      placeholder={`添加${title}`}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

export function CharacterCardEditor({
  card,
  allCards,
  stateEvents,
  currentNarrativeOrder,
  globalRenameTexts = [],
  onRequestGlobalRename,
  onRequestGlobalRenameWithAlias,
  relationEvents,
  onAddRelationEvent,
  onDeleteRelationEvent,
  disabled = false,
  onChange,
  onAddStateEvent,
  onDeleteStateEvent,
}: CharacterCardEditorProps) {
  const [viewNarrativeOrder, setViewNarrativeOrder] = useState<number | "current">("current");
  const [aliasDraft, setAliasDraft] = useState("");
  const [aliasType, setAliasType] = useState<AliasType>("nickname");
  const [aliasTone, setAliasTone] = useState("");
  const [addressDraft, setAddressDraft] = useState("");
  const [addressTargetId, setAddressTargetId] = useState("");
  const [addressStage, setAddressStage] = useState("");
  const [relationTargetId, setRelationTargetId] = useState("");
  const [relationTrust, setRelationTrust] = useState("0");
  const [relationTrueAttitude, setRelationTrueAttitude] = useState("");
  const [relationPublicAttitude, setRelationPublicAttitude] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [referenceImageDraft, setReferenceImageDraft] = useState("");
  const [colorPaletteDraft, setColorPaletteDraft] = useState("");
  const [globalRenameDraft, setGlobalRenameDraft] = useState<GlobalRenameDraftState>(
    INITIAL_GLOBAL_RENAME_DRAFT,
  );
  const [renameError, setRenameError] = useState<string | null>(null);

  const proposedRenameError = globalRenameDraft.isOpen
    ? validateGlobalRenameRequest(card, allCards, globalRenameDraft.proposedName)
    : null;
  const renamePlan =
    onRequestGlobalRename !== undefined && globalRenameDraft.isOpen && proposedRenameError === null
      ? createGlobalRenamePlanFromCards(
          card,
          globalRenameDraft.proposedName,
          globalRenameTexts.map((entry) => entry.text),
          globalRenameDraft.includeOldNameAsAlias,
        )
      : null;

  const evaluatedOrder = viewNarrativeOrder === "current" ? currentNarrativeOrder : viewNarrativeOrder;
  const effectiveState = evaluateEffectiveState(stateEvents, evaluatedOrder, null, undefined, card.id);
  const aliasConflicts = findAliasConflicts(card.canonicalName, card.aliasTable);
  const otherCharacters = allCards.filter((candidate) => candidate.id !== card.id);

  const canonicalNameOf = (characterId: string): string =>
    allCards.find((candidate) => candidate.id === characterId)?.canonicalName ?? "未知角色";

  const addAlias = () => {
    const trimmedText = aliasDraft.trim();
    if (trimmedText.length === 0) {
      return;
    }
    const newAlias: AliasEntry = {
      id: uuidv7(),
      text: trimmedText,
      type: aliasType,
      usagePeriod: { startStoryTimeKeyId: null, endStoryTimeKeyId: null, description: "" },
      userScope: { characterIds: [], includesNarrator: true, description: "" },
      tone: aliasTone.trim(),
    };
    onChange({
      patch: { aliasTable: [...card.aliasTable, newAlias] },
      summary: `新增别名与称谓表条目「${trimmedText}」`,
    });
    setAliasDraft("");
    setAliasTone("");
  };

  const updateAlias = (aliasId: string, patch: Partial<AliasEntry>) => {
    onChange({
      patch: {
        aliasTable: card.aliasTable.map((alias) =>
          alias.id === aliasId ? { ...alias, ...patch } : alias,
        ),
      },
      summary: "修改别名与称谓表",
    });
  };

  const deleteAlias = (aliasId: string) => {
    onChange({
      patch: { aliasTable: card.aliasTable.filter((alias) => alias.id !== aliasId) },
      summary: "删除别名与称谓表条目",
    });
  };

  const updateKnowledgeBoundary = (patch: Partial<KnowledgeBoundary>) => {
    onChange({
      patch: {
        behaviorLayer: {
          ...card.behaviorLayer,
          knowledgeBoundary: { ...card.behaviorLayer.knowledgeBoundary, ...patch },
        },
      },
      summary: "修改知识边界",
    });
  };

  const addSelfAddress = () => {
    const trimmedForm = addressDraft.trim();
    if (addressTargetId === "" && trimmedForm.length === 0) {
      return;
    }
    const nextDictionary: AddressDictionary =
      addressTargetId === ""
        ? {
            ...card.addressDictionary,
            selfAddresses: [
              ...card.addressDictionary.selfAddresses,
              { form: trimmedForm, relationStage: addressStage.trim(), context: "" },
            ],
          }
        : {
            ...card.addressDictionary,
            addresseeAddresses: [
              ...card.addressDictionary.addresseeAddresses,
              {
                targetCharacterId: addressTargetId,
                form: trimmedForm,
                relationStage: addressStage.trim(),
                context: "",
              },
            ],
          };
    onChange({ patch: { addressDictionary: nextDictionary }, summary: "新增角色内称呼词典条目" });
    setAddressDraft("");
    setAddressStage("");
  };

  const addRelation = () => {
    const trustLevel = Number(relationTrust.trim());
    if (
      relationTargetId === "" ||
      !Number.isInteger(trustLevel) ||
      trustLevel < -5 ||
      trustLevel > 5
    ) {
      setFormError("关系条目需要选择目标角色，信任度为 -5 到 5 的整数");
      return;
    }
    if (card.relationLayer.some((relation) => relation.targetCharacterId === relationTargetId)) {
      setFormError("同一目标角色的关系条目重复");
      return;
    }
    const newRelation: CharacterRelationEntry = {
      id: uuidv7(),
      targetCharacterId: relationTargetId,
      publicAttitude: relationPublicAttitude.trim(),
      trueAttitude: relationTrueAttitude.trim(),
      trustLevel,
      powerDifference: 0,
      startSceneId: null,
    };
    setFormError(null);
    onChange({
      patch: { relationLayer: [...card.relationLayer, newRelation] },
      summary: `新增对「${canonicalNameOf(relationTargetId)}」的有向关系`,
    });
    setRelationTargetId("");
    setRelationTrust("0");
    setRelationTrueAttitude("");
    setRelationPublicAttitude("");
  };

  return (
    <div className="xi-character-editor">
      <section className="xi-character-section" aria-label="即时状态">
        <div className="xi-character-section__heading">
          <h4>即时状态</h4>
          <label className="xi-character-switcher">
            按叙事位置查看
            <select
              value={viewNarrativeOrder}
              disabled={disabled}
              onChange={(event) =>
                setViewNarrativeOrder(
                  event.target.value === "current" ? "current" : Number(event.target.value),
                )
              }
            >
              <option value="current">当前场景（第 {currentNarrativeOrder} 个叙事位置）</option>
              {[...new Set(stateEvents.map((stateEvent) => stateEvent.narrativeOrder))]
                .sort((left, right) => left - right)
                .map((order) => (
                  <option key={order} value={order}>
                    第 {order} 个叙事位置
                  </option>
                ))}
            </select>
          </label>
        </div>
        <dl className="xi-character-status-grid">
          <div>
            <dt>生命状态</dt>
            <dd>{effectiveState.lifeState === "dead" ? "死亡" : "存活"}</dd>
          </div>
          <div>
            <dt>伤情</dt>
            <dd>{INJURY_LABELS[effectiveState.injurySeverity]}</dd>
          </div>
          <div>
            <dt>位置</dt>
            <dd>{effectiveState.location?.locationName ?? "未记录"}</dd>
          </div>
          <div>
            <dt>阵营</dt>
            <dd>{effectiveState.faction?.factionName ?? "未记录"}</dd>
          </div>
          <div>
            <dt>持有物</dt>
            <dd>
              {[...effectiveState.possessions.values()].map((item) => item.itemName).join("、") ||
                "未记录"}
            </dd>
          </div>
          <div>
            <dt>情报</dt>
            <dd>
              已知 {effectiveState.knownFacts.size} · 误以为 {effectiveState.mistakenFacts.size}
            </dd>
          </div>
        </dl>
      </section>

      <section className="xi-character-section" aria-label="身份层">
        <h4>身份层</h4>
        <div className="xi-character-form-row">
          <label>
            规范名（稳定 ID 不改）
            {onRequestGlobalRename !== undefined ? (
              <button
                type="button"
                className="xi-numeric"
                disabled={disabled}
                onClick={() => {
                  setGlobalRenameDraft({
                    ...INITIAL_GLOBAL_RENAME_DRAFT,
                    isOpen: true,
                    proposedName: card.canonicalName,
                  });
                  setRenameError(null);
                }}
              >
                申请全局改名（当前 {card.canonicalName}）
              </button>
            ) : (
              <input
                type="text"
                value={card.canonicalName}
                disabled={disabled}
                onChange={(event) =>
                  onChange({
                    patch: { canonicalName: event.target.value },
                    summary: "修改规范名",
                  })
                }
              />
            )}
          </label>
          <label>
            显示名
            <input
              type="text"
              value={card.displayName}
              disabled={disabled}
              onChange={(event) =>
                onChange({ patch: { displayName: event.target.value }, summary: "修改显示名" })
              }
            />
          </label>
          <label>
            读音
            <input
              type="text"
              value={card.reading}
              disabled={disabled}
              onChange={(event) => onChange({ patch: { reading: event.target.value }, summary: "修改读音" })}
            />
          </label>
        </div>
        <div className="xi-character-form-row">
          <label>
            性别
            <input
              type="text"
              value={card.identityLayer.gender}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    identityLayer: { ...card.identityLayer, gender: event.target.value },
                  },
                  summary: "修改性别",
                })
              }
            />
          </label>
          <label>
            年龄
            <input
              type="text"
              value={card.identityLayer.age}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: { identityLayer: { ...card.identityLayer, age: event.target.value } },
                  summary: "修改年龄",
                })
              }
            />
          </label>
          <label>
            重要度分级
            <select
              value={card.identityLayer.importance}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    identityLayer: {
                      ...card.identityLayer,
                      importance: event.target.value as CharacterCard["identityLayer"]["importance"],
                    },
                  },
                  summary: "修改重要度分级",
                })
              }
            >
              {IMPORTANCE_ORDER.map((importance) => (
                <option key={importance} value={importance}>
                  {IMPORTANCE_LABELS[importance]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="xi-character-form-row">
          <label>
            外貌
            <input
              type="text"
              value={card.identityLayer.appearance}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    identityLayer: { ...card.identityLayer, appearance: event.target.value },
                  },
                  summary: "修改外貌",
                })
              }
            />
          </label>
          <label>
            声音
            <input
              type="text"
              value={card.identityLayer.voice}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: { identityLayer: { ...card.identityLayer, voice: event.target.value } },
                  summary: "修改声音",
                })
              }
            />
          </label>
          <label>
            职业
            <input
              type="text"
              value={card.identityLayer.occupation}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    identityLayer: { ...card.identityLayer, occupation: event.target.value },
                  },
                  summary: "修改职业",
                })
              }
            />
          </label>
          <label>
            所属
            <input
              type="text"
              value={card.identityLayer.affiliation}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    identityLayer: { ...card.identityLayer, affiliation: event.target.value },
                  },
                  summary: "修改所属",
                })
              }
            />
          </label>
        </div>

        <div className="xi-character-section__block">
          <h5>别名与称谓表</h5>
          {aliasConflicts.length > 0 && (
            <ul className="xi-character-warning-list" role="alert">
              {aliasConflicts.map((conflict) => (
                <li key={conflict.aliasId}>
                  别名冲突：「{conflict.aliasText}」{conflict.reason}，会干扰正文绑定
                </li>
              ))}
            </ul>
          )}
          <ul className="xi-character-tag-list">
            {card.aliasTable.map((alias) => {
              const hasConflict = aliasConflicts.some((conflict) => conflict.aliasId === alias.id);
              return (
                <li
                  key={alias.id}
                  className={hasConflict ? "xi-character-tag--conflict" : undefined}
                >
                  <span>
                    {alias.text}（{ALIAS_TYPE_LABELS[alias.type]}
                    {alias.tone ? ` · ${alias.tone}` : ""}）
                  </span>
                  <select
                    aria-label={`修改别名「${alias.text}」类型`}
                    value={alias.type}
                    disabled={disabled}
                    onChange={(event) => updateAlias(alias.id, { type: event.target.value as AliasType })}
                  >
                    {ALIAS_TYPE_OPTIONS.map(([aliasType, label]) => (
                      <option key={aliasType} value={aliasType}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`删除别名「${alias.text}」`}
                    onClick={() => deleteAlias(alias.id)}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="xi-character-inline-row">
            <input
              type="text"
              value={aliasDraft}
              disabled={disabled}
              placeholder="新别名"
              onChange={(event) => setAliasDraft(event.target.value)}
            />
            <select
              aria-label="新别名类型"
              value={aliasType}
              disabled={disabled}
              onChange={(event) => setAliasType(event.target.value as AliasType)}
            >
              {ALIAS_TYPE_OPTIONS.map(([aliasOption, label]) => (
                <option key={aliasOption} value={aliasOption}>
                  {label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={aliasTone}
              disabled={disabled}
              placeholder="语气"
              onChange={(event) => setAliasTone(event.target.value)}
            />
            <button
              type="button"
              disabled={disabled || aliasDraft.trim().length === 0}
              onClick={addAlias}
            >
              添加别名
            </button>
          </div>
        </div>
      </section>

      <section className="xi-character-section" aria-label="心理层">
        <h4>心理层</h4>
        <div className="xi-character-form-row">
          <label>
            核心欲望
            <textarea
              rows={2}
              value={card.psychologyLayer.coreDesire}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    psychologyLayer: {
                      ...card.psychologyLayer,
                      coreDesire: event.target.value,
                    },
                  },
                  summary: "修改核心欲望",
                })
              }
            />
          </label>
          <label>
            表层目标
            <textarea
              rows={2}
              value={card.psychologyLayer.surfaceGoal}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    psychologyLayer: {
                      ...card.psychologyLayer,
                      surfaceGoal: event.target.value,
                    },
                  },
                  summary: "修改表层目标",
                })
              }
            />
          </label>
        </div>
        <div className="xi-character-form-row">
          <label>
            恐惧
            <textarea
              rows={2}
              value={card.psychologyLayer.fear}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: { psychologyLayer: { ...card.psychologyLayer, fear: event.target.value } },
                  summary: "修改恐惧",
                })
              }
            />
          </label>
          <label>
            人物弧光
            <textarea
              rows={2}
              value={card.psychologyLayer.characterArc}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    psychologyLayer: { ...card.psychologyLayer, characterArc: event.target.value },
                  },
                  summary: "修改人物弧光",
                })
              }
            />
          </label>
        </div>
        <div className="xi-character-form-row">
          <label>
            内在矛盾
            <textarea
              rows={2}
              value={card.psychologyLayer.innerConflict}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    psychologyLayer: { ...card.psychologyLayer, innerConflict: event.target.value },
                  },
                  summary: "修改内在矛盾",
                })
              }
            />
          </label>
          <label>
            创伤
            <textarea
              rows={2}
              value={card.psychologyLayer.trauma}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: { psychologyLayer: { ...card.psychologyLayer, trauma: event.target.value } },
                  summary: "修改创伤",
                })
              }
            />
          </label>
        </div>
        <StringListEditor
          title="价值观排序"
          items={card.psychologyLayer.valuePriorities}
          disabled={disabled}
          onChange={(valuePriorities) =>
            onChange({
              patch: { psychologyLayer: { ...card.psychologyLayer, valuePriorities } },
              summary: "修改价值观排序",
            })
          }
        />
      </section>

      <section className="xi-character-section" aria-label="行为层">
        <h4>行为层</h4>
        <div className="xi-character-form-row">
          <label>
            用词层级
            <input
              type="text"
              value={card.behaviorLayer.dictionLevel}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    behaviorLayer: { ...card.behaviorLayer, dictionLevel: event.target.value },
                  },
                  summary: "修改用词层级",
                })
              }
            />
          </label>
          <label>
            句式偏好
            <input
              type="text"
              value={card.behaviorLayer.sentencePreferences}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    behaviorLayer: { ...card.behaviorLayer, sentencePreferences: event.target.value },
                  },
                  summary: "修改句式偏好",
                })
              }
            />
          </label>
          <label>
            压力下反应
            <input
              type="text"
              value={card.behaviorLayer.reactionUnderPressure}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    behaviorLayer: {
                      ...card.behaviorLayer,
                      reactionUnderPressure: event.target.value,
                    },
                  },
                  summary: "修改压力下反应",
                })
              }
            />
          </label>
          <label>
            决策模式
            <input
              type="text"
              value={card.behaviorLayer.decisionPattern}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  patch: {
                    behaviorLayer: { ...card.behaviorLayer, decisionPattern: event.target.value },
                  },
                  summary: "修改决策模式",
                })
              }
            />
          </label>
        </div>
        <StringListEditor
          title="口癖"
          items={card.behaviorLayer.verbalTics}
          disabled={disabled}
          onChange={(verbalTics) =>
            onChange({
              patch: { behaviorLayer: { ...card.behaviorLayer, verbalTics } },
              summary: "修改口癖",
            })
          }
        />
        <StringListEditor
          title="禁用词"
          items={card.behaviorLayer.forbiddenWords}
          disabled={disabled}
          onChange={(forbiddenWords) =>
            onChange({
              patch: { behaviorLayer: { ...card.behaviorLayer, forbiddenWords } },
              summary: "修改禁用词",
            })
          }
        />
        <StringListEditor
          title="习惯动作"
          items={card.behaviorLayer.habitualActions}
          disabled={disabled}
          onChange={(habitualActions) =>
            onChange({
              patch: { behaviorLayer: { ...card.behaviorLayer, habitualActions } },
              summary: "修改习惯动作",
            })
          }
        />
        <div className="xi-character-section__block">
          <h5>知识边界</h5>
          <StringListEditor
            title="知道"
            items={card.behaviorLayer.knowledgeBoundary.knows}
            disabled={disabled}
            onChange={(knows) => updateKnowledgeBoundary({ knows })}
          />
          <StringListEditor
            title="不知道"
            items={card.behaviorLayer.knowledgeBoundary.doesNotKnow}
            disabled={disabled}
            onChange={(doesNotKnow) => updateKnowledgeBoundary({ doesNotKnow })}
          />
          <StringListEditor
            title="误以为"
            items={card.behaviorLayer.knowledgeBoundary.mistakenlyBelieves}
            disabled={disabled}
            onChange={(mistakenlyBelieves) => updateKnowledgeBoundary({ mistakenlyBelieves })}
          />
        </div>
        <div className="xi-character-section__block">
          <h5>能力边界</h5>
          <StringListEditor
            title="擅长"
            items={card.behaviorLayer.abilityBoundary.strengths}
            disabled={disabled}
            onChange={(strengths) =>
              onChange({
                patch: {
                  behaviorLayer: {
                    ...card.behaviorLayer,
                    abilityBoundary: { ...card.behaviorLayer.abilityBoundary, strengths },
                  },
                },
                summary: "修改能力边界（擅长）",
              })
            }
          />
          <StringListEditor
            title="限制"
            items={card.behaviorLayer.abilityBoundary.limitations}
            disabled={disabled}
            onChange={(limitations) =>
              onChange({
                patch: {
                  behaviorLayer: {
                    ...card.behaviorLayer,
                    abilityBoundary: { ...card.behaviorLayer.abilityBoundary, limitations },
                  },
                },
                summary: "修改能力边界（限制）",
              })
            }
          />
        </div>
      </section>

      <VoiceSampleEditor
        library={card.voiceSampleLibrary}
        disabled={disabled}
        onChange={(voiceSampleLibrary) =>
          onChange({ patch: { voiceSampleLibrary }, summary: "修改台词样本库" })
        }
      />

      <section className="xi-character-section" aria-label="关系层">
        <h4>关系层</h4>
        <ul className="xi-character-tag-list">
          {card.relationLayer.map((relation) => (
            <li key={relation.id}>
              <span>
                对「{canonicalNameOf(relation.targetCharacterId)}」：公开态度「
                {relation.publicAttitude || "未填"}」，真实态度「
                {relation.trueAttitude || "未填"}」，信任度 {relation.trustLevel}，权力差{" "}
                {relation.powerDifference}
              </span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`删除关系条目：${canonicalNameOf(relation.targetCharacterId)}`}
                onClick={() =>
                  onChange({
                    patch: {
                      relationLayer: card.relationLayer.filter(
                        (candidate) => candidate.id !== relation.id,
                      ),
                    },
                    summary: "删除关系条目",
                  })
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <div className="xi-character-inline-form">
          <div className="xi-character-form-row">
            <label>
              目标角色
              <select
                value={relationTargetId}
                disabled={disabled}
                onChange={(event) => setRelationTargetId(event.target.value)}
              >
                <option value="">选择角色</option>
                {otherCharacters.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.canonicalName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              信任度（-5 到 5）
              <input
                type="number"
                min={-5}
                max={5}
                value={relationTrust}
                disabled={disabled}
                onChange={(event) => setRelationTrust(event.target.value)}
              />
            </label>
          </div>
          <div className="xi-character-form-row">
            <label>
              公开态度
              <input
                type="text"
                value={relationPublicAttitude}
                disabled={disabled}
                onChange={(event) => setRelationPublicAttitude(event.target.value)}
              />
            </label>
            <label>
              真实态度
              <input
                type="text"
                value={relationTrueAttitude}
                disabled={disabled}
                onChange={(event) => setRelationTrueAttitude(event.target.value)}
              />
            </label>
          </div>
          {formError !== null && (
            <p className="xi-character-warning" role="alert">
              {formError}
            </p>
          )}
          <div className="xi-character-actions">
            <button type="button" disabled={disabled} onClick={addRelation}>
              新增有向关系
            </button>
          </div>
        </div>

        {relationEvents !== undefined &&
          buildRelationshipBaselines(card.id, card.relationLayer).map((baseline) => (
            <RelationEventEditor
              key={baseline.relationEntryId}
              baseline={baseline}
              events={relationEvents.filter(
                (event) => event.relationEntryId === baseline.relationEntryId,
              )}
              currentNarrativeOrder={evaluatedOrder}
              disabled={disabled}
              onAddRelationEvent={onAddRelationEvent}
              onDeleteRelationEvent={onDeleteRelationEvent}
            />
          ))}
      </section>

      <section className="xi-character-section" aria-label="角色内称呼词典">
        <h4>角色内称呼词典</h4>
        <ul className="xi-character-tag-list">
          {card.addressDictionary.selfAddresses.map((selfAddress, index) => (
            <li key={`self-${index}`}>
              <span>
                自称「{selfAddress.form}」
                {selfAddress.relationStage ? ` · ${selfAddress.relationStage}` : ""}
              </span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`删除自称：${selfAddress.form}`}
                onClick={() =>
                  onChange({
                    patch: {
                      addressDictionary: {
                        ...card.addressDictionary,
                        selfAddresses: card.addressDictionary.selfAddresses.filter(
                          (candidate) => candidate !== selfAddress,
                        ),
                      },
                    },
                    summary: "删除自称条目",
                  })
                }
              >
                ×
              </button>
            </li>
          ))}
          {card.addressDictionary.addresseeAddresses.map((addresseeAddress, index) => (
            <li key={`addressee-${index}`}>
              <span>
                称「{canonicalNameOf(addresseeAddress.targetCharacterId)}」为「
                {addresseeAddress.form}」
                {addresseeAddress.relationStage ? ` · ${addresseeAddress.relationStage}` : ""}
              </span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`删除称呼：${addresseeAddress.form}`}
                onClick={() =>
                  onChange({
                    patch: {
                      addressDictionary: {
                        ...card.addressDictionary,
                        addresseeAddresses: card.addressDictionary.addresseeAddresses.filter(
                          (candidate) => candidate !== addresseeAddress,
                        ),
                      },
                    },
                    summary: "删除对他人称呼条目",
                  })
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <div className="xi-character-inline-form">
          <div className="xi-character-form-row">
            <label>
              称呼对象
              <select
                value={addressTargetId}
                disabled={disabled}
                onChange={(event) => setAddressTargetId(event.target.value)}
              >
                <option value="">自称（留空）</option>
                {otherCharacters.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.canonicalName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              称呼形式
              <input
                type="text"
                value={addressDraft}
                disabled={disabled}
                placeholder="如：沈大人 / 我"
                onChange={(event) => setAddressDraft(event.target.value)}
              />
            </label>
            <label>
              关系阶段
              <input
                type="text"
                value={addressStage}
                disabled={disabled}
                placeholder="如：初识"
                onChange={(event) => setAddressStage(event.target.value)}
              />
            </label>
          </div>
          <div className="xi-character-actions">
            <button type="button" disabled={disabled} onClick={addSelfAddress}>
              新增称呼
            </button>
          </div>
        </div>
      </section>

      <StateEventTimeline
        events={stateEvents}
        targetCharacterId={card.id}
        currentNarrativeOrder={currentNarrativeOrder}
        disabled={disabled}
        onAddEvent={onAddStateEvent}
        onDeleteEvent={onDeleteStateEvent}
      />

      {globalRenameDraft.isOpen && onRequestGlobalRename !== undefined && (
        <section className="xi-character-section" aria-label="全局改名计划">
          <h4>全局改名影响预览与单事务计划</h4>
          <p className="xi-character-hint">
            改名不改角色稳定 ID；正文、大纲、卡片、关系、标签一次性事务同步，采纳前留版本快照并整次可撤销。
          </p>
          <div className="xi-character-inline-form">
            <label>
              新规范名
              <input
                type="text"
                value={globalRenameDraft.proposedName}
                disabled={disabled}
                onChange={(event) => {
                  setGlobalRenameDraft({
                    ...globalRenameDraft,
                    proposedName: event.target.value,
                  });
                  setRenameError(null);
                }}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={globalRenameDraft.includeOldNameAsAlias}
                disabled={disabled}
                onChange={(event) =>
                  setGlobalRenameDraft({
                    ...globalRenameDraft,
                    includeOldNameAsAlias: event.target.checked,
                  })
                }
              />
              旧名可选入别名与称谓表
            </label>
            {proposedRenameError !== null && (
              <p className="xi-character-warning" role="alert">
                {proposedRenameError}
              </p>
            )}
            {renamePlan !== null && (
              <ul className="xi-character-hint">
                {globalRenameTexts.map((entry, index) => (
                  <li key={`${index}-${entry.label}`} className="xi-numeric">
                    {entry.label}：预计命中{" "}
                    {createGlobalRenamePlanFromCards(
                      card,
                      globalRenameDraft.proposedName,
                      [entry.text],
                      globalRenameDraft.includeOldNameAsAlias,
                    ).totalOccurrences}{" "}
                    处
                  </li>
                ))}
                <li className="xi-numeric">
                  总命中 {renamePlan.totalOccurrences} 处 · 版本 {renamePlan.versionBefore} →{" "}
                  {renamePlan.versionAfter} · 单事务 {renamePlan.isSingleTransaction ? "是" : "否"} ·
                  可撤销 {renamePlan.isFullyUndoable ? "是" : "否"}
                </li>
                <li>快照标签：{renamePlan.snapshotLabel}</li>
              </ul>
            )}
            {renameError !== null && (
              <p className="xi-character-warning" role="alert">
                {renameError}
              </p>
            )}
            <div className="xi-character-actions">
              <button
                type="button"
                disabled={disabled || renamePlan === null}
                onClick={() => {
                  if (renamePlan === null) {
                    return;
                  }
                  if (onRequestGlobalRenameWithAlias !== undefined) {
                    onRequestGlobalRenameWithAlias(
                      card.id,
                      renamePlan.newName,
                      globalRenameDraft.includeOldNameAsAlias,
                    );
                  } else {
                    onRequestGlobalRename?.(card.id, renamePlan.newName);
                  }
                  setGlobalRenameDraft(INITIAL_GLOBAL_RENAME_DRAFT);
                }}
              >
                提交全局改名计划
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setGlobalRenameDraft(INITIAL_GLOBAL_RENAME_DRAFT);
                  setRenameError(null);
                }}
              >
                取消
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="xi-character-section" aria-label="自由笔记与情绪板">
        <h4>自由笔记与情绪板</h4>
        <label>
          笔记
          <textarea
            rows={4}
            value={card.freeNotes.text}
            disabled={disabled}
            onChange={(event) => {
              const nextNotes: FreeNotes = { ...card.freeNotes, text: event.target.value };
              onChange({ patch: { freeNotes: nextNotes }, summary: "修改自由笔记" });
            }}
          />
        </label>
        <StringListEditor
          title="氛围词"
          items={card.freeNotes.moodWords}
          disabled={disabled}
          onChange={(moodWords) =>
            onChange({
              patch: { freeNotes: { ...card.freeNotes, moodWords } },
              summary: "修改氛围词",
            })
          }
        />
        <div className="xi-character-section__block">
          <h5>情绪板参考图</h5>
          <ul className="xi-character-tag-list">
            {card.freeNotes.referenceImages.map((imageUrl, index) => (
              <li key={`reference-${index}-${imageUrl}`}>
                <span>{imageUrl}</span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`移除参考图：${imageUrl}`}
                  onClick={() =>
                    onChange({
                      patch: {
                        freeNotes: {
                          ...card.freeNotes,
                          referenceImages: card.freeNotes.referenceImages.filter(
                            (candidate) => candidate !== imageUrl,
                          ),
                        },
                      },
                      summary: "移除参考图引用",
                    })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <div className="xi-character-inline-row">
            <input
              type="text"
              value={referenceImageDraft}
              disabled={disabled}
              placeholder="项目内相对路径或 http(s) 链接，不读图片二进制"
              onChange={(event) => setReferenceImageDraft(event.target.value)}
            />
            <button
              type="button"
              disabled={
                disabled ||
                !isValidReferenceImageUrl(referenceImageDraft) ||
                card.freeNotes.referenceImages.includes(referenceImageDraft.trim())
              }
              onClick={() => {
                onChange({
                  patch: {
                    freeNotes: {
                      ...card.freeNotes,
                      referenceImages: [
                        ...card.freeNotes.referenceImages,
                        referenceImageDraft.trim(),
                      ],
                    },
                  },
                  summary: "新增参考图引用",
                });
                setReferenceImageDraft("");
              }}
            >
              添加参考图
            </button>
          </div>
          {referenceImageDraft.trim().length > 0 && !isValidReferenceImageUrl(referenceImageDraft) && (
            <p className="xi-character-hint" role="status">
              参考图需为 http(s) 链接或项目内相对路径，禁止越界路径
            </p>
          )}
        </div>
        <div className="xi-character-section__block">
          <h5>配色板</h5>
          <ul className="xi-character-tag-list">
            {card.freeNotes.colorPalette.map((color, index) => (
              <li key={`color-${index}-${color}`}>
                <span className="xi-character-badge xi-numeric" style={{ borderLeft: `4px solid ${color}` }}>
                  {color}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`移除配色：${color}`}
                  onClick={() =>
                    onChange({
                      patch: {
                        freeNotes: {
                          ...card.freeNotes,
                          colorPalette: card.freeNotes.colorPalette.filter(
                            (candidate) => candidate !== color,
                          ),
                        },
                      },
                      summary: "移除配色板颜色",
                    })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <div className="xi-character-inline-row">
            <input
              type="text"
              className="xi-numeric"
              value={colorPaletteDraft}
              disabled={disabled}
              placeholder="#2f6f63"
              onChange={(event) => setColorPaletteDraft(event.target.value)}
            />
            <button
              type="button"
              disabled={
                disabled ||
                !isValidColorValue(colorPaletteDraft) ||
                card.freeNotes.colorPalette.includes(colorPaletteDraft.trim())
              }
              onClick={() => {
                onChange({
                  patch: {
                    freeNotes: {
                      ...card.freeNotes,
                      colorPalette: [...card.freeNotes.colorPalette, colorPaletteDraft.trim()],
                    },
                  },
                  summary: "新增配色板颜色",
                });
                setColorPaletteDraft("");
              }}
            >
              添加颜色
            </button>
          </div>
          {colorPaletteDraft.trim().length > 0 && !isValidColorValue(colorPaletteDraft) && (
            <p className="xi-character-hint" role="status">
              配色需为 #RGB、#RRGGBB 或 #RRGGBBAA
            </p>
          )}
        </div>
      </section>
      <p className="xi-character-hint">
        情绪选项参考：{Object.values(VOICE_EMOTION_LABELS).join("、")}。卡片改动由父层按事务提交并先留快照。
      </p>
    </div>
  );
}
