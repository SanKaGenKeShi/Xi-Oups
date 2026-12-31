import { z } from "zod";
import { NodeStatusSchema, StoryTimeReferenceSchema } from "../workspace/project-model";

const StableIdSchema = z.uuidv7();

export const TensionLevelSchema = z.number().int().min(1).max(5);
export type TensionLevel = z.infer<typeof TensionLevelSchema>;

export const SceneStatusSchema = NodeStatusSchema;
export type SceneStatus = z.infer<typeof SceneStatusSchema>;

export const SceneCardSchema = z.object({
  cardId: StableIdSchema,
  nodeId: StableIdSchema,
  viewpointCharacterId: StableIdSchema.nullable().prefault(null),
  storyTime: StoryTimeReferenceSchema.nullable().prefault(null),
  location: z.string().prefault(""),
  presentCharacterIds: z.array(StableIdSchema).prefault([]),
  goal: z.string().prefault(""),
  conflict: z.string().prefault(""),
  turningPoint: z.string().prefault(""),
  summary: z.string().prefault(""),
  tension: TensionLevelSchema.prefault(3),
  emotionalTone: z.string().prefault(""),
  transition: z.string().prefault(""),
  hook: z.string().prefault(""),
  status: SceneStatusSchema.prefault("concept"),
});
export type SceneCard = z.infer<typeof SceneCardSchema>;

export const SceneCardConsistencySchema = SceneCardSchema.refine(
  (card) =>
    card.viewpointCharacterId === null ||
    card.presentCharacterIds.includes(card.viewpointCharacterId),
  {
    message: "视点人物必须列在场角色中",
    path: ["viewpointCharacterId"],
  },
);

export const ActBlueprintSchema = z.object({
  blueprintId: StableIdSchema,
  nodeId: StableIdSchema,
  coreConflict: z.string().prefault(""),
  startNodeId: StableIdSchema.nullable().prefault(null),
  endNodeId: StableIdSchema.nullable().prefault(null),
  climaxNodeId: StableIdSchema.nullable().prefault(null),
  targetWordCount: z.number().int().nonnegative().prefault(0),
  segmentSummary: z.string().prefault(""),
});
export type ActBlueprint = z.infer<typeof ActBlueprintSchema>;

export const ForeshadowAnchorSchema = z.object({
  nodeId: StableIdSchema,
  narrativeOrder: z.number().int().nonnegative(),
});
export type ForeshadowAnchor = z.infer<typeof ForeshadowAnchorSchema>;
