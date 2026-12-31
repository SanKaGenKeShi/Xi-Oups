import { z } from "zod";
import {
  LocationAccessibilityLevelSchema,
  LocationCardSchema,
  LocationTypeSchema,
  type LocationCard,
  type LocationType,
} from "./location-card";

const NonEmptyTextSchema = z.string().trim().min(1);

export const LocationCardDraftSchema = z.strictObject({
  canonicalName: NonEmptyTextSchema,
  aliases: z.array(NonEmptyTextSchema).prefault([]),
  locationType: LocationTypeSchema.prefault("other"),
  geography: z.string().prefault(""),
  appearance: z.string().prefault(""),
  moodWords: z.array(NonEmptyTextSchema).prefault([]),
  socialRules: z.array(NonEmptyTextSchema).prefault([]),
  accessibilityLevel: LocationAccessibilityLevelSchema.prefault("open"),
  accessibilityConditions: z.string().prefault(""),
  accessibilityRoutes: z.array(NonEmptyTextSchema).prefault([]),
  freeNotes: z.string().prefault(""),
  appearanceSceneIds: z.array(z.uuidv7()).prefault([]),
  relatedCharacterIds: z.array(z.uuidv7()).prefault([]),
});
export type LocationCardDraft = z.infer<typeof LocationCardDraftSchema>;

export interface LocationAliasConflict {
  readonly alias: string;
  readonly conflictsWithCanonicalName: boolean;
  readonly duplicateAlias: boolean;
  readonly reason: string;
}

export interface ExistingLocationAlias {
  readonly locationId: string;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
}

export interface CrossLocationAliasConflict {
  readonly alias: string;
  readonly conflictingLocationIds: readonly string[];
  readonly reason: string;
}

export function defaultLocationDraft(
  canonicalName: string,
  locationType: LocationType = "other",
  sceneId: string | null = null,
): LocationCardDraft {
  const parsed = LocationCardDraftSchema.safeParse({
    canonicalName,
    locationType,
    appearanceSceneIds: sceneId === null ? [] : [sceneId],
  });
  return parsed.success ? parsed.data : { ...LocationCardDraftSchema.parse({ canonicalName: "未命名地点" }), canonicalName: canonicalName.trim() };
}

export function findCrossLocationAliasConflicts(
  draft: LocationCardDraft,
  existingLocations: readonly ExistingLocationAlias[],
): CrossLocationAliasConflict[] {
  const candidateNames = new Set<string>([draft.canonicalName, ...draft.aliases]);
  const conflicts: CrossLocationAliasConflict[] = [];
  for (const location of existingLocations) {
    const matchedNames = [location.canonicalName, ...location.aliases].filter((name) =>
      candidateNames.has(name),
    );
    if (matchedNames.length > 0) {
      conflicts.push({
        alias: matchedNames.join("、"),
        conflictingLocationIds: [location.locationId],
        reason: "与其他地点卡的规范名或别名重复",
      });
    }
  }
  return conflicts;
}

export function findLocationDraftAliasConflicts(draft: LocationCardDraft): LocationAliasConflict[] {
  const conflicts: LocationAliasConflict[] = [];
  const seenAliases = new Set<string>();
  for (const alias of draft.aliases) {
    const conflictsWithCanonicalName = alias === draft.canonicalName;
    const duplicateAlias = seenAliases.has(alias);
    if (conflictsWithCanonicalName || duplicateAlias) {
      conflicts.push({
        alias,
        conflictsWithCanonicalName,
        duplicateAlias,
        reason: conflictsWithCanonicalName ? "别名与规范名重复" : "同一地点卡的别名重复",
      });
    }
    seenAliases.add(alias);
  }
  return conflicts;
}

export function parseLocationCardDraft(
  rawDraft: unknown,
  options: {
    readonly locationId: string;
    readonly version?: number;
    readonly existingAliases?: readonly string[];
  },
): { ok: true; card: LocationCard } | { ok: false; issues: string[] } {
  const parsedDraft = LocationCardDraftSchema.safeParse(rawDraft);
  if (!parsedDraft.success) {
    return { ok: false, issues: parsedDraft.error.issues.map((issue) => issue.message) };
  }
  const draft = parsedDraft.data;
  const conflicts = findLocationDraftAliasConflicts(draft);
  if (conflicts.length > 0) {
    return { ok: false, issues: conflicts.map((conflict) => conflict.reason) };
  }
  const parsedCard = LocationCardSchema.safeParse({
    locationId: options.locationId,
    version: options.version ?? 1,
    canonicalName: draft.canonicalName,
    aliases: draft.aliases,
    locationType: draft.locationType,
    geography: draft.geography,
    appearance: draft.appearance,
    sensoryDetails: {},
    moodWords: draft.moodWords,
    socialRules: draft.socialRules,
    accessibility: {
      level: draft.accessibilityLevel,
      conditions: draft.accessibilityConditions,
      routes: draft.accessibilityRoutes,
    },
    relatedCharacterIds: draft.relatedCharacterIds,
    appearanceSceneIds: draft.appearanceSceneIds,
    freeNotes: draft.freeNotes,
  });
  if (!parsedCard.success) {
    return { ok: false, issues: parsedCard.error.issues.map((issue) => issue.message) };
  }
  return { ok: true, card: parsedCard.data };
}
