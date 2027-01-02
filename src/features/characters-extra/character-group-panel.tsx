import { useMemo, useState } from "react";
import type { CharacterCard } from "../../core/character";
import {
  CHARACTER_GROUP_KIND_LABELS,
  planCharacterGroupBatchSettings,
  type CharacterGroup,
  type CharacterGroupBatchSettingPlan,
  type CharacterGroupKind,
  type CharacterGroupPlanResult,
  type CharacterGroupStatistics,
} from "../../core/character";
import {
  CHARACTER_GROUP_KIND_ORDER,
  computeCharacterGroupEnsembleSummary,
  listGroupsForCharacter,
  planGroupMembershipChanges,
  type CharacterGroupEnsembleSummary,
  type CharacterGroupMembershipPlan,
} from "../../core/character-extra";

export interface CharacterGroupPanelExtraProps {
  readonly groups: readonly CharacterGroup[];
  readonly cards: readonly CharacterCard[];
  readonly focusedCharacterId?: string | null;
  readonly disabled?: boolean;
  readonly onConfirmGroupBatchPlan?: (plan: CharacterGroupBatchSettingPlan) => void;
  readonly onConfirmMembershipPlan?: (plan: CharacterGroupMembershipPlan) => void;
  readonly onSelectFocusedCharacter?: (characterId: string | null) => void;
}

export interface CharacterGroupEnsembleStats {
  readonly statistics: CharacterGroupStatistics;
  readonly planResult: CharacterGroupPlanResult | null;
}

export function parseGroupSettingPairs(text: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const colonIndex = line.includes(":") ? line.indexOf(":") : line.indexOf("：");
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

export function formatGroupSettingPairs(settings: Readonly<Record<string, string>>): string {
  return Object.entries(settings)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
}

export function computeCharacterGroupPanelData(
  groups: readonly CharacterGroup[],
  cards: readonly CharacterCard[],
  focusedCharacterId: string | null,
): {
  readonly visibleGroups: CharacterGroup[];
  readonly ensembleSummary: CharacterGroupEnsembleSummary;
  readonly statsByGroupId: Record<string, CharacterGroupStatistics>;
} {
  const visibleGroups = focusedCharacterId === null
    ? [...groups]
    : listGroupsForCharacter(focusedCharacterId, groups, cards);
  const ensembleSummary = computeCharacterGroupEnsembleSummary(visibleGroups, cards);
  return {
    visibleGroups,
    ensembleSummary,
    statsByGroupId: ensembleSummary.statisticsByGroupId,
  };
}

export function buildCharacterGroupBatchPlanFromDraft(
  group: CharacterGroup,
  settingsText: string,
  roleLabelsText: string,
): CharacterGroupPlanResult {
  return planCharacterGroupBatchSettings(group, {
    groupId: group.groupId,
    settings: parseGroupSettingPairs(settingsText),
    memberRoleLabels: parseGroupRoleLabels(roleLabelsText),
  });
}

export function parseGroupRoleLabels(text: string): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const colonIndex = line.includes(":") ? line.indexOf(":") : line.indexOf("：");
    if (colonIndex <= 0) {
      continue;
    }
    const characterId = line.slice(0, colonIndex).trim();
    const remainder = line.slice(colonIndex + 1).trim();
    const slashIndex = remainder.indexOf("/");
    const roleLabel = slashIndex >= 0 ? remainder.slice(slashIndex + 1).trim() : remainder;
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(characterId)) {
      labels[characterId] = roleLabel;
    }
  }
  return labels;
}

export function formatGroupRoleLabels(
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

/** 分组统计与批量设定均为只读派生，写盘交由父层人工确认。 */
export function CharacterGroupPanel({
  groups,
  cards,
  focusedCharacterId = null,
  disabled = false,
  onConfirmGroupBatchPlan,
  onConfirmMembershipPlan,
  onSelectFocusedCharacter,
}: CharacterGroupPanelExtraProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [membershipPreviewGroupId, setMembershipPreviewGroupId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState("");
  const [roleLabelsDraft, setRoleLabelsDraft] = useState("");
  const [activeDraftGroupId, setActiveDraftGroupId] = useState<string | null>(null);
  const [previewRevision, setPreviewRevision] = useState(0);

  const { visibleGroups, ensembleSummary, statsByGroupId } = useMemo(
    () => computeCharacterGroupPanelData(groups, cards, focusedCharacterId),
    [cards, focusedCharacterId, groups],
  );
  const visibleGroupIds = useMemo(
    () => new Set(visibleGroups.map((group) => group.groupId)),
    [visibleGroups],
  );
  const selectedGroup =
    visibleGroups.find((group) => group.groupId === selectedGroupId) ??
    visibleGroups[0] ??
    null;

  const activePlanResult: CharacterGroupPlanResult | null = useMemo(() => {
    if (selectedGroup === null || activeDraftGroupId !== selectedGroup.groupId) {
      return null;
    }
    return buildCharacterGroupBatchPlanFromDraft(selectedGroup, settingsDraft, roleLabelsDraft);
  }, [activeDraftGroupId, previewRevision, roleLabelsDraft, selectedGroup, settingsDraft]);

  const membershipPlan =
    selectedGroup !== null && membershipPreviewGroupId === selectedGroup.groupId
      ? planGroupMembershipChanges(selectedGroup, Object.keys(parseGroupRoleLabels(roleLabelsDraft)))
      : null;

  const openDraft = (group: CharacterGroup) => {
    setSelectedGroupId(group.groupId);
    setActiveDraftGroupId(group.groupId);
    setSettingsDraft(formatGroupSettingPairs(group.sharedSettings));
    setRoleLabelsDraft(formatGroupRoleLabels(group, cards));
  };

  const selectedStatistics = selectedGroup === null ? null : statsByGroupId[selectedGroup.groupId] ?? null;

  return (
    <section className="feature-panel xi-character-section" aria-label="分组与群像扩展">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">F2.14 分组与群像</h2>
        <p className="feature-panel__scope">阵营 / 家族 / 团队分组 · 按组统计 · 批量设定只读预览</p>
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

      <p className="xi-character-hint">
        共 <span className="xi-numeric">{ensembleSummary.groupCount}</span> 个分组 · 覆盖{" "}
        <span className="xi-numeric">{ensembleSummary.distinctCharacterCount}</span> 位角色 ·
        跨组角色 <span className="xi-numeric">{ensembleSummary.overlappingCharacterIds.length}</span> 位
      </p>

      {CHARACTER_GROUP_KIND_ORDER.filter((kind) =>
        ensembleSummary.kindSummaries.some((entry) => entry.kind === kind),
      ).map((kind: CharacterGroupKind) => {
        const kindSummary = ensembleSummary.kindSummaries.find((entry) => entry.kind === kind);
        if (kindSummary === undefined) {
          return null;
        }
        return (
          <p key={kind} className="xi-character-hint">
            {CHARACTER_GROUP_KIND_LABELS[kind]}：分组{" "}
            <span className="xi-numeric">{kindSummary.groupCount}</span> · 成员关系{" "}
            <span className="xi-numeric">{kindSummary.totalMemberships}</span> · 去重角色{" "}
            <span className="xi-numeric">{kindSummary.distinctCharacterCount}</span> · 缺卡{" "}
            <span className="xi-numeric">{kindSummary.unknownMemberIds.length}</span>
          </p>
        );
      })}

      {visibleGroups.length === 0 ? (
        <p className="xi-character-hint">暂无分组</p>
      ) : (
        <ul className="xi-character-tag-list" aria-label="分组列表">
          {visibleGroups.map((group) => {
            const statistics = statsByGroupId[group.groupId];
            return (
              <li key={group.groupId}>
                <button
                  type="button"
                  className={selectedGroup?.groupId === group.groupId ? "xi-character-list-item--selected" : undefined}
                  onClick={() => setSelectedGroupId(group.groupId)}
                >
                  <span>{group.name}</span>
                  <span className="xi-character-badge">{CHARACTER_GROUP_KIND_LABELS[group.kind]}</span>
                  <span className="xi-numeric">成员 {statistics.memberCount}</span>
                  <span className="xi-numeric">已知 {statistics.knownMemberCount}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selectedGroup !== null && selectedStatistics !== null && visibleGroupIds.has(selectedGroup.groupId) && (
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
            <button type="button" disabled={disabled} onClick={() => openDraft(selectedGroup)}>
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

          {membershipPlan !== null && membershipPlan.ok && (
            <div aria-label="成员变更只读计划">
              <p className="xi-character-hint">
                成员变更 <span className="xi-numeric">{membershipPlan.plan.changes.length}</span> 处 ·
                <span className="xi-character-badge">canWriteSourceOfTruth=false</span>
              </p>
              <ul className="xi-character-tag-list">
                {membershipPlan.plan.changes.map((change) => (
                  <li key={`${change.action}:${change.characterId}`}>
                    <span>
                      {change.characterId}：{change.beforeRoleLabel ?? "未加入"} →{" "}
                      {change.afterRoleLabel ?? "移出"}（{change.action}）
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={disabled || onConfirmMembershipPlan === undefined}
                onClick={() => onConfirmMembershipPlan?.(membershipPlan.plan)}
              >
                交父层人工确认成员变更
              </button>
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
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setMembershipPreviewGroupId(selectedGroup.groupId)}
                >
                  预览成员变更计划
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
