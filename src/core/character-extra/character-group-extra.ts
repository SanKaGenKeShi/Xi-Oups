import { z } from "zod";
import {
  CHARACTER_GROUP_KIND_LABELS,
  CharacterGroupKindSchema,
  CharacterGroupSchema,
  CharacterGroupStatisticsSchema,
  computeCharacterGroupStatistics,
  listCardGroups,
  planCharacterGroupBatchSettings,
  type CharacterCard,
  type CharacterGroup,
  type CharacterGroupKind,
  type CharacterGroupMember,
  type CharacterGroupSettingsPatch,
} from "../character";

const StableIdSchema = z.uuidv7();

export const CharacterGroupDraftSchema = z.strictObject({
  name: z.string().trim().min(1),
  kind: CharacterGroupKindSchema,
  summary: z.string().prefault(""),
  sharedSettings: z.record(z.string(), z.string()).prefault({}),
  memberIds: z.array(StableIdSchema).prefault([]),
  roleLabelsByCharacterId: z.record(z.string(), z.string()).prefault({}),
  joinedAtNarrativeOrderByCharacterId: z.record(z.string(), z.number().int().nonnegative()).prefault({}),
  version: z.number().int().positive().prefault(1),
});
export type CharacterGroupDraft = z.infer<typeof CharacterGroupDraftSchema>;

export const CharacterGroupMembershipChangeSchema = z.strictObject({
  characterId: StableIdSchema,
  beforeRoleLabel: z.string().nullable(),
  afterRoleLabel: z.string().nullable(),
  action: z.enum(["added", "removed", "role-changed"]),
});
export type CharacterGroupMembershipChange = z.infer<typeof CharacterGroupMembershipChangeSchema>;

export const CharacterGroupMembershipPlanSchema = z.strictObject({
  kind: z.literal("group-membership-plan"),
  groupId: StableIdSchema,
  groupName: z.string().min(1),
  groupKind: CharacterGroupKindSchema,
  beforeVersion: z.number().int().positive(),
  afterVersion: z.number().int().positive(),
  beforeMemberIds: z.array(StableIdSchema),
  afterMemberIds: z.array(StableIdSchema),
  changes: z.array(CharacterGroupMembershipChangeSchema),
  canWriteSourceOfTruth: z.literal(false),
});
export type CharacterGroupMembershipPlan = z.infer<typeof CharacterGroupMembershipPlanSchema>;

export const CharacterGroupBatchPlanRequestSchema = z.strictObject({
  groupId: StableIdSchema,
  settings: z.record(z.string(), z.string()),
  memberRoleLabels: z.record(z.string(), z.string()).prefault({}),
});
export type CharacterGroupBatchPlanRequest = z.input<typeof CharacterGroupBatchPlanRequestSchema>;

export const CharacterGroupBatchPlanEntrySchema = z.strictObject({
  groupId: StableIdSchema,
  groupName: z.string().min(1),
  ok: z.boolean(),
  reason: z.string().prefault(""),
  plan: z.strictObject({
    kind: z.literal("group-batch-setting-plan"),
    groupId: StableIdSchema,
    groupVersion: z.number().int().positive(),
    settings: z.record(z.string(), z.string()),
    memberIds: z.array(StableIdSchema),
    roleLabelChanges: z.array(
      z.strictObject({
        characterId: StableIdSchema,
        beforeRoleLabel: z.string(),
        afterRoleLabel: z.string(),
      }),
    ),
    canWriteSourceOfTruth: z.literal(false),
  }).nullable(),
});
export type CharacterGroupBatchPlanEntry = z.infer<typeof CharacterGroupBatchPlanEntrySchema>;

export const CharacterGroupKindSummarySchema = z.strictObject({
  kind: CharacterGroupKindSchema,
  label: z.string().min(1),
  groupCount: z.number().int().nonnegative(),
  totalMemberships: z.number().int().nonnegative(),
  distinctCharacterCount: z.number().int().nonnegative(),
  knownMemberCount: z.number().int().nonnegative(),
  unknownMemberIds: z.array(StableIdSchema),
  statistics: z.array(CharacterGroupStatisticsSchema),
});
export type CharacterGroupKindSummary = z.infer<typeof CharacterGroupKindSummarySchema>;

export const CharacterGroupEnsembleSummarySchema = z.strictObject({
  groupCount: z.number().int().nonnegative(),
  distinctCharacterCount: z.number().int().nonnegative(),
  overlappingCharacterIds: z.array(StableIdSchema),
  kindSummaries: z.array(CharacterGroupKindSummarySchema),
  statisticsByGroupId: z.record(z.string(), CharacterGroupStatisticsSchema),
});
export type CharacterGroupEnsembleSummary = z.infer<typeof CharacterGroupEnsembleSummarySchema>;

export const CHARACTER_GROUP_KIND_ORDER: readonly CharacterGroupKind[] = [
  "faction",
  "family",
  "team",
  "other",
];

export function createCharacterGroupDraftPlan(
  draft: CharacterGroupDraft,
  options: { readonly groupId: string; readonly currentVersion?: number },
): { ok: true; group: CharacterGroup } | { ok: false; issues: string[] } {
  const parsedDraft = CharacterGroupDraftSchema.safeParse(draft);
  const issues = parsedDraft.success ? [] : parsedDraft.error.issues.map((issue) => issue.message);
  if (!StableIdSchema.safeParse(options.groupId).success) {
    issues.push("分组 ID 须为 UUIDv7");
  }
  if (issues.length > 0 || !parsedDraft.success) {
    return { ok: false, issues };
  }
  const uniqueMemberIds = [...new Set(parsedDraft.data.memberIds)];
  const members: CharacterGroupMember[] = uniqueMemberIds.map((characterId) => ({
    characterId,
    roleLabel: parsedDraft.data.roleLabelsByCharacterId[characterId] ?? "",
    joinedAtNarrativeOrder: parsedDraft.data.joinedAtNarrativeOrderByCharacterId[characterId] ?? null,
  }));
  const parsedGroup = CharacterGroupSchema.safeParse({
    groupId: options.groupId,
    name: parsedDraft.data.name,
    kind: parsedDraft.data.kind,
    summary: parsedDraft.data.summary,
    sharedSettings: parsedDraft.data.sharedSettings,
    members,
    version: options.currentVersion ?? parsedDraft.data.version,
  });
  return parsedGroup.success
    ? { ok: true, group: parsedGroup.data }
    : { ok: false, issues: parsedGroup.error.issues.map((issue) => issue.message) };
}

export function planGroupMembershipChanges(
  group: CharacterGroup,
  nextMemberIds: readonly string[],
  options: { readonly roleLabelsByCharacterId?: Readonly<Record<string, string>> } = {},
): { ok: true; plan: CharacterGroupMembershipPlan } | { ok: false; issues: string[] } {
  const parsedGroup = CharacterGroupSchema.parse(group);
  const parsedNext = z.array(StableIdSchema).safeParse([...nextMemberIds]);
  if (!parsedNext.success) {
    return { ok: false, issues: parsedNext.error.issues.map((issue) => issue.message) };
  }
  const uniqueNextIds = [...new Set(parsedNext.data)];
  const beforeById = new Map(parsedGroup.members.map((member) => [member.characterId, member]));
  const afterIds = new Set(uniqueNextIds);
  const roleLabels = options.roleLabelsByCharacterId ?? {};
  const changes: CharacterGroupMembershipChange[] = [];

  for (const member of parsedGroup.members) {
    if (!afterIds.has(member.characterId)) {
      changes.push({
        characterId: member.characterId,
        beforeRoleLabel: member.roleLabel,
        afterRoleLabel: null,
        action: "removed",
      });
    }
  }
  for (const characterId of uniqueNextIds) {
    const before = beforeById.get(characterId);
    const afterRoleLabel = roleLabels[characterId] ?? before?.roleLabel ?? "";
    if (before === undefined) {
      changes.push({
        characterId,
        beforeRoleLabel: null,
        afterRoleLabel,
        action: "added",
      });
      continue;
    }
    if (before.roleLabel !== afterRoleLabel) {
      changes.push({
        characterId,
        beforeRoleLabel: before.roleLabel,
        afterRoleLabel,
        action: "role-changed",
      });
    }
  }

  return {
    ok: true,
    plan: CharacterGroupMembershipPlanSchema.parse({
      kind: "group-membership-plan",
      groupId: parsedGroup.groupId,
      groupName: parsedGroup.name,
      groupKind: parsedGroup.kind,
      beforeVersion: parsedGroup.version,
      afterVersion: parsedGroup.version + 1,
      beforeMemberIds: parsedGroup.members.map((member) => member.characterId),
      afterMemberIds: uniqueNextIds,
      changes,
      canWriteSourceOfTruth: false,
    }),
  };
}

export function planCharacterGroupBatchSettingsBatch(
  groups: readonly CharacterGroup[],
  requests: readonly CharacterGroupBatchPlanRequest[],
): CharacterGroupBatchPlanEntry[] {
  const groupById = new Map(groups.map((group) => [group.groupId, group]));
  return requests.map((request) => {
    const group = groupById.get(request.groupId);
    if (group === undefined) {
      return CharacterGroupBatchPlanEntrySchema.parse({
        groupId: request.groupId,
        groupName: "未知分组",
        ok: false,
        reason: "目标分组不存在",
        plan: null,
      });
    }
    const patch: CharacterGroupSettingsPatch = {
      groupId: request.groupId,
      settings: request.settings,
      memberRoleLabels: request.memberRoleLabels,
    };
    const result = planCharacterGroupBatchSettings(group, patch);
    return CharacterGroupBatchPlanEntrySchema.parse({
      groupId: group.groupId,
      groupName: group.name,
      ok: result.ok,
      reason: result.reason,
      plan: result.plan,
    });
  });
}

export function computeCharacterGroupEnsembleSummary(
  groups: readonly CharacterGroup[],
  cards: readonly CharacterCard[],
): CharacterGroupEnsembleSummary {
  const parsedGroups = groups.map((group) => CharacterGroupSchema.parse(group));
  const knownCardIds = new Set(cards.map((card) => card.id));
  const statisticsByGroupId: Record<string, ReturnType<typeof computeCharacterGroupStatistics>> = {};
  const membershipCountByCharacterId = new Map<string, number>();
  const membersByKind = new Map<CharacterGroupKind, Set<string>>();
  const totalMembershipsByKind = new Map<CharacterGroupKind, number>();

  for (const group of parsedGroups) {
    const statistics = computeCharacterGroupStatistics(group, cards);
    statisticsByGroupId[group.groupId] = statistics;
    const kindMembers = membersByKind.get(group.kind) ?? new Set<string>();
    totalMembershipsByKind.set(group.kind, (totalMembershipsByKind.get(group.kind) ?? 0) + group.members.length);
    for (const member of group.members) {
      kindMembers.add(member.characterId);
      membershipCountByCharacterId.set(
        member.characterId,
        (membershipCountByCharacterId.get(member.characterId) ?? 0) + 1,
      );
    }
    membersByKind.set(group.kind, kindMembers);
  }

  const kindSummaries: CharacterGroupKindSummary[] = CHARACTER_GROUP_KIND_ORDER
    .filter((kind) => parsedGroups.some((group) => group.kind === kind))
    .map((kind) => {
      const kindStatistics = parsedGroups
        .filter((group) => group.kind === kind)
        .map((group) => statisticsByGroupId[group.groupId]);
      const memberIds = membersByKind.get(kind) ?? new Set<string>();
      const unknownMemberIds = [...memberIds].filter((characterId) => !knownCardIds.has(characterId));
      return CharacterGroupKindSummarySchema.parse({
        kind,
        label: CHARACTER_GROUP_KIND_LABELS[kind],
        groupCount: kindStatistics.length,
        totalMemberships: totalMembershipsByKind.get(kind) ?? 0,
        distinctCharacterCount: memberIds.size,
        knownMemberCount: memberIds.size - unknownMemberIds.length,
        unknownMemberIds,
        statistics: kindStatistics,
      });
    });

  return CharacterGroupEnsembleSummarySchema.parse({
    groupCount: parsedGroups.length,
    distinctCharacterCount: membershipCountByCharacterId.size,
    overlappingCharacterIds: [...membershipCountByCharacterId.entries()]
      .filter(([, count]) => count > 1)
      .map(([characterId]) => characterId),
    kindSummaries,
    statisticsByGroupId,
  });
}

export function listGroupsForCharacter(
  characterId: string,
  groups: readonly CharacterGroup[],
  cards: readonly CharacterCard[],
): CharacterGroup[] {
  const card = cards.find((candidate) => candidate.id === characterId);
  if (card === undefined) {
    return groups.filter((group) => group.members.some((member) => member.characterId === characterId));
  }
  return listCardGroups(card, groups);
}
