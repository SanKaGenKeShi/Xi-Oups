import { useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { LocationCard } from "../../core/world/location-card";
import {
  defaultLocationDraft,
  parseLocationCardDraft,
  type ExistingLocationAlias,
  type LocationCardDraft,
} from "../../core/world/location-card-drafts";
import type { ScrapbookCaptureDraft, ScrapbookEntry } from "../../core/world/scrapbook-capture";
import type { TermCard } from "../../core/world/term-card";
import type { WorldRule, WorldRuleVisibilityLevel } from "../../core/world/world-rules";
import { TermCardPanel } from "./TermCardPanel";
import {
  RULE_CATEGORY_LABELS,
  RULE_CATEGORY_ORDER,
  RULE_VISIBILITY_LABELS,
  RULE_VISIBILITY_ORDER,
} from "./world-card-ui";
import {
  buildScrapbookCaptureFromForm,
  locationDraftToFormFields,
  validateLocationDraftForm,
  type LocationDraftFormFields,
} from "./world-draft-ui";
import '../editor/feature-ui.css';

export type WorldEntryType =
  | 'location'
  | 'faction'
  | 'item'
  | 'glossary'
  | 'rule'
  | 'scrapbook';

export interface WorldEntrySummary {
  readonly entryId: string;
  readonly entryType: WorldEntryType;
  readonly title: string;
  readonly summary: string;
  readonly count?: number;
}

export const WORLD_ENTRY_TYPES: ReadonlyArray<{
  type: WorldEntryType;
  label: string;
  scope: string;
}> = [
  { type: 'location', label: '地点卡', scope: 'F3.1' },
  { type: 'faction', label: '组织/势力卡', scope: 'F3.2' },
  { type: 'item', label: '物品卡', scope: 'F3.3' },
  { type: 'glossary', label: '术语词典', scope: 'F3.4' },
  { type: 'rule', label: '世界观规则', scope: 'F3.5' },
  { type: 'scrapbook', label: '素材箱', scope: 'F3.7' },
];

export const WORLD_RULE_VISIBILITY_LABELS = {
  all: '全员已知',
  few: '少数人知',
  author: '作者知',
} as const;

export type WorldRuleVisibility = keyof typeof WORLD_RULE_VISIBILITY_LABELS;

// 既有 WorldPanel 使用 all/few/author 短码；领域层规则卡使用完整知悉层级枚举。
const VISIBILITY_TO_LEVEL: Readonly<Record<WorldRuleVisibility, WorldRuleVisibilityLevel>> = {
  all: 'all_known',
  few: 'few_known',
  author: 'author_only',
};

const LEVEL_TO_VISIBILITY: Readonly<Record<WorldRuleVisibilityLevel, WorldRuleVisibility>> = {
  all_known: 'all',
  few_known: 'few',
  author_only: 'author',
};

export interface WorldRuleDraft {
  readonly title: string;
  readonly category: WorldRule['category'];
  readonly ruleText: string;
  readonly costAndLimits: string;
  readonly visibility: WorldRuleVisibilityLevel;
}

export interface WorldPanelLocationDraftContext {
  readonly locationId: string;
  readonly version?: number;
  readonly existingLocations?: readonly ExistingLocationAlias[];
}

export interface WorldPanelScrapbookCaptureContext {
  readonly sourceSceneId?: string | null;
  readonly sourceScenePath?: string | null;
}

export interface WorldPanelProps {
  readonly entries: readonly WorldEntrySummary[];
  readonly activeEntryType?: WorldEntryType;
  readonly ruleVisibility?: WorldRuleVisibility;
  readonly worldRules?: readonly WorldRule[];
  readonly termCards?: readonly TermCard[];
  readonly locationCards?: readonly LocationCard[];
  readonly selectedRuleId?: string | null;
  readonly disabled?: boolean;
  readonly onEntryTypeSelect: (entryType: WorldEntryType) => void;
  readonly onQuickCapture: (entryType: WorldEntryType) => void;
  readonly onEntryOpen?: (entry: WorldEntrySummary) => void;
  readonly onRuleVisibilityChange?: (visibility: WorldRuleVisibility) => void;
  readonly onScrapbookDragStart?: (entryId: string) => void;
  readonly onCreateFaction?: () => void;
  readonly onCreateScrapbook?: (text: string) => void;
  readonly onCreateRule?: (rule: WorldRule) => void;
  readonly onUpdateRule?: (rule: WorldRule) => void;
  readonly onDeleteRule?: (ruleId: string) => void;
  readonly onSelectTerm?: (termId: string) => void;
  readonly onCreateTerm?: (card: TermCard) => void;
  readonly onUpdateTerm?: (card: TermCard) => void;
  readonly onDeleteTerm?: (termId: string) => void;
  readonly onCreateLocationFromDraft?: (card: LocationCard) => void;
  readonly locationDraftContext?: WorldPanelLocationDraftContext;
  readonly onCaptureScrapbookEntry?: (entry: ScrapbookEntry) => void;
  readonly scrapbookCaptureContext?: WorldPanelScrapbookCaptureContext;
  readonly onScrapbookDraftChange?: (draft: ScrapbookCaptureDraft) => void;
}

function emptyRuleDraft(): WorldRuleDraft {
  return {
    title: '',
    category: 'hardRule',
    ruleText: '',
    costAndLimits: '',
    visibility: 'all_known',
  };
}

export function WorldPanel({
  entries,
  activeEntryType,
  ruleVisibility = 'all',
  worldRules = [],
  termCards = [],
  locationCards = [],
  selectedRuleId = null,
  disabled = false,
  onEntryTypeSelect,
  onQuickCapture,
  onEntryOpen,
  onRuleVisibilityChange,
  onScrapbookDragStart,
  onCreateFaction,
  onCreateScrapbook,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onSelectTerm,
  onCreateTerm,
  onUpdateTerm,
  onDeleteTerm,
  onCreateLocationFromDraft,
  locationDraftContext,
  onCaptureScrapbookEntry,
  scrapbookCaptureContext,
  onScrapbookDraftChange,
}: WorldPanelProps) {
  const [showRuleEditor, setShowRuleEditor] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<WorldRuleDraft>(emptyRuleDraft);
  const [scrapbookText, setScrapbookText] = useState('');
  const [scrapbookTags, setScrapbookTags] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [showLocationDraftEditor, setShowLocationDraftEditor] = useState(false);
  const [locationDraftBase, setLocationDraftBase] = useState<LocationCardDraft | null>(null);
  const [locationFields, setLocationFields] = useState<LocationDraftFormFields | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const visibleEntries = activeEntryType === undefined
    ? entries
    : entries.filter((entry) => entry.entryType === activeEntryType);
  const selectedRule =
    worldRules.find((rule) => rule.ruleId === selectedRuleId) ??
    worldRules[0] ??
    null;
  const currentVisibilityLevel = VISIBILITY_TO_LEVEL[ruleVisibility];

  function beginRuleEdit() {
    setShowRuleEditor(true);
    setRuleError(null);
    setRuleDraft(
      selectedRule === null
        ? { ...emptyRuleDraft(), visibility: currentVisibilityLevel }
        : {
            title: selectedRule.title,
            category: selectedRule.category,
            ruleText: selectedRule.ruleText,
            costAndLimits: selectedRule.costAndLimits,
            visibility: selectedRule.visibility,
          },
    );
  }

  function saveRule() {
    const title = ruleDraft.title.trim();
    const ruleText = ruleDraft.ruleText.trim();
    if (title.length === 0 || ruleText.length === 0) {
      setRuleError('规则标题与规则正文不能为空');
      return;
    }
    const baseRule: WorldRule = selectedRule ?? {
      ruleId: uuidv7(),
      version: 1,
      title,
      category: ruleDraft.category,
      ruleText,
      costAndLimits: ruleDraft.costAndLimits.trim(),
      visibility: ruleDraft.visibility,
      relatedLocationIds: [],
      relatedFactionIds: [],
    };
    const nextRule: WorldRule = {
      ...baseRule,
      title,
      category: ruleDraft.category,
      ruleText,
      costAndLimits: ruleDraft.costAndLimits.trim(),
      visibility: ruleDraft.visibility,
      version: selectedRule === null ? 1 : selectedRule.version + 1,
    };
    if (selectedRule === null && onCreateRule !== undefined) {
      onCreateRule(nextRule);
    } else if (selectedRule !== null && onUpdateRule !== undefined) {
      onUpdateRule(nextRule);
    }
    onRuleVisibilityChange?.(LEVEL_TO_VISIBILITY[ruleDraft.visibility]);
    setRuleError(null);
    setShowRuleEditor(false);
  }

  const showTermCard =
    activeEntryType === 'glossary' &&
    (termCards.length > 0 || onCreateTerm !== undefined || onUpdateTerm !== undefined);

  const existingLocations: readonly ExistingLocationAlias[] = locationDraftContext?.existingLocations
    ?? locationCards.map((card) => ({
      locationId: card.locationId,
      canonicalName: card.canonicalName,
      aliases: card.aliases,
    }));
  const locationDraftId = locationDraftContext?.locationId ?? uuidv7();
  const locationDraftValidation = locationFields === null || locationDraftBase === null
    ? null
    : validateLocationDraftForm(locationFields, locationDraftBase, existingLocations, {
      locationId: locationDraftId,
      version: locationDraftContext?.version,
    });

  function beginLocationDraft() {
    const base = defaultLocationDraft('茶寮', 'commercial');
    setLocationDraftBase(base);
    setLocationFields(locationDraftToFormFields(base));
    setLocationError(null);
    setShowLocationDraftEditor(true);
  }

  function saveLocationDraft() {
    if (locationDraftValidation === null || onCreateLocationFromDraft === undefined) {
      return;
    }
    const result = validateLocationDraftForm(
      locationFields as LocationDraftFormFields,
      locationDraftBase as LocationCardDraft,
      existingLocations,
      { locationId: locationDraftId, version: locationDraftContext?.version },
    );
    if (result.issues.length > 0) {
      setLocationError(result.issues.join('；'));
      return;
    }
    const parsed = parseLocationCardDraft(result.draft, {
      locationId: locationDraftId,
      version: locationDraftContext?.version,
    });
    if (!parsed.ok) {
      setLocationError(parsed.issues.join('；'));
      return;
    }
    setLocationError(null);
    setShowLocationDraftEditor(false);
    onCreateLocationFromDraft(parsed.card);
  }

  function captureScrapbook() {
    if (onCreateScrapbook === undefined && onCaptureScrapbookEntry === undefined) {
      return;
    }
    const result = buildScrapbookCaptureFromForm(
      {
        text: scrapbookText,
        tags: scrapbookTags,
        sourceSceneId: scrapbookCaptureContext?.sourceSceneId ?? null,
        sourceScenePath: scrapbookCaptureContext?.sourceScenePath ?? null,
      },
      { entryId: uuidv7() },
    );
    if (result.issues.length > 0 || result.entry === null) {
      setRuleError(result.issues.join('；'));
      return;
    }
    onScrapbookDraftChange?.({
      text: result.normalization.text,
      tags: result.normalization.tags,
      sourceSceneId: result.normalization.sourceSceneId,
      sourceScenePath: result.normalization.sourceScenePath,
      createdAt: result.normalization.createdAt,
    });
    if (onCaptureScrapbookEntry !== undefined) {
      onCaptureScrapbookEntry(result.entry);
    } else {
      onCreateScrapbook?.(result.normalization.text);
    }
    setScrapbookText('');
    setScrapbookTags('');
    setRuleError(null);
  }

  return (
    <section className="xi-feature-panel" aria-label="世界设定库">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">世界设定库</h2>
        <p className="xi-feature-panel__scope">F3 世界设定库</p>
      </header>

      <div className="xi-feature-toolbar">
        <div className="xi-feature-toolbar__group" role="group" aria-label="设定类别">
          {WORLD_ENTRY_TYPES.map((category) => (
            <button
              key={category.type}
              className={`xi-feature-button${activeEntryType === category.type ? ' xi-feature-button--active' : ''}`}
              type="button"
              aria-pressed={activeEntryType === category.type}
              onClick={() => onEntryTypeSelect(category.type)}
            >
              {category.label}
            </button>
          ))}
        </div>
      </div>

      <div className="xi-feature-grid">
        {WORLD_ENTRY_TYPES.map((category) => {
          const categoryCount = entries.filter((entry) => entry.entryType === category.type).length;
          return (
            <article className="xi-feature-card" key={category.type}>
              <div className="xi-feature-card__title">
                <span>{category.label}</span>
                <span className="xi-feature-badge">{category.scope}</span>
              </div>
              <p className="xi-feature-section__hint">
                共 <span className="xi-numeric">{categoryCount}</span> 条
              </p>
              <div className="xi-feature-actions">
                <button
                  className="xi-feature-button"
                  type="button"
                  onClick={() => onQuickCapture(category.type)}
                >
                  快速捕获
                </button>
                {category.type === 'location' && onCreateLocationFromDraft !== undefined && !disabled && (
                  <button
                    className="xi-feature-button"
                    type="button"
                    aria-label="新建地点卡草稿"
                    onClick={beginLocationDraft}
                  >
                    新建地点卡
                  </button>
                )}
                {category.type === 'faction' && onCreateFaction !== undefined && (
                  <button
                    className="xi-feature-button"
                    type="button"
                    aria-label="新建势力卡"
                    onClick={onCreateFaction}
                  >
                    新建势力卡
                  </button>
                )}
                {category.type === 'scrapbook' && (onCreateScrapbook !== undefined || onCaptureScrapbookEntry !== undefined) && (
                  <button
                    className="xi-feature-button"
                    type="button"
                    aria-label="捕获素材"
                    onClick={captureScrapbook}
                  >
                    捕获素材
                  </button>
                )}
                <button
                  className="xi-feature-button"
                  type="button"
                  onClick={() => onEntryTypeSelect(category.type)}
                >
                  查看
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {activeEntryType === 'scrapbook' && (onCreateScrapbook !== undefined || onCaptureScrapbookEntry !== undefined) && !disabled && (
        <section className="xi-feature-section" aria-label="素材捕获">
          <h3 className="xi-feature-section__title">素材捕获</h3>
          <div className="xi-feature-toolbar">
            <input
              className="xi-feature-input"
              aria-label="素材内容"
              value={scrapbookText}
              placeholder="记录灵感、备用桥段或摘录，不改变正文真源"
              onChange={(event) => setScrapbookText(event.target.value)}
            />
            <input
              className="xi-feature-input"
              aria-label="素材标签"
              value={scrapbookTags}
              placeholder="标签（顿号或逗号分隔）"
              onChange={(event) => setScrapbookTags(event.target.value)}
            />
            <button className="xi-feature-button" type="button" onClick={captureScrapbook}>
              规范化捕获
            </button>
          </div>
          {ruleError !== null && (
            <p className="xi-feature-alert" role="alert">
              {ruleError}
            </p>
          )}
        </section>
      )}

      {showLocationDraftEditor && locationFields !== null && locationDraftValidation !== null && !disabled && (
        <section className="xi-feature-section" aria-label="地点卡草稿">
          <h3 className="xi-feature-section__title">新建地点卡草稿</h3>
          <div className="xi-feature-toolbar">
            <input
              className="xi-feature-input"
              aria-label="地点规范名"
              value={locationFields.canonicalName}
              placeholder="规范名（支持 2 字中文地点名）"
              onChange={(event) => setLocationFields({ ...locationFields, canonicalName: event.target.value })}
            />
            <input
              className="xi-feature-input"
              aria-label="地点别名"
              value={locationFields.aliases}
              placeholder="别名（顿号或逗号分隔）"
              onChange={(event) => setLocationFields({ ...locationFields, aliases: event.target.value })}
            />
            <select
              className="xi-feature-select"
              aria-label="地点类型"
              value={locationFields.locationType}
              onChange={(event) =>
                setLocationFields({ ...locationFields, locationType: event.target.value as LocationCard['locationType'] })
              }
            >
              <option value="residence">居所</option>
              <option value="publicVenue">公共场所</option>
              <option value="commercial">商铺</option>
              <option value="wilderness">荒野</option>
              <option value="sacred">禁地</option>
              <option value="underground">地下场所</option>
              <option value="fortified">据点</option>
              <option value="other">其他</option>
            </select>
            <input
              className="xi-feature-input"
              aria-label="地理位置"
              value={locationFields.geography}
              placeholder="地理位置"
              onChange={(event) => setLocationFields({ ...locationFields, geography: event.target.value })}
            />
            <button className="xi-feature-button" type="button" onClick={saveLocationDraft}>
              按草稿创建地点卡
            </button>
            <button
              className="xi-feature-button"
              type="button"
              onClick={() => {
                setShowLocationDraftEditor(false);
                setLocationError(null);
              }}
            >
              取消
            </button>
          </div>
          {(locationDraftValidation.localConflicts.length > 0 || locationDraftValidation.crossConflicts.length > 0) && (
            <p className="xi-feature-alert" role="status">
              {[
                ...locationDraftValidation.localConflicts.map((conflict) => conflict.reason),
                ...locationDraftValidation.crossConflicts.map((conflict) => conflict.reason),
              ].join('；')}
            </p>
          )}
          {locationError !== null && (
            <p className="xi-feature-alert" role="alert">
              {locationError}
            </p>
          )}
        </section>
      )}

      {activeEntryType === 'glossary' && showTermCard && (
        <section className="xi-feature-section" aria-label="术语卡编辑">
          <h3 className="xi-feature-section__title">术语词典</h3>
          <TermCardPanel
            cards={termCards}
            disabled={disabled}
            onSelectTerm={onSelectTerm}
            onCreateTerm={onCreateTerm}
            onUpdateTerm={onUpdateTerm}
            onDeleteTerm={onDeleteTerm}
          />
        </section>
      )}

      {(activeEntryType === 'rule' || worldRules.length > 0) && (
        <section className="xi-feature-section" aria-label="世界观规则">
          <h3 className="xi-feature-section__title">世界观规则</h3>
          <div className="xi-feature-toolbar__group" role="group" aria-label="规则知悉层级">
            {(Object.keys(WORLD_RULE_VISIBILITY_LABELS) as WorldRuleVisibility[]).map((level) => (
              <button
                key={level}
                className={`xi-feature-button${ruleVisibility === level ? ' xi-feature-button--active' : ''}`}
                type="button"
                aria-pressed={ruleVisibility === level}
                onClick={() => onRuleVisibilityChange?.(level)}
              >
                {WORLD_RULE_VISIBILITY_LABELS[level]}
              </button>
            ))}
            {!disabled && (onCreateRule !== undefined || onUpdateRule !== undefined) && (
              <button
                className="xi-feature-button"
                type="button"
                aria-label="编辑世界观规则"
                onClick={beginRuleEdit}
              >
                {selectedRule === null ? '新建规则卡' : '编辑规则卡'}
              </button>
            )}
          </div>
          {showRuleEditor && !disabled && (
            <div className="xi-feature-toolbar" role="group" aria-label="规则卡表单">
              <input
                className="xi-feature-input"
                aria-label="规则标题"
                placeholder="规则标题"
                value={ruleDraft.title}
                onChange={(event) => setRuleDraft({ ...ruleDraft, title: event.target.value })}
              />
              <select
                className="xi-feature-select"
                aria-label="规则类别"
                value={ruleDraft.category}
                onChange={(event) =>
                  setRuleDraft({
                    ...ruleDraft,
                    category: event.target.value as WorldRule['category'],
                  })
                }
              >
                {RULE_CATEGORY_ORDER.map((category) => (
                  <option key={category} value={category}>
                    {RULE_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
              <select
                className="xi-feature-select"
                aria-label="知悉层级选择"
                value={ruleDraft.visibility}
                onChange={(event) =>
                  setRuleDraft({
                    ...ruleDraft,
                    visibility: event.target.value as WorldRuleVisibilityLevel,
                  })
                }
              >
                {RULE_VISIBILITY_ORDER.map((level) => (
                  <option key={level} value={level}>
                    {RULE_VISIBILITY_LABELS[level]}
                  </option>
                ))}
              </select>
              <input
                className="xi-feature-input"
                aria-label="规则正文"
                placeholder="规则正文"
                value={ruleDraft.ruleText}
                onChange={(event) => setRuleDraft({ ...ruleDraft, ruleText: event.target.value })}
              />
              <input
                className="xi-feature-input"
                aria-label="代价与限制"
                placeholder="代价与限制"
                value={ruleDraft.costAndLimits}
                onChange={(event) =>
                  setRuleDraft({ ...ruleDraft, costAndLimits: event.target.value })
                }
              />
              <button className="xi-feature-button" type="button" onClick={saveRule}>
                保存规则卡
              </button>
              <button
                className="xi-feature-button"
                type="button"
                onClick={() => {
                  setShowRuleEditor(false);
                  setRuleError(null);
                }}
              >
                取消
              </button>
              {selectedRule !== null && onDeleteRule !== undefined && (
                <button
                  className="xi-feature-button"
                  type="button"
                  onClick={() => {
                    onDeleteRule(selectedRule.ruleId);
                    setShowRuleEditor(false);
                  }}
                >
                  删除规则卡
                </button>
              )}
              {ruleError !== null && (
                <p className="xi-feature-alert" role="alert">
                  {ruleError}
                </p>
              )}
            </div>
          )}
          {worldRules.length > 0 && (
            <ul className="xi-feature-list">
              {worldRules.map((rule) => (
                <li key={rule.ruleId}>
                  <span>{rule.title}</span>
                  {' · '}
                  <span className="xi-feature-badge">
                    {RULE_VISIBILITY_LABELS[rule.visibility]}
                  </span>
                  {' · '}
                  <span>
                    {RULE_CATEGORY_LABELS[rule.category]}：{rule.ruleText}
                  </span>
                  {rule.costAndLimits.length > 0 && ` · 代价：${rule.costAndLimits}`}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="xi-feature-section" aria-label="设定条目">
        <h3 className="xi-feature-section__title">设定条目</h3>
        {visibleEntries.length === 0 ? (
          <p className="xi-feature-note">暂无条目，可用上方「快速捕获」新建。</p>
        ) : (
          <ul className="xi-feature-list">
            {visibleEntries.map((entry) => (
              <li key={entry.entryId}>
                {onEntryOpen === undefined ? (
                  <span>{entry.title}</span>
                ) : (
                  <button
                    className="xi-feature-button"
                    type="button"
                    onClick={() => onEntryOpen(entry)}
                    draggable={entry.entryType === 'scrapbook' && onScrapbookDragStart !== undefined}
                    onDragStart={() => onScrapbookDragStart?.(entry.entryId)}
                  >
                    {entry.title}
                  </button>
                )}
                {entry.summary.length > 0 && ` — ${entry.summary}`}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="xi-feature-note">
        设定卡片互相引用；术语词典支持高亮悬停与全局改名，素材箱可拖入场景，均不改变正文真源。
      </p>
    </section>
  );
}
