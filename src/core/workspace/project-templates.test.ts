import { describe, expect, it } from "vitest";
import {
  BUILTIN_PROJECT_TEMPLATES,
  generateInitialStructureTree,
  getProjectTemplate,
  listProjectTemplates,
  ProjectTemplateSchema,
} from "./project-templates";
import { StructureNodeSchema } from "./project-model";
import { listAncestors } from "./structure-tree";
import { StoryTimeKeySchema } from "../storytime/story-time-key";

const PROJECT_ID = "01900000-0000-7000-8000-000000000091";

function createSequentialIdProvider(): (specId: string) => string {
  const idsBySpecId = new Map<string, string>();
  let counter = 1;
  return (specId: string): string => {
    const existing = idsBySpecId.get(specId);
    if (existing) {
      return existing;
    }
    const suffix = String(counter).padStart(12, "0");
    const uuid = `01900000-0000-7000-8000-${suffix}`;
    idsBySpecId.set(specId, uuid);
    counter += 1;
    return uuid;
  };
}

describe("ProjectTemplateSchema", () => {
  it("五套声明式模板均通过 schema 校验且模板 ID 唯一", () => {
    expect(BUILTIN_PROJECT_TEMPLATES).toHaveLength(5);
    const templateIds = new Set<string>();
    for (const template of BUILTIN_PROJECT_TEMPLATES) {
      expect(ProjectTemplateSchema.safeParse(template).success).toBe(true);
      expect(templateIds.has(template.templateId)).toBe(false);
      templateIds.add(template.templateId);
      expect(template.nodes.some((spec) => spec.levelKind === "act")).toBe(true);
      expect(template.nodes.some((spec) => spec.levelKind === "sequence")).toBe(true);
      expect(template.nodes.some((spec) => spec.levelKind === "scene")).toBe(true);
    }
    expect(listProjectTemplates().map((template) => template.templateId)).toEqual([
      "three-act",
      "web-serial",
      "film-screenplay",
      "tv-series",
      "heros-journey",
    ]);
    expect(getProjectTemplate("three-act")?.displayName).toBe("三幕式");
  });
});

describe("generateInitialStructureTree", () => {
  it("生成多层结构树与中文场景路径，全部节点通过 StructureNodeSchema", () => {
    const result = generateInitialStructureTree("three-act", createSequentialIdProvider(), {
      storyTimeKey: StoryTimeKeySchema.parse({ precision: "day", startTick: 1, endTick: 1 }),
      tags: ["开局"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.tree.nodes.length).toBe(getProjectTemplate("three-act")!.nodes.length);
    for (const node of result.tree.nodes) {
      expect(StructureNodeSchema.safeParse(node).success).toBe(true);
    }
    const sceneNodes = result.tree.nodes.filter((node) => node.levelKind === "scene");
    expect(sceneNodes.map((node) => node.sceneFileRelativePath)).toEqual([
      "scenes/第一幕/第一章/开端场景.md",
      "scenes/第二幕/第二章/转折场景.md",
      "scenes/第三幕/第三章/收束场景.md",
    ]);
    expect(result.tree.nodes.map((node) => node.narrativeOrder)).toEqual(
      result.tree.nodes.map((_node, index) => index + 1),
    );
  });

  it("电影剧本模板使用 .fountain 后缀并可切换为 .md", () => {
    const screenplay = generateInitialStructureTree("film-screenplay", createSequentialIdProvider());
    expect(screenplay.ok).toBe(true);
    if (screenplay.ok) {
      expect(screenplay.tree.nodes.find((node) => node.levelKind === "scene")?.sceneFileRelativePath)
        .toBe("scenes/第一幕/场次1/开场场景.fountain");
    }
    const hybrid = generateInitialStructureTree("film-screenplay", createSequentialIdProvider(), {
      sceneFileExtension: ".md",
    });
    expect(hybrid.ok).toBe(true);
    if (hybrid.ok) {
      expect(hybrid.tree.nodes.find((node) => node.levelKind === "scene")?.sceneFileRelativePath)
        .toBe("scenes/第一幕/场次1/开场场景.md");
    }
  });

  it("生成树的父链无环且每个非根节点都能追溯到根", () => {
    const provider = createSequentialIdProvider();
    for (const template of BUILTIN_PROJECT_TEMPLATES) {
      const result = generateInitialStructureTree(template.templateId, provider);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        continue;
      }
      for (const node of result.tree.nodes) {
        const ancestors = listAncestors(result.tree.nodes, node.nodeId);
        expect(ancestors.every((ancestor) => ancestor.nodeId !== node.nodeId)).toBe(true);
        if (node.parentNodeId !== null) {
          expect(ancestors.at(-1)?.nodeId).toBe(node.parentNodeId);
        }
      }
    }
  });

  it("拒绝重复或非法 UUIDv7 稳定 ID 入参", () => {
    const duplicate = generateInitialStructureTree("three-act", () => PROJECT_ID);
    expect(duplicate).toEqual({ ok: false, reason: "duplicate_node_id" });

    const invalid = generateInitialStructureTree("three-act", () => "not-a-uuid");
    expect(invalid).toEqual({ ok: false, reason: "invalid_node_id" });
  });
});
