import {
  findCrossLocationAliasConflicts,
  findLocationDraftAliasConflicts,
  parseLocationCardDraft,
  type CrossLocationAliasConflict,
  type ExistingLocationAlias,
  type LocationAliasConflict,
  type LocationCardDraft,
} from "../../core/world/location-card-drafts";
import type { LocationAccessibilityLevel, LocationCard, LocationType } from "../../core/world/location-card";
import {
  buildScrapbookEntry,
  buildScrapbookHotkeyCapturePlan,
  buildScrapbookInsertText,
  buildScrapbookSceneWritePlan,
  normalizeScrapbookCaptureDraft,
  parseScrapbookTags,
  type ScrapbookCaptureNormalization,
  type ScrapbookCaptureWritePlan,
  type ScrapbookEntry,
  type ScrapbookHotkeyCapturePlan,
  type ScrapbookInsertText,
} from "../../core/world/scrapbook-capture";

export interface LocationDraftFormFields {
  readonly canonicalName: string;
  readonly aliases: string;
  readonly locationType: LocationType;
  readonly geography: string;
  readonly appearance: string;
  readonly moodWords: string;
  readonly socialRules: string;
  readonly accessibilityLevel: LocationAccessibilityLevel;
  readonly accessibilityConditions: string;
  readonly accessibilityRoutes: string;
  readonly freeNotes: string;
}

export function parseListField(text: string): string[] {
  return text
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function formatListField(items: readonly string[]): string {
  return items.join("、");
}

export function locationDraftToFormFields(draft: LocationCardDraft): LocationDraftFormFields {
  return {
    canonicalName: draft.canonicalName,
    aliases: formatListField(draft.aliases),
    locationType: draft.locationType,
    geography: draft.geography,
    appearance: draft.appearance,
    moodWords: formatListField(draft.moodWords),
    socialRules: formatListField(draft.socialRules),
    accessibilityLevel: draft.accessibilityLevel,
    accessibilityConditions: draft.accessibilityConditions,
    accessibilityRoutes: formatListField(draft.accessibilityRoutes),
    freeNotes: draft.freeNotes,
  };
}

export function formFieldsToLocationDraft(
  fields: LocationDraftFormFields,
  base: LocationCardDraft,
): LocationCardDraft {
  return {
    ...base,
    canonicalName: fields.canonicalName.trim(),
    aliases: parseListField(fields.aliases),
    locationType: fields.locationType,
    geography: fields.geography.trim(),
    appearance: fields.appearance.trim(),
    moodWords: parseListField(fields.moodWords),
    socialRules: parseListField(fields.socialRules),
    accessibilityLevel: fields.accessibilityLevel,
    accessibilityConditions: fields.accessibilityConditions.trim(),
    accessibilityRoutes: parseListField(fields.accessibilityRoutes),
    freeNotes: fields.freeNotes.trim(),
  };
}

export interface LocationDraftValidation {
  readonly draft: LocationCardDraft;
  readonly localConflicts: readonly LocationAliasConflict[];
  readonly crossConflicts: readonly CrossLocationAliasConflict[];
  readonly issues: readonly string[];
}

export function validateLocationDraftForm(
  fields: LocationDraftFormFields,
  base: LocationCardDraft,
  existingLocations: readonly ExistingLocationAlias[],
  options: { readonly locationId: string; readonly version?: number },
): LocationDraftValidation {
  const draft = formFieldsToLocationDraft(fields, base);
  const localConflicts = findLocationDraftAliasConflicts(draft);
  const crossConflicts = findCrossLocationAliasConflicts(draft, existingLocations);
  const result = parseLocationCardDraft(draft, options);
  return {
    draft,
    localConflicts,
    crossConflicts,
    issues: result.ok
      ? crossConflicts.map((conflict) => conflict.reason)
      : result.issues,
  };
}

export interface ScrapbookCaptureForm {
  readonly text: string;
  readonly tags: string;
  readonly sourceSceneId: string | null;
  readonly sourceScenePath: string | null;
}

export interface ScrapbookCaptureResult {
  readonly normalization: ScrapbookCaptureNormalization;
  readonly entry: ScrapbookEntry | null;
  readonly issues: readonly string[];
}

export function buildScrapbookCaptureFromForm(
  form: ScrapbookCaptureForm,
  options: { readonly entryId: string; readonly createdAt?: string },
): ScrapbookCaptureResult {
  const normalized = normalizeScrapbookCaptureDraft(
    {
      text: form.text,
      tags: parseScrapbookTags(form.tags),
      sourceSceneId: form.sourceSceneId,
      sourceScenePath: form.sourceScenePath,
    },
    options.createdAt,
  );
  const built = buildScrapbookEntry(normalized, options);
  return {
    normalization: normalized,
    entry: built.ok ? built.entry : null,
    issues: built.ok ? [] : built.issues,
  };
}

export function buildScrapbookDragInsertText(
  entry: Pick<ScrapbookEntry, "text"> | string,
  delimiter?: string,
): ScrapbookInsertText {
  return buildScrapbookInsertText(entry, delimiter === undefined ? {} : { delimiter });
}

export interface ScrapbookHotkeyFormInput {
  readonly text: string;
  readonly tags: string;
  readonly sourceSceneId: string | null;
  readonly sourceScenePath: string | null;
}

export function buildScrapbookHotkeyCaptureFromForm(
  form: ScrapbookHotkeyFormInput,
  options: { readonly entryId: string; readonly createdAt?: string },
): { ok: true; plan: ScrapbookHotkeyCapturePlan } | { ok: false; issues: string[] } {
  return buildScrapbookHotkeyCapturePlan(
    {
      text: form.text,
      tags: parseScrapbookTags(form.tags),
      sourceSceneId: form.sourceSceneId,
      sourceScenePath: form.sourceScenePath,
    },
    options,
  );
}

export function buildScrapbookDragWritePlan(
  entry: ScrapbookEntry,
  options: {
    readonly sceneRelativePath: string;
    readonly sceneText: string;
    readonly utf16InsertOffset: number;
    readonly delimiter?: string;
  },
): { ok: true; plan: ScrapbookCaptureWritePlan } | { ok: false; issues: string[] } {
  return buildScrapbookSceneWritePlan(entry, options);
}

export function locationCardToExistingAlias(card: LocationCard): ExistingLocationAlias {
  return {
    locationId: card.locationId,
    canonicalName: card.canonicalName,
    aliases: card.aliases,
  };
}
