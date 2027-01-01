import { z } from "zod";
import { StoryTimeKeySchema } from "../storytime/story-time-key";
import { NodeStatusSchema, StructureNodeSchema } from "../workspace/project-model";
import type { StructureNode, StoryTimeReference } from "../workspace/project-model";
import { ActBlueprintSchema, SceneCardSchema } from "./scene-card";
import type { ActBlueprint, SceneCard } from "./scene-card";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const OutlineDraftStepIdSchema = z.enum([
  "synopsis",
  "acts",
  "scene-cards",
  "detail-outline",
]);
export type OutlineDraftStepId = z.infer<typeof OutlineDraftStepIdSchema>;

/** 四步确认文本由调用方传入；这里只解析为预览计划，不读写任何文件或数据库。 */
export const OutlineConfirmedDraftsSchema = z.strictObject({
  synopsis: z.string().optional(),
  acts: z.string().optional(),
  "scene-cards": z.string().optional(),
  "detail-outline": z.string().optional(),
});
export type OutlineConfirmedDrafts = z.infer<typeof OutlineConfirmedDraftsSchema>;

export const OutlineDraftHeadingSchema = z.strictObject({
  title: NonEmptyTextSchema,
  body: z.string().prefault(""),
  fields: z.record(z.string().min(1), z.string()).prefault({}),
});
export type OutlineDraftHeading = z.infer<typeof OutlineDraftHeadingSchema>;

export const OutlineGenerationPlanSchema = z.strictObject({
  planId: StableIdSchema,
  confirmedStepIds: z.array(OutlineDraftStepIdSchema),
  actBlueprints: z.array(ActBlueprintSchema),
  structureNodes: z.array(StructureNodeSchema),
  sceneCards: z.array(SceneCardSchema),
  warnings: z.array(z.string()),
  canCommit: z.boolean(),
  appliedToSourceOfTruth: z.literal(false),
});
export type OutlineGenerationPlan = z.infer<typeof OutlineGenerationPlanSchema>;

export interface OutlineGenerationPlanInput {
  readonly planId: string;
  readonly confirmedDrafts: OutlineConfirmedDrafts;
  readonly provideId: (hint: string) => string;
  readonly parentNodeId?: string | null;
  readonly startingNarrativeOrder?: number;
  readonly sceneFileExtension?: ".md" | ".fountain";
}

export interface OutlineGenerationParseResult {
  ok: true;
  plan: OutlineGenerationPlan;
}

const FIELD_LABELS: Readonly<Record<string, string>> = {
  视点: "viewpointCharacterId",
  视点人物: "viewpointCharacterId",
  故事时间: "storyTime",
  地点: "location",
  在场角色: "presentCharacterIds",
  目标: "goal",
  冲突: "conflict",
  转折: "turningPoint",
  摘要: "summary",
  张力: "tension",
  情绪基调: "emotionalTone",
  衔接: "transition",
  钩子: "hook",
  状态: "status",
  卷幕: "parentActTitle",
  核心冲突: "coreConflict",
  高潮: "climax",
  字数目标: "targetWordCount",
  分段摘要: "segmentSummary",
};

/** 支持「标题：正文」与「字段：值」两种中文行，按空行分块。 */
export function parseOutlineDraftHeadings(text: string): OutlineDraftHeading[] {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  return blocks.map((block) => {
    const lines = block.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
    const firstLine = lines[0] ?? "";
    const titleSeparator = firstLine.search(/[：:]/);
    const title =
      titleSeparator > 0
        ? firstLine.slice(0, titleSeparator).trim()
        : firstLine.replace(/^#+\s*/, "").trim();
    const firstBody = titleSeparator > 0 ? firstLine.slice(titleSeparator + 1).trim() : "";
    const fields: Record<string, string> = {};
    const bodyLines: string[] = [];
    if (firstBody !== "") {
      bodyLines.push(firstBody);
    }
    for (const line of lines.slice(1)) {
      const separator = line.search(/[：:]/);
      const label = separator > 0 ? line.slice(0, separator).trim() : "";
      const fieldKey = FIELD_LABELS[label];
      if (fieldKey !== undefined && separator > 0) {
        fields[fieldKey] = line.slice(separator + 1).trim();
      } else {
        bodyLines.push(line);
      }
    }
    return { title, body: bodyLines.join("\n"), fields };
  });
}

function createIdProvider(provideId: (hint: string) => string): (hint: string) => string {
  const usedIds = new Set<string>();
  return (hint: string): string => {
    const candidate = provideId(hint);
    if (!StableIdSchema.safeParse(candidate).success) {
      throw new Error(`大纲计划需要 UUIDv7 稳定 ID：${hint}`);
    }
    if (usedIds.has(candidate)) {
      throw new Error(`大纲计划内稳定 ID 重复：${hint}`);
    }
    usedIds.add(candidate);
    return candidate;
  };
}

function toStoryTimeReference(rawValue: string | undefined): StoryTimeReference | null {
  if (rawValue === undefined || rawValue.trim() === "") {
    return null;
  }
  const trimmed = rawValue.trim();
  if (StableIdSchema.safeParse(trimmed).success) {
    return trimmed;
  }
  const tickMatch = /^(\d+)(?:[-–~至](\d+))?$/.exec(trimmed);
  if (tickMatch !== null) {
    const startTick = Number(tickMatch[1]);
    const endTick = tickMatch[2] === undefined ? startTick : Number(tickMatch[2]);
    const parsed = StoryTimeKeySchema.safeParse({
      precision: "day",
      startTick,
      endTick,
    });
    if (parsed.success) {
      return parsed.data;
    }
  }
  return null;
}

function parseTension(rawValue: string | undefined): number {
  const parsed = Number(rawValue);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : 3;
}

function parseWordCount(rawValue: string | undefined): number {
  const parsed = Number(rawValue);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function parseStatus(rawValue: string | undefined): StructureNode["status"] {
  if (rawValue === undefined) {
    return "concept";
  }
  const parsed = NodeStatusSchema.safeParse(rawValue.trim());
  return parsed.success ? parsed.data : "concept";
}

/**
 * 四步确认文本转为可预览计划；父指针与叙事顺序在计划内确定，
 * appliedToSourceOfTruth 恒为 false，调用方确认后才可另行落盘。
 */
export function buildOutlineGenerationPlan(
  input: OutlineGenerationPlanInput,
): OutlineGenerationParseResult {
  const drafts = OutlineConfirmedDraftsSchema.parse(input.confirmedDrafts);
  const provideId = createIdProvider(input.provideId);
  const warnings: string[] = [];
  const confirmedStepIds = OutlineDraftStepIdSchema.options.filter(
    (stepId) => drafts[stepId] !== undefined && drafts[stepId]!.trim() !== "",
  );
  const extension = input.sceneFileExtension ?? ".md";
  let narrativeOrder = input.startingNarrativeOrder ?? 1;
  const rootParentId = input.parentNodeId ?? null;

  const actBlueprints: ActBlueprint[] = [];
  const structureNodes: StructureNode[] = [];
  const sceneCards: SceneCard[] = [];
  const actNodeIdByTitle = new Map<string, string>();

  const actHeadings = parseOutlineDraftHeadings(drafts.acts ?? "");
  for (const heading of actHeadings) {
    const nodeId = provideId(`act:${heading.title}`);
    actNodeIdByTitle.set(heading.title, nodeId);
    structureNodes.push({
      nodeId,
      parentNodeId: rootParentId,
      levelKind: "act",
      displayTitle: heading.title,
      summary: heading.fields.summary ?? heading.body,
      status: "concept",
      narrativeOrder,
      storyTimeKey: null,
      tags: [],
      sceneFileRelativePath: null,
    });
    narrativeOrder += 1;
    actBlueprints.push(
      ActBlueprintSchema.parse({
        blueprintId: provideId(`blueprint:${heading.title}`),
        nodeId,
        coreConflict: heading.fields.coreConflict ?? heading.body,
        startNodeId: null,
        endNodeId: null,
        climaxNodeId: heading.fields.climax ? provideId(`climax:${heading.title}`) : null,
        targetWordCount: parseWordCount(heading.fields.targetWordCount),
        segmentSummary: heading.fields.segmentSummary ?? "",
      }),
    );
  }

  const sceneHeadings = parseOutlineDraftHeadings(drafts["scene-cards"] ?? "");
  for (const heading of sceneHeadings) {
    const parentActTitle = heading.fields.parentActTitle;
    const parentNodeId =
      parentActTitle !== undefined
        ? (actNodeIdByTitle.get(parentActTitle) ?? null)
        : (actNodeIdByTitle.size === 1 ? [...actNodeIdByTitle.values()][0] : rootParentId);
    if (parentActTitle !== undefined && parentNodeId === null) {
      warnings.push(`场景「${heading.title}」引用的卷幕「${parentActTitle}」未在卷幕草稿中确认`);
    }
    const nodeId = provideId(`scene:${heading.title}`);
    const storyTimeKey = toStoryTimeReference(heading.fields.storyTime);
    if (heading.fields.storyTime !== undefined && storyTimeKey === null) {
      warnings.push(`场景「${heading.title}」的故事时间无法解析为故事时间键或键 ID`);
    }
    const status = parseStatus(heading.fields.status);
    const scenePath = `scenes/${heading.title}${extension}`;
    structureNodes.push({
      nodeId,
      parentNodeId,
      levelKind: "scene",
      displayTitle: heading.title,
      summary: heading.fields.summary ?? heading.body,
      status,
      narrativeOrder,
      storyTimeKey,
      tags: [],
      sceneFileRelativePath: scenePath,
    });
    narrativeOrder += 1;
    sceneCards.push(
      SceneCardSchema.parse({
        cardId: provideId(`card:${heading.title}`),
        nodeId,
        viewpointCharacterId: null,
        storyTime: storyTimeKey,
        location: heading.fields.location ?? "",
        presentCharacterIds: [],
        goal: heading.fields.goal ?? "",
        conflict: heading.fields.conflict ?? "",
        turningPoint: heading.fields.turningPoint ?? "",
        summary: heading.fields.summary ?? heading.body,
        tension: parseTension(heading.fields.tension),
        emotionalTone: heading.fields.emotionalTone ?? "",
        transition: heading.fields.transition ?? "",
        hook: heading.fields.hook ?? "",
        status,
      }),
    );
  }

  if (drafts["detail-outline"] !== undefined && drafts["detail-outline"]!.trim() !== "" && sceneCards.length === 0) {
    warnings.push("细纲/首段草稿已确认，但缺少场景卡草稿，未生成正文单元");
  }
  if (drafts.synopsis !== undefined && drafts.synopsis!.trim() !== "" && actBlueprints.length === 0) {
    warnings.push("梗概草稿已确认，但缺少卷幕草稿，未生成结构节点");
  }

  return {
    ok: true,
    plan: OutlineGenerationPlanSchema.parse({
      planId: input.planId,
      confirmedStepIds,
      actBlueprints,
      structureNodes,
      sceneCards,
      warnings,
      canCommit: structureNodes.length > 0 && confirmedStepIds.length > 0,
      appliedToSourceOfTruth: false,
    }),
  };
}
