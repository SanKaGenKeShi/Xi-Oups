import { z } from "zod";
import { CreationModeSchema } from "./project-model";
import type { CreationMode } from "./project-model";
import { ProjectTemplateIdSchema } from "./project-templates";
import type { ProjectTemplateId } from "./project-templates";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const NarrativePersonSchema = z.enum(["first", "third_limited", "third_omniscient", "second"]);
export type NarrativePerson = z.infer<typeof NarrativePersonSchema>;

export const ProjectLengthSchema = z.enum(["short", "medium", "long", "serial"]);
export type ProjectLength = z.infer<typeof ProjectLengthSchema>;

export const ProjectWizardInputSchema = z.strictObject({
  title: NonEmptyTextSchema,
  creationMode: CreationModeSchema,
  templateId: ProjectTemplateIdSchema.prefault("blank"),
  narrativePerson: NarrativePersonSchema.prefault("third_limited"),
  length: ProjectLengthSchema.prefault("medium"),
  language: NonEmptyTextSchema.prefault("zh-CN"),
  targetWordCount: z.number().int().nonnegative().optional(),
  defaultFormatPresetId: z.string().min(1).optional(),
  summary: z.string().optional(),
  tags: z.array(NonEmptyTextSchema).optional(),
});
export type ProjectWizardInput = z.input<typeof ProjectWizardInputSchema>;

export interface ProjectWizardDefaults {
  targetWordCount: number;
  defaultFormatPresetId: string;
  narrativePerson: NarrativePerson;
  length: ProjectLength;
  language: string;
  sceneFileExtension: string;
}

export interface ProjectWizardConfig extends ProjectWizardDefaults {
  projectId: string;
  title: string;
  creationMode: CreationMode;
  templateId: ProjectTemplateId;
  summary: string;
  tags: string[];
}

const LENGTH_TARGET_WORD_COUNTS: Record<ProjectLength, number> = {
  short: 15000,
  medium: 80000,
  long: 250000,
  serial: 600000,
};

const TEMPLATE_FORMAT_PRESET_IDS: Record<ProjectTemplateId, string | null> = {
  "three-act": "novel-default",
  "web-serial": "novel-default",
  "film-screenplay": "film-screenplay",
  "tv-series": "tv-series",
  "heros-journey": "novel-default",
  blank: null,
};

const MODE_FORMAT_PRESET_IDS: Record<CreationMode, string> = {
  novel: "novel-default",
  screenplay: "film-screenplay",
  hybrid: "novel-default",
};

export function deriveProjectWizardDefaults(
  input: ProjectWizardInput,
): ProjectWizardDefaults {
  const narrativePerson = input.narrativePerson ?? "third_limited";
  const length = input.length ?? "medium";
  const templateId = input.templateId ?? "blank";
  const defaultFormatPresetId =
    input.defaultFormatPresetId ??
    TEMPLATE_FORMAT_PRESET_IDS[templateId] ??
    MODE_FORMAT_PRESET_IDS[input.creationMode];
  return {
    targetWordCount: input.targetWordCount ?? LENGTH_TARGET_WORD_COUNTS[length],
    defaultFormatPresetId,
    narrativePerson,
    length,
    language: input.language ?? "zh-CN",
    sceneFileExtension:
      defaultFormatPresetId === "film-screenplay" || defaultFormatPresetId === "tv-series"
        ? ".fountain"
        : ".md",
  };
}

export function buildProjectWizardConfig(
  projectId: string,
  rawInput: unknown,
): { ok: true; config: ProjectWizardConfig } | { ok: false; issues: string[] } {
  if (!StableIdSchema.safeParse(projectId).success) {
    return { ok: false, issues: ["projectId 必须是 UUIDv7"] };
  }
  const parsed = ProjectWizardInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((issue) => issue.message) };
  }
  const input = parsed.data;
  return {
    ok: true,
    config: {
      projectId,
      title: input.title,
      creationMode: input.creationMode,
      templateId: input.templateId,
      summary: input.summary ?? "",
      tags: input.tags ? [...input.tags] : [],
      ...deriveProjectWizardDefaults(input),
    },
  };
}
