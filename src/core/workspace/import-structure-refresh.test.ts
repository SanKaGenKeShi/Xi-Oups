import { describe, expect, it } from "vitest";
import { StructureNodeSchema } from "./project-model";
import type { StructureNode } from "./project-model";
import {
  isSafeSceneRelativePath,
  planImportStructureRefresh,
  ImportPreviewNodeSchema,
} from "./import-structure-refresh";
import type { ImportPreviewNode } from "./import-structure-refresh";

const ACT_ID = "01900000-0000-7000-8000-000000000c01";
const SCENE_ONE_ID = "01900000-0000-7000-8000-000000000c02";
const NEW_NODE_ID = "01900000-0000-7000-8000-000000000c04";

function createNode(
  nodeId: string,
  parentNodeId: string | null,
  narrativeOrder: number,
  displayTitle: string,
  relativePath: string | null,
): StructureNode {
  return StructureNodeSchema.parse({
    nodeId,
    parentNodeId,
    levelKind: nodeId === ACT_ID ? "act" : "scene",
    displayTitle,
    narrativeOrder,
    status: "draft",
    sceneFileRelativePath: relativePath,
  });
}

function createPreview(
  previewId: string,
  options: Partial<ImportPreviewNode> = {},
): ImportPreviewNode {
  return ImportPreviewNodeSchema.parse({
    previewId,
    levelKind: "scene",
    displayTitle: `预览 ${previewId}`,
    ...options,
  });
}

describe("isSafeSceneRelativePath", () => {
  it("接受项目目录内的中文相对路径并拒绝穿越、绝对路径与非法字符", () => {
    expect(isSafeSceneRelativePath("scenes/第一卷/沈砚·夜谈.md")).toBe(true);
    expect(isSafeSceneRelativePath("../escape.md")).toBe(false);
    expect(isSafeSceneRelativePath("scenes/../../escape.md")).toBe(false);
    expect(isSafeSceneRelativePath("/etc/passwd")).toBe(false);
    expect(isSafeSceneRelativePath("C:\\Windows\\system.ini")).toBe(false);
    expect(isSafeSceneRelativePath("scenes/./hidden.md")).toBe(false);
    expect(isSafeSceneRelativePath("scenes/\0bad.md")).toBe(false);
  });
});

describe("planImportStructureRefresh", () => {
  it("按预览节点刷新结构树与场景文件，保留已有稳定 ID 与叙事顺序", () => {
    const currentNodes = [
      createNode(ACT_ID, null, 1, "第一幕", null),
      createNode(SCENE_ONE_ID, ACT_ID, 2, "旧标题", "scenes/旧标题.md"),
    ];
    const previews: ImportPreviewNode[] = [
      createPreview("act", { nodeId: ACT_ID, levelKind: "act", displayTitle: "第一幕" }),
      createPreview("scene-1", {
        nodeId: SCENE_ONE_ID,
        parentPreviewId: "act",
        displayTitle: "沈砚叩门",
        sceneFileRelativePath: "scenes/第一卷/沈砚叩门.md",
        sceneText: "沈砚把茶杯推到桌沿。",
      }),
      createPreview("scene-2", {
        parentPreviewId: "act",
        displayTitle: "林舟回望",
        sceneFileRelativePath: "scenes/第一卷/林舟回望.md",
        sceneText: "林舟站在门边。",
      }),
    ];

    const plan = planImportStructureRefresh({
      currentNodes,
      previewNodes: previews,
      provideNewNodeId: () => NEW_NODE_ID,
    });

    expect(plan.issues).toEqual([]);
    expect(plan.nodes.map((node) => node.narrativeOrder)).toEqual([1, 2, 3]);
    expect(plan.nodes[1].nodeId).toBe(SCENE_ONE_ID);
    expect(plan.nodes[1].displayTitle).toBe("沈砚叩门");
    expect(plan.nodes[2].nodeId).toBe(NEW_NODE_ID);
    expect(plan.retainedNodeIds).toEqual([ACT_ID, SCENE_ONE_ID]);
    expect(plan.addedNodeIds).toEqual([NEW_NODE_ID]);
    expect(plan.removedNodeIds).toEqual([]);
    expect(plan.sceneFileActions).toEqual([
      {
        nodeId: SCENE_ONE_ID,
        relativePath: "scenes/第一卷/沈砚叩门.md",
        text: "沈砚把茶杯推到桌沿。",
      },
      {
        nodeId: NEW_NODE_ID,
        relativePath: "scenes/第一卷/林舟回望.md",
        text: "林舟站在门边。",
      },
    ]);
  });

  it("拒绝路径穿越与重复场景文件，不产出越界写文件动作", () => {
    const currentNodes = [createNode(SCENE_ONE_ID, null, 1, "旧场景", "scenes/旧场景.md")];
    const plan = planImportStructureRefresh({
      currentNodes,
      previewNodes: [
        createPreview("safe", {
          nodeId: SCENE_ONE_ID,
          displayTitle: "安全场景",
          sceneFileRelativePath: "scenes/安全场景.md",
          sceneText: "安全正文",
        }),
        createPreview("escape", {
          displayTitle: "越界场景",
          sceneFileRelativePath: "../../外部.md",
          sceneText: "不应写入",
        }),
        createPreview("duplicate", {
          displayTitle: "重复路径场景",
          sceneFileRelativePath: "scenes/安全场景.md",
          sceneText: "不应写入",
        }),
      ],
      provideNewNodeId: () => NEW_NODE_ID,
    });

    expect(plan.issues.map((issue) => issue.code)).toEqual([
      "duplicate_node_id",
      "unsafe_relative_path",
    ]);
    expect(plan.sceneFileActions).toHaveLength(1);
    expect(plan.sceneFileActions[0].relativePath).toBe("scenes/安全场景.md");
  });

  it("检测缺失父级、父子环与不存在的稳定 ID，并列出被移除节点", () => {
    const currentNodes = [createNode(SCENE_ONE_ID, null, 1, "旧场景", "scenes/旧场景.md")];
    const plan = planImportStructureRefresh({
      currentNodes,
      previewNodes: [
        createPreview("orphan", {
          parentPreviewId: "missing",
          displayTitle: "孤儿场景",
        }),
        createPreview("cycle-a", {
          parentPreviewId: "cycle-b",
          displayTitle: "环 A",
        }),
        createPreview("cycle-b", {
          parentPreviewId: "cycle-a",
          displayTitle: "环 B",
        }),
      ],
    });

    expect(plan.issues.map((issue) => issue.code)).toContain("missing_parent");
    expect(plan.issues.map((issue) => issue.code)).toContain("parent_cycle");
    expect(plan.issues.map((issue) => issue.code)).toContain("invalid_preview_node");
    expect(plan.removedNodeIds).toEqual([SCENE_ONE_ID]);
  });
});
