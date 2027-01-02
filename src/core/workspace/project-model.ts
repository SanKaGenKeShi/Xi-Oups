import { z } from "zod";
import { NarrativeOrderSchema, StoryTimeKeySchema } from "../storytime";
import type { StoryTimeKey } from "../storytime";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export type StoryTimeReference = StoryTimeKey | string;

export const StoryTimeReferenceSchema: z.ZodType<StoryTimeReference> = z.union([
  StoryTimeKeySchema,
  StableIdSchema,
]);

export const CreationModeSchema = z.enum(["novel", "screenplay", "hybrid"]);
export type CreationMode = z.infer<typeof CreationModeSchema>;

export const ProjectMetadataSchema = z.object({
  projectId: StableIdSchema,
  title: NonEmptyTextSchema,
  creationMode: CreationModeSchema,
  defaultFormatPresetId: NonEmptyTextSchema,
  targetWordCount: z.number().int().nonnegative().prefault(0),
  language: NonEmptyTextSchema.prefault("zh-CN"),
  summary: z.string().prefault(""),
  tags: z.array(NonEmptyTextSchema).prefault([]),
});
export type ProjectMetadata = z.infer<typeof ProjectMetadataSchema>;

export const NodeStatusSchema = z.enum([
  "concept",
  "draft",
  "first_draft_complete",
  "revising",
  "needs_patch",
  "finalized",
  "discarded",
]);
export type NodeStatus = z.infer<typeof NodeStatusSchema>;

export const StructureLevelKindSchema = z.enum(["act", "sequence", "scene", "branch"]);
export type StructureLevelKind = z.infer<typeof StructureLevelKindSchema>;

export const StructureNodeSchema = z.object({
  nodeId: StableIdSchema,
  parentNodeId: StableIdSchema.nullable().prefault(null),
  levelKind: StructureLevelKindSchema,
  displayTitle: NonEmptyTextSchema,
  summary: z.string().prefault(""),
  status: NodeStatusSchema.prefault("concept"),
  narrativeOrder: NarrativeOrderSchema,
  storyTimeKey: StoryTimeReferenceSchema.nullable().prefault(null),
  tags: z.array(NonEmptyTextSchema).prefault([]),
  sceneFileRelativePath: z.string().nullable().prefault(null),
  formatPresetId: z.string().nullable().optional(),
  writingMode: z.enum(["prose", "screenplay"]).nullable().optional(),
  wordCount: z.number().int().nonnegative().optional(),
});
export type StructureNode = z.infer<typeof StructureNodeSchema>;

export function isInlineStoryTimeKey(
  storyTime: StoryTimeReference | null,
): storyTime is StoryTimeKey {
  return storyTime !== null && typeof storyTime !== "string";
}
