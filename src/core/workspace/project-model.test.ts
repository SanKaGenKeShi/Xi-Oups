import { describe, expect, it } from "vitest";
import {
  isInlineStoryTimeKey,
  ProjectMetadataSchema,
  StructureNodeSchema,
} from "./project-model";
import { StoryTimeKeySchema } from "../storytime/story-time-key";

const PROJECT_ID = "01900000-0000-7000-8000-000000000001";
const ACT_NODE_ID = "01900000-0000-7000-8000-000000000002";
const SCENE_NODE_ID = "01900000-0000-7000-8000-000000000003";

describe("ProjectMetadataSchema", () => {
  it("接受中文作品名与中文标签，并填默认语言", () => {
    const parsed = ProjectMetadataSchema.parse({
      projectId: PROJECT_ID,
      title: "长安夜雨",
      creationMode: "hybrid",
      defaultFormatPresetId: "screenplay-film",
      targetWordCount: 180000,
      summary: "一位小吏在雨夜追查旧案",
      tags: ["悬疑", "唐代"],
    });
    expect(parsed.language).toBe("zh-CN");
    expect(parsed.tags).toEqual(["悬疑", "唐代"]);
  });

  it("拒绝非法创作模式", () => {
    expect(
      ProjectMetadataSchema.safeParse({
        projectId: PROJECT_ID,
        title: "长安夜雨",
        creationMode: "comic",
        defaultFormatPresetId: "novel-default",
      }).success,
    ).toBe(false);
  });
});

describe("StructureNodeSchema", () => {
  it("支持中文相对路径、内联故事时间键与故事时间键 ID 引用", () => {
    const inlineKey = StoryTimeKeySchema.parse({
      precision: "day",
      startTick: 10,
      endTick: 12,
    });
    const inlineNode = StructureNodeSchema.parse({
      nodeId: SCENE_NODE_ID,
      parentNodeId: ACT_NODE_ID,
      levelKind: "scene",
      displayTitle: "第三场·雨夜叩门",
      status: "revising",
      narrativeOrder: 3,
      storyTimeKey: inlineKey,
      sceneFileRelativePath: "scenes/第三卷/雨夜叩门.md",
      wordCount: 3200,
    });
    expect(isInlineStoryTimeKey(inlineNode.storyTimeKey)).toBe(true);
    expect(inlineNode.sceneFileRelativePath).toBe("scenes/第三卷/雨夜叩门.md");
    expect(inlineNode.wordCount).toBe(3200);

    const referencedNode = StructureNodeSchema.parse({
      nodeId: SCENE_NODE_ID,
      parentNodeId: ACT_NODE_ID,
      levelKind: "scene",
      displayTitle: "第四场·灯下对质",
      narrativeOrder: 4,
      storyTimeKey: PROJECT_ID,
      sceneFileRelativePath: "scenes/第四场/灯下对质.fountain",
    });
    expect(isInlineStoryTimeKey(referencedNode.storyTimeKey)).toBe(false);
    expect(referencedNode.status).toBe("concept");
  });

  it("层级显示名不落在节点 schema 中，只保留语义 levelKind", () => {
    expect(StructureNodeSchema.shape).not.toHaveProperty("levelDisplayName");
  });
});
