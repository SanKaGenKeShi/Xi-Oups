import { z } from "zod";
import { NodeStatusSchema, StructureLevelKindSchema, StructureNodeSchema } from "./project-model";
import type { NodeStatus, StructureNode, StoryTimeReference } from "./project-model";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const ProjectTemplateIdSchema = z.enum([
  "blank",
  "three-act",
  "web-serial",
  "film-screenplay",
  "tv-series",
  "heros-journey",
]);
export type ProjectTemplateId = z.infer<typeof ProjectTemplateIdSchema>;

export const TemplateNodeSpecSchema = z.strictObject({
  specId: NonEmptyTextSchema,
  parentSpecId: z.string().nullable().prefault(null),
  levelKind: StructureLevelKindSchema,
  displayTitle: NonEmptyTextSchema,
  summary: z.string().prefault(""),
  status: NodeStatusSchema.prefault("concept"),
  sceneFileRelativePath: z.string().nullable().prefault(null),
});
export type TemplateNodeSpec = z.input<typeof TemplateNodeSpecSchema>;

export const ProjectTemplateSchema = z.strictObject({
  templateId: ProjectTemplateIdSchema,
  displayName: NonEmptyTextSchema,
  description: z.string().prefault(""),
  defaultFormatPresetId: z.string().min(1),
  defaultSceneFileExtension: z.enum([".md", ".fountain"]),
  nodes: z.array(TemplateNodeSpecSchema).min(1),
});
export type ProjectTemplate = z.output<typeof ProjectTemplateSchema>;

export const ProjectTemplateIdListSchema = z.array(ProjectTemplateIdSchema);

const THREE_ACT: z.input<typeof ProjectTemplateSchema> = {
  templateId: "three-act",
  displayName: "三幕式",
  description: "建置、对抗、结局三段推进的长篇结构",
  defaultFormatPresetId: "novel-default",
  defaultSceneFileExtension: ".md",
  nodes: [
    { specId: "act-1", parentSpecId: null, levelKind: "act", displayTitle: "第一幕·建置" },
    { specId: "act-1-seq-1", parentSpecId: "act-1", levelKind: "sequence", displayTitle: "第一章·日常与触发" },
    { specId: "act-1-scene-1", parentSpecId: "act-1-seq-1", levelKind: "scene", displayTitle: "开端场景", sceneFileRelativePath: "scenes/第一幕/第一章/开端场景.md" },
    { specId: "act-2", parentSpecId: null, levelKind: "act", displayTitle: "第二幕·对抗" },
    { specId: "act-2-seq-1", parentSpecId: "act-2", levelKind: "sequence", displayTitle: "第二章·尝试与挫败" },
    { specId: "act-2-scene-1", parentSpecId: "act-2-seq-1", levelKind: "scene", displayTitle: "转折场景", sceneFileRelativePath: "scenes/第二幕/第二章/转折场景.md" },
    { specId: "act-3", parentSpecId: null, levelKind: "act", displayTitle: "第三幕·结局" },
    { specId: "act-3-seq-1", parentSpecId: "act-3", levelKind: "sequence", displayTitle: "第三章·决战与收束" },
    { specId: "act-3-scene-1", parentSpecId: "act-3-seq-1", levelKind: "scene", displayTitle: "收束场景", sceneFileRelativePath: "scenes/第三幕/第三章/收束场景.md" },
  ],
};

const WEB_SERIAL: z.input<typeof ProjectTemplateSchema> = {
  templateId: "web-serial",
  displayName: "网文连载",
  description: "以卷与章组织持续更新的连载节奏",
  defaultFormatPresetId: "novel-default",
  defaultSceneFileExtension: ".md",
  nodes: [
    { specId: "volume-1", parentSpecId: null, levelKind: "act", displayTitle: "第一卷·起步" },
    { specId: "chapter-1", parentSpecId: "volume-1", levelKind: "sequence", displayTitle: "第 1 章·登场" },
    { specId: "chapter-1-scene-1", parentSpecId: "chapter-1", levelKind: "scene", displayTitle: "登场场景", sceneFileRelativePath: "scenes/第一卷/第1章/登场场景.md" },
    { specId: "chapter-2", parentSpecId: "volume-1", levelKind: "sequence", displayTitle: "第 2 章·首个冲突" },
    { specId: "chapter-2-scene-1", parentSpecId: "chapter-2", levelKind: "scene", displayTitle: "冲突场景", sceneFileRelativePath: "scenes/第一卷/第2章/冲突场景.md" },
    { specId: "volume-2", parentSpecId: null, levelKind: "act", displayTitle: "第二卷·升级" },
    { specId: "chapter-3", parentSpecId: "volume-2", levelKind: "sequence", displayTitle: "第 3 章·新地图" },
    { specId: "chapter-3-scene-1", parentSpecId: "chapter-3", levelKind: "scene", displayTitle: "新地图场景", sceneFileRelativePath: "scenes/第二卷/第3章/新地图场景.md" },
  ],
};

const FILM_SCREENPLAY: z.input<typeof ProjectTemplateSchema> = {
  templateId: "film-screenplay",
  displayName: "电影剧本",
  description: "幕、场次、场景三层的影视剧本结构",
  defaultFormatPresetId: "film-screenplay",
  defaultSceneFileExtension: ".fountain",
  nodes: [
    { specId: "act-1", parentSpecId: null, levelKind: "act", displayTitle: "第一幕·建置" },
    { specId: "seq-1", parentSpecId: "act-1", levelKind: "sequence", displayTitle: "场次 1·开场" },
    { specId: "scene-1", parentSpecId: "seq-1", levelKind: "scene", displayTitle: "开场场景", sceneFileRelativePath: "scenes/第一幕/场次1/开场场景.fountain" },
    { specId: "act-2", parentSpecId: null, levelKind: "act", displayTitle: "第二幕·对抗" },
    { specId: "seq-2", parentSpecId: "act-2", levelKind: "sequence", displayTitle: "场次 2·中点转折" },
    { specId: "scene-2", parentSpecId: "seq-2", levelKind: "scene", displayTitle: "中点场景", sceneFileRelativePath: "scenes/第二幕/场次2/中点场景.fountain" },
    { specId: "act-3", parentSpecId: null, levelKind: "act", displayTitle: "第三幕·解决" },
    { specId: "seq-3", parentSpecId: "act-3", levelKind: "sequence", displayTitle: "场次 3·高潮" },
    { specId: "scene-3", parentSpecId: "seq-3", levelKind: "scene", displayTitle: "高潮场景", sceneFileRelativePath: "scenes/第三幕/场次3/高潮场景.fountain" },
  ],
};

const TV_SERIES: z.input<typeof ProjectTemplateSchema> = {
  templateId: "tv-series",
  displayName: "剧集分集",
  description: "以集为单位组织幕与场次的剧集结构",
  defaultFormatPresetId: "tv-series",
  defaultSceneFileExtension: ".fountain",
  nodes: [
    { specId: "season-1", parentSpecId: null, levelKind: "act", displayTitle: "第一季" },
    { specId: "episode-1", parentSpecId: "season-1", levelKind: "sequence", displayTitle: "第 1 集" },
    { specId: "episode-1-act-1", parentSpecId: "episode-1", levelKind: "act", displayTitle: "第 1 集·上幕" },
    { specId: "episode-1-scene-1", parentSpecId: "episode-1-act-1", levelKind: "scene", displayTitle: "首场", sceneFileRelativePath: "scenes/第一季/第1集/首场.fountain" },
    { specId: "episode-2", parentSpecId: "season-1", levelKind: "sequence", displayTitle: "第 2 集" },
    { specId: "episode-2-act-1", parentSpecId: "episode-2", levelKind: "act", displayTitle: "第 2 集·上幕" },
    { specId: "episode-2-scene-1", parentSpecId: "episode-2-act-1", levelKind: "scene", displayTitle: "承接场", sceneFileRelativePath: "scenes/第一季/第2集/承接场.fountain" },
  ],
};

const HEROS_JOURNEY: z.input<typeof ProjectTemplateSchema> = {
  templateId: "heros-journey",
  displayName: "英雄之旅",
  description: "启程、试炼、归返三阶段的旅程结构",
  defaultFormatPresetId: "novel-default",
  defaultSceneFileExtension: ".md",
  nodes: [
    { specId: "departure", parentSpecId: null, levelKind: "act", displayTitle: "启程" },
    { specId: "departure-seq", parentSpecId: "departure", levelKind: "sequence", displayTitle: "召唤与拒绝" },
    { specId: "departure-scene", parentSpecId: "departure-seq", levelKind: "scene", displayTitle: "踏上旅途", sceneFileRelativePath: "scenes/启程/召唤与拒绝/踏上旅途.md" },
    { specId: "trial", parentSpecId: null, levelKind: "act", displayTitle: "试炼" },
    { specId: "trial-seq", parentSpecId: "trial", levelKind: "sequence", displayTitle: "考验与深渊" },
    { specId: "trial-scene", parentSpecId: "trial-seq", levelKind: "scene", displayTitle: "核心考验", sceneFileRelativePath: "scenes/试炼/考验与深渊/核心考验.md" },
    { specId: "return", parentSpecId: null, levelKind: "act", displayTitle: "归返" },
    { specId: "return-seq", parentSpecId: "return", levelKind: "sequence", displayTitle: "带宝归来" },
    { specId: "return-scene", parentSpecId: "return-seq", levelKind: "scene", displayTitle: "归返场景", sceneFileRelativePath: "scenes/归返/带宝归来/归返场景.md" },
  ],
};

export const BUILTIN_PROJECT_TEMPLATES: readonly ProjectTemplate[] = ProjectTemplateSchema.array().parse([
  THREE_ACT,
  WEB_SERIAL,
  FILM_SCREENPLAY,
  TV_SERIES,
  HEROS_JOURNEY,
]);

export interface GeneratedTemplateTree {
  templateId: ProjectTemplateId;
  nodes: StructureNode[];
}

export type TemplateGenerationResult =
  | { ok: true; tree: GeneratedTemplateTree }
  | { ok: false; reason: "template_not_found" | "invalid_node_id" | "duplicate_node_id" | "invalid_parent" | "cycle_detected" };

export interface TemplateNodeIdProvider {
  (specId: string): string;
}

function validateSpecTree(specs: readonly TemplateNodeSpec[]): "ok" | "duplicate_node_id" | "invalid_parent" | "cycle_detected" {
  const normalizedSpecs = TemplateNodeSpecSchema.array().parse(specs);
  const specIds = new Set(normalizedSpecs.map((spec) => spec.specId));
  if (specIds.size !== normalizedSpecs.length) {
    return "duplicate_node_id";
  }
  const parentBySpecId = new Map(normalizedSpecs.map((spec) => [spec.specId, spec.parentSpecId]));
  for (const spec of normalizedSpecs) {
    if (spec.parentSpecId !== null && !specIds.has(spec.parentSpecId)) {
      return "invalid_parent";
    }
    const visited = new Set<string>([spec.specId]);
    let currentParentId = spec.parentSpecId;
    while (currentParentId !== null) {
      if (visited.has(currentParentId)) {
        return "cycle_detected";
      }
      visited.add(currentParentId);
      currentParentId = parentBySpecId.get(currentParentId) ?? null;
    }
  }
  return "ok";
}

/** 模板只提供声明式层级描述；稳定 ID、故事时间与标签由调用方注入，保证改名与重排不断裂。 */
export function generateInitialStructureTree(
  templateId: ProjectTemplateId,
  provideNodeId: TemplateNodeIdProvider,
  options: {
    storyTimeKey?: StoryTimeReference | null;
    status?: NodeStatus;
    tags?: readonly string[];
    sceneFileExtension?: ".md" | ".fountain";
  } = {},
): TemplateGenerationResult {
  const template = BUILTIN_PROJECT_TEMPLATES.find((item) => item.templateId === templateId);
  if (!template) {
    return { ok: false, reason: "template_not_found" };
  }
  const treeValidity = validateSpecTree(template.nodes);
  if (treeValidity !== "ok") {
    return { ok: false, reason: treeValidity };
  }

  const generatedIds = new Set<string>();
  const nodeIdBySpecId = new Map<string, string>();
  for (const spec of template.nodes) {
    const nodeId = provideNodeId(spec.specId);
    if (!StableIdSchema.safeParse(nodeId).success) {
      return { ok: false, reason: "invalid_node_id" };
    }
    if (generatedIds.has(nodeId)) {
      return { ok: false, reason: "duplicate_node_id" };
    }
    generatedIds.add(nodeId);
    nodeIdBySpecId.set(spec.specId, nodeId);
  }

  const extension = options.sceneFileExtension ?? template.defaultSceneFileExtension;
  let nodes: StructureNode[] = template.nodes.map((spec, index) => {
    const rawPath = spec.sceneFileRelativePath ?? null;
    const adjustedPath =
      rawPath === null
        ? null
        : rawPath.replace(/\.(md|fountain)$/, extension);
    const node: StructureNode = {
      nodeId: nodeIdBySpecId.get(spec.specId)!,
      parentNodeId: spec.parentSpecId === null ? null : nodeIdBySpecId.get(spec.parentSpecId)!,
      levelKind: spec.levelKind,
      displayTitle: spec.displayTitle,
      summary: spec.summary,
      status: options.status ?? spec.status,
      narrativeOrder: index + 1,
      storyTimeKey: options.storyTimeKey ?? null,
      tags: options.tags ? [...options.tags] : [],
      sceneFileRelativePath: adjustedPath,
    };
    return node;
  });

  const parsedNodes = z.array(StructureNodeSchema).safeParse(nodes);
  if (!parsedNodes.success) {
    return { ok: false, reason: "invalid_parent" };
  }
  return { ok: true, tree: { templateId, nodes: parsedNodes.data } };
}

export function listProjectTemplates(): readonly ProjectTemplate[] {
  return BUILTIN_PROJECT_TEMPLATES;
}

export function getProjectTemplate(templateId: ProjectTemplateId): ProjectTemplate | undefined {
  return BUILTIN_PROJECT_TEMPLATES.find((template) => template.templateId === templateId);
}
