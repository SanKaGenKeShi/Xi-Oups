import { z } from "zod";
import type { CharacterCard, CharacterImportance } from "./character-card";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const CharacterGroupKindSchema = z.enum(["faction", "family", "team", "other"]);
export type CharacterGroupKind = z.infer<typeof CharacterGroupKindSchema>;

export const CHARACTER_GROUP_KIND_LABELS: Readonly<Record<CharacterGroupKind, string>> = {
  faction: "阵营",
  family: "家族",
  team: "团队",
  other: "其他",
};

export const CharacterGroupMemberSchema = z.strictObject({
  characterId: StableIdSchema,
  roleLabel: z.string().default(""),
  joinedAtNarrativeOrder: z.number().int().nonnegative().nullable().default(null),
});
export type CharacterGroupMember = z.infer<typeof CharacterGroupMemberSchema>;

export const CharacterGroupSchema = z.strictObject({
  groupId: StableIdSchema,
  name: NonEmptyTextSchema,
  kind: CharacterGroupKindSchema,
  summary: z.string().default(""),
  sharedSettings: z.record(z.string(), z.string()).default({}),
  members: z.array(CharacterGroupMemberSchema).default([]),
  version: z.number().int().positive().default(1),
});
export type CharacterGroup = z.infer<typeof CharacterGroupSchema>;

export const CharacterGroupSettingsPatchSchema = z.strictObject({
  groupId: StableIdSchema,
  settings: z.record(z.string(), z.string()),
  memberRoleLabels: z.record(z.string(), z.string()).default({}),
});
export type CharacterGroupSettingsPatch = z.input<typeof CharacterGroupSettingsPatchSchema>;

export const CharacterGroupBatchSettingPlanSchema = z.strictObject({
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
});
export type CharacterGroupBatchSettingPlan = z.infer<
  typeof CharacterGroupBatchSettingPlanSchema
>;

export const CharacterGroupStatisticsSchema = z.strictObject({
  groupId: StableIdSchema,
  groupName: z.string().min(1),
  kind: CharacterGroupKindSchema,
  memberCount: z.number().int().nonnegative(),
  knownMemberCount: z.number().int().nonnegative(),
  unknownMemberIds: z.array(StableIdSchema),
  importanceCounts: z.record(z.string(), z.number().int().nonnegative()),
  averageVoiceSampleCount: z.number().nonnegative(),
  settingCount: z.number().int().nonnegative(),
});
export type CharacterGroupStatistics = z.infer<typeof CharacterGroupStatisticsSchema>;

export const CharacterGroupPlanResultSchema = z.strictObject({
  ok: z.boolean(),
  plan: CharacterGroupBatchSettingPlanSchema.nullable(),
  reason: z.string().default(""),
});
export type CharacterGroupPlanResult = z.infer<typeof CharacterGroupPlanResultSchema>;

function memberRoleLabels(
  group: CharacterGroup,
  patch: CharacterGroupSettingsPatch,
): { readonly changed: { characterId: string; beforeRoleLabel: string; afterRoleLabel: string }[]; readonly missingMemberIds: string[] } {
  const changed: { characterId: string; beforeRoleLabel: string; afterRoleLabel: string }[] = [];
  const missingMemberIds: string[] = [];
  for (const [characterId, afterRoleLabel] of Object.entries(patch.memberRoleLabels ?? {})) {
    const member = group.members.find((entry) => entry.characterId === characterId);
    if (member === undefined) {
      missingMemberIds.push(characterId);
      continue;
    }
    if (member.roleLabel !== afterRoleLabel) {
      changed.push({
        characterId,
        beforeRoleLabel: member.roleLabel,
        afterRoleLabel,
      });
    }
  }
  return { changed, missingMemberIds };
}

/** 按组批量设定只产出待确认计划，不改动角色卡或分组真源。 */
export function planCharacterGroupBatchSettings(
  group: CharacterGroup,
  patch: CharacterGroupSettingsPatch,
): CharacterGroupPlanResult {
  const parsedGroup = CharacterGroupSchema.parse(group);
  const parsedPatch = CharacterGroupSettingsPatchSchema.parse(patch);
  if (parsedGroup.groupId !== parsedPatch.groupId) {
    return CharacterGroupPlanResultSchema.parse({
      ok: false,
      plan: null,
      reason: "批量设定补丁的分组 ID 与目标分组不一致",
    });
  }
  const { changed, missingMemberIds } = memberRoleLabels(parsedGroup, parsedPatch);
  if (missingMemberIds.length > 0) {
    return CharacterGroupPlanResultSchema.parse({
      ok: false,
      plan: null,
      reason: `成员角色 ID 不在分组内：${missingMemberIds.join("、")}`,
    });
  }
  return CharacterGroupPlanResultSchema.parse({
    ok: true,
    plan: {
      kind: "group-batch-setting-plan",
      groupId: parsedGroup.groupId,
      groupVersion: parsedGroup.version,
      settings: { ...parsedPatch.settings },
      memberIds: parsedGroup.members.map((member) => member.characterId),
      roleLabelChanges: changed,
      canWriteSourceOfTruth: false,
    },
    reason: "",
  });
}

export function computeCharacterGroupStatistics(
  group: CharacterGroup,
  cards: readonly CharacterCard[],
): CharacterGroupStatistics {
  const parsedGroup = CharacterGroupSchema.parse(group);
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const importanceCounts: Record<string, number> = {};
  let knownMemberCount = 0;
  let voiceSampleTotal = 0;
  const unknownMemberIds: string[] = [];

  for (const member of parsedGroup.members) {
    const card = cardById.get(member.characterId);
    if (card === undefined) {
      unknownMemberIds.push(member.characterId);
      continue;
    }
    knownMemberCount += 1;
    const importance: CharacterImportance = card.identityLayer.importance;
    importanceCounts[importance] = (importanceCounts[importance] ?? 0) + 1;
    voiceSampleTotal += card.voiceSampleLibrary.positiveSamples.length;
  }

  return CharacterGroupStatisticsSchema.parse({
    groupId: parsedGroup.groupId,
    groupName: parsedGroup.name,
    kind: parsedGroup.kind,
    memberCount: parsedGroup.members.length,
    knownMemberCount,
    unknownMemberIds,
    importanceCounts,
    averageVoiceSampleCount:
      knownMemberCount === 0 ? 0 : voiceSampleTotal / knownMemberCount,
    settingCount: Object.keys(parsedGroup.sharedSettings).length,
  });
}

export function listCardGroups(
  card: CharacterCard,
  groups: readonly CharacterGroup[],
): CharacterGroup[] {
  return groups.filter((group) =>
    group.members.some((member) => member.characterId === card.id),
  );
}
