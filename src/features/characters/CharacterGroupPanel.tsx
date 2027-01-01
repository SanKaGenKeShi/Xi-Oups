import { useMemo, useState } from "react";
import type { CharacterCard } from "../../core/character/character-card";
import {
  CHARACTER_GROUP_KIND_LABELS,
  computeCharacterGroupStatistics,
  listCardGroups,
  planCharacterGroupBatchSettings,
  type CharacterGroup,
  type CharacterGroupBatchSettingPlan,
  type CharacterGroupKind,
  type CharacterGroupPlanResult,
  type CharacterGroupStatistics,
} from "../../core/character/character-group";

export interface CharacterGroupPanelProps {
  readonly groups: readonly CharacterGroup[];
  readonly cards: readonly CharacterCard[];
  /** 可选的聚焦角色；提供时用 listCardGroups 过滤并展示其所属分组。 */
  readonly focusedCharacterId?: string | null;
  readonly disabled?: boolean;
  /** 所有写入经回调交父层人工确认；本面板只读且不写真源。 */
  readonly onConfirmGroupBatchPlan?: (plan: CharacterGroupBatchSettingPlan) => void;
  readonly onSelectFocusedCharacter?: (characterId: string | null) => void;
}

interface GroupPreviewEntry {
  readonly group: CharacterGroup;
  readonly statistics: CharacterGroupStatistics;
  readonly planResult: CharacterGroupPlanResult | null;
}

function parseSettingPairs(text: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const separatorIndex = line.indexOf(":");
    const colonIndex = separatorIndex >= 0 ? separatorIndex : line.indexOf("：");
    if (colonIndex <= 0) {
      continue;
    }
    const key = line.slice(0, colonIndex).trim();
    const value = line.slice(colonIndex + 1).trim();
    if (key.length > 0) {
      settings[key] = value;
    }
  }
  return settings;
}

function formatSettingsText(settings: Readonly<Record<string, string>>): string {
  return Object.entries(settings)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
}

function formatRoleLabelsText(
  group: CharacterGroup,
  cards: readonly CharacterCard[],
): string {
  const canonicalNameById = new Map(cards.map((card) => [card.id, card.canonicalName]));
  return group.members
    .map((member) => {
      const name = canonicalNameById.get(member.characterId) ?? member.characterId;
      return `${member.characterId}: ${name} / ${member.roleLabel}`;
    })
    .join("\n");
}

function parseRoleLabels(text: string): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const separatorIndex = line.indexOf(":");
    const colonIndex = separatorIndex >= 0 ? separatorIndex : line.indexOf("：");
    if (colonIndex <= 0) {
      continue;
    }
    const characterId = line.slice(0, colonIndex).trim();
    const remainder = line.slice(colonIndex + 1).trim();
    const slashIndex = remainder.indexOf("/");
    const roleLabel = slashIndex >= 0 ? remainder.slice(slashIndex + 1).trim() : remainder;
    if (/^[0-9a-fA-F-]{36}$/.test(characterId)) {
      labels[characterId] = roleLabel;
    }
  }
  return labels;
}

/** 分组批量设定先产出 plan（canWriteSourceOfTruth=false），绝不改角色卡或分组真源。 */
export function CharacterGroupPanel({
  groups,
  cards,
  focusedCharacterId = null,
  disabled = false,
  onConfirmGroupBatchPlan,
  onSelectFocusedCharacter,
}: CharacterGroupPanelProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState("");
  const [roleLabelsDraft, setRoleLabelsDraft] = useState("");
  const [activeDraftGroupId, setActiveDraftGroupId] = useState<string | null>(null);
  const [previewRevision, setPreviewRevision] = useState(0);

  const focusedCard = useMemo(
    () => cards.find((card) => card.id === focusedCharacterId) ?? null,
    [cards, focusedCharacterId],
  );
  const visibleGroups = useMemo(
    () => (focusedCard === null ? groups : listCardGroups(focusedCard, groups)),
    [focusedCard, groups],
  );

  const selectedGroup =
    visibleGroups.find((group) => group.groupId === selectedGroupId) ??
    visibleGroups[0] ??
    null;
  const previewEntries: GroupPreviewEntry[] = visibleGroups.map((group) => ({
    group,
    statistics: computeCharacterGroupStatistics(group, cards),
    planResult: null,
  }));

  const activePlanResult: CharacterGroupPlanResult | null = useMemo(() => {
    if (selectedGroup === null || activeDraftGroupId !== selectedGroup.groupId) {
      return null;
    }
    return planCharacterGroupBatchSettings(selectedGroup, {
      groupId: selectedGroup.groupId,
      settings: parseSettingPairs(settingsDraft),
      memberRoleLabels: parseRoleLabels(roleLabelsDraft),
    });
  }, [activeDraftGroupId, previewRevision, roleLabelsDraft, selectedGroup, settingsDraft]);

  const openDraft = (group: CharacterGroup) => {
    setSelectedGroupId(group.groupId);
    setActiveDraftGroupId(group.groupId);
    setSettingsDraft(formatSettingsText(group.sharedSettings));
    setRoleLabelsDraft(formatRoleLabelsText(group, cards));
  };

  const selectedStatistics =
    previewEntries.find((entry) => entry.group.groupId === selectedGroup?.groupId)?.statistics ??
    null;

  return (
    <section className="feature-panel xi-character-section" aria-label="分组与群像">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">F2.14 分组与群像</h2>
        <p className="feature-panel__scope">只读分组统计与批量设定预览 · 人工确认后由父层落盘</p>
      </header>

      <div className="xi-character-form-row">
        <label>
          聚焦角色
          <select
            value={focusedCharacterId ?? ""}
            disabled={disabled || onSelectFocusedCharacter === undefined}
            onChange={(event) =>
              onSelectFocusedCharacter?.(
                event.target.value === "" ? null : event.target.value,
              )
            }
          >
            <option value="">全部角色</option>
            {cards.map((card) => (
              <option key={card.id} value={card.id}>
                {card.canonicalName}
              </option>
            ))}
          </select>
        </label>
      </div>

      {visibleGroups.length === 0 ? (
        <p className="xi-character-hint">暂无分组</p>
      ) : (
        <ul className="xi-character-tag-list" aria-label="分组列表">
          {previewEntries.map(({ group, statistics }) => (
            <li key={group.groupId}>
              <button
                type="button"
                className={selectedGroup?.groupId === group.groupId ? "xi-character-list-item--selected" : undefined}
                onClick={() => setSelectedGroupId(group.groupId)}
              >
                <span>{group.name}</span>
                <span className="xi-character-badge">{CHARACTER_GROUP_KIND_LABELS[group.kind as CharacterGroupKind]}</span>
                <span className="xi-numeric">成员 {statistics.memberCount}</span>
                <span className="xi-numeric">已知 {statistics.knownMemberCount}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selectedGroup !== null && selectedStatistics !== null && (
        <div aria-label="分组统计与批量设定预览">
          <h3>{selectedGroup.name}</h3>
          <p className="xi-character-hint">
            {CHARACTER_GROUP_KIND_LABELS[selectedGroup.kind]} · {selectedGroup.summary || "无摘要"} ·
            成员 <span className="xi-numeric">{selectedStatistics.memberCount}</span> · 已知卡{" "}
            <span className="xi-numeric">{selectedStatistics.knownMemberCount}</span> · 未知成员{" "}
            <span className="xi-numeric">{selectedStatistics.unknownMemberIds.length}</span> · 共享设定{" "}
            <span className="xi-numeric">{selectedStatistics.settingCount}</span> · 平均正例台词{" "}
            <span className="xi-numeric">{selectedStatistics.averageVoiceSampleCount}</span>
          </p>

          {Object.keys(selectedStatistics.importanceCounts).length > 0 && (
            <ul className="xi-character-tag-list" aria-label="重要度分布">
              {Object.entries(selectedStatistics.importanceCounts).map(([importance, count]) => (
                <li key={importance} className="xi-numeric">
                  重要度 {importance}：<span className="xi-numeric">{count}</span>
                </li>
              ))}
            </ul>
          )}

          {selectedStatistics.unknownMemberIds.length > 0 && (
            <p className="xi-character-warning" role="status">
              存在 <span className="xi-numeric">{selectedStatistics.unknownMemberIds.length}</span> 位成员缺少角色卡，统计仅计入已知卡
            </p>
          )}

          <div className="xi-character-actions">
            <button
              type="button"
              disabled={disabled}
              onClick={() => openDraft(selectedGroup)}
            >
              预览批量设定计划
            </button>
          </div>

          {activePlanResult !== null && (
            <div aria-label="批量设定预览计划">
              <p className="xi-character-hint">
                只读计划 · <span className="xi-character-badge">canWriteSourceOfTruth=false</span> ·
                版本 <span className="xi-numeric">{selectedGroup.version}</span>
              </p>
              {!activePlanResult.ok || activePlanResult.plan === null ? (
                <p className="xi-character-warning" role="alert">
                  {activePlanResult.reason}
                </p>
              ) : (
                <>
                  <ul className="xi-character-tag-list">
                    {Object.entries(activePlanResult.plan.settings).map(([key, value]) => (
                      <li key={key}>
                        <span>{key}: {value}</span>
                      </li>
                    ))}
                    {activePlanResult.plan.roleLabelChanges.map((change) => (
                      <li key={change.characterId}>
                        <span>
                          角色分工 {change.characterId}：{change.beforeRoleLabel || "未填"} →{" "}
                          {change.afterRoleLabel || "未填"}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="xi-character-hint">
                    覆盖成员 <span className="xi-numeric">{activePlanResult.plan.memberIds.length}</span> 位 ·
                    分工变更 <span className="xi-numeric">{activePlanResult.plan.roleLabelChanges.length}</span> 处 ·
                    不自动写盘
                  </p>
                  <button
                    type="button"
                    disabled={disabled || onConfirmGroupBatchPlan === undefined}
                    onClick={() => {
                      if (activePlanResult.plan !== null) {
                        onConfirmGroupBatchPlan?.(activePlanResult.plan);
                      }
                    }}
                  >
                    交父层人工确认
                  </button>
                </>
              )}
            </div>
          )}

          {activeDraftGroupId === selectedGroup.groupId && (
            <div className="xi-character-inline-form">
              <label>
                共享设定（每行 key: value）
                <textarea
                  rows={3}
                  value={settingsDraft}
                  disabled={disabled}
                  onChange={(event) => setSettingsDraft(event.target.value)}
                />
              </label>
              <label>
                成员分工（每行 UUID: 姓名 / 分工）
                <textarea
                  rows={3}
                  value={roleLabelsDraft}
                  disabled={disabled}
                  onChange={(event) => setRoleLabelsDraft(event.target.value)}
                />
              </label>
              <div className="xi-character-actions">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setPreviewRevision((previous) => previous + 1)}
                >
                  重新生成预览计划
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      <p className="xi-character-hint">
        分组数据由父层传入；本面板仅展示分组列表、按组统计与批量设定预览计划，不直接写正文或角色卡真源。
      </p>
    </section>
  );
}
