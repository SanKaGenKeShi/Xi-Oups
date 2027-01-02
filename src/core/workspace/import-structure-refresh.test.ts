import { describe, expect, it } from "vitest";
import { StructureNodeSchema } from "./project-model";
import type { StructureNode } from "./project-model";
import {
  decodeImportSourceBytes,
  isSafeSceneRelativePath,
  parseImportHeadingOutline,
  planImportStructurePreview,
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

function encodeUtf16(text: string, littleEndian: boolean, withBom: boolean): Uint8Array {
  const codeUnits = Array.from(text).flatMap((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0xFFFF) return [codePoint];
    const offset = codePoint - 0x10000;
    return [0xD800 + (offset >> 10), 0xDC00 + (offset & 0x3FF)];
  });
  const bytes = new Uint8Array((withBom ? 2 : 0) + codeUnits.length * 2);
  let cursor = 0;
  if (withBom) {
    bytes[0] = littleEndian ? 0xFF : 0xFE;
    bytes[1] = littleEndian ? 0xFE : 0xFF;
    cursor = 2;
  }
  for (const codeUnit of codeUnits) {
    bytes[cursor] = littleEndian ? codeUnit & 0xFF : codeUnit >> 8;
    bytes[cursor + 1] = littleEndian ? codeUnit >> 8 : codeUnit & 0xFF;
    cursor += 2;
  }
  return bytes;
}

describe("导入前结构预览与修正纯计划", () => {
  it("按中文标题层级解析卷/章/场景并产出可落盘计划", () => {
    const sourcePath = "scenes/第一卷·沈砚夜谈.md";
    const text = "# 第一卷·风起\n## 第三章·夜雨\n沈砚推开门，林舟回望。\n### 沈砚与林舟\n茶杯落在桌上。";
    const preview = planImportStructurePreview({ text, sourcePath });

    expect(preview.issues).toEqual([]);
    expect(preview.headings.map((heading) => heading.title)).toEqual([
      "第一卷·风起",
      "第三章·夜雨",
      "沈砚与林舟",
    ]);
    expect(preview.previewNodes.map((node) => node.levelKind)).toEqual(["act", "sequence", "scene"]);
    expect(preview.previewNodes.map((node) => node.parentPreviewId)).toEqual([
      null,
      "import-preview-1",
      "import-preview-1",
    ]);
    expect(preview.previewNodes[1].sceneText).toContain("沈砚推开门");

    let nodeSequence = 0;
    const provideNewNodeId = () => {
      nodeSequence += 1;
      return `01900000-0000-7000-8000-000000000c${String(nodeSequence).padStart(2, "0")}`;
    };
    const plan = planImportStructureRefresh({
      currentNodes: [],
      previewNodes: preview.previewNodes.map((node, index) => ({
        ...node,
        sceneFileRelativePath: `${sourcePath}-${index + 1}`,
      })),
      provideNewNodeId,
    });
    expect(plan.issues).toEqual([]);
    expect(plan.nodes).toHaveLength(3);
    expect(plan.sceneFileActions.every((action) => action.relativePath.startsWith(sourcePath))).toBe(true);
  });

  it("人工调整层级、标题、合并与拆分后生成落盘计划且不写真源", () => {
    const sourcePath = "scenes/夜雨.md";
    const text = "# 第一卷\n沈砚推开门。\n## 第三章\n林舟回望。\n### 沈砚夜谈\n茶杯放在桌上。";
    const preview = planImportStructurePreview({
      text,
      sourcePath,
      adjustments: [
        { previewId: "import-preview-2", levelKind: "scene", displayTitle: "林舟回望（人工）" },
        { previewId: "import-preview-3", parentPreviewId: "import-preview-2" },
        { previewId: "import-preview-2", action: "merge-into-previous" },
      ],
    });

    expect(preview.issues).toEqual([]);
    expect(preview.adjustmentsApplied).toBe(4);
    expect(preview.previewNodes.map((node) => node.displayTitle)).toEqual([
      "第一卷",
      "沈砚夜谈",
    ]);
    expect(preview.previewNodes[0].sceneText).toContain("林舟回望（人工）");
    expect(preview.previewNodes[0].sceneText).toContain("沈砚推开门。");
    expect(preview.previewNodes[1].parentPreviewId).toBe("import-preview-1");

    const splitPreview = planImportStructurePreview({
      text: "# 第一卷\n沈砚推开门。\n## 沈砚夜谈\n茶杯放在桌上。\n### 沈砚与林舟\n林舟回望。",
      sourcePath,
      adjustments: [{ previewId: "import-preview-1", action: "split-from-heading" }],
    });
    expect(splitPreview.issues).toEqual([]);
    expect(splitPreview.previewNodes).toHaveLength(4);
    expect(splitPreview.previewNodes[0].displayTitle).toBe("第一卷");
    expect(splitPreview.previewNodes[0].sceneText).toBe("沈砚推开门。");
    expect(splitPreview.previewNodes[1].displayTitle).toBe("沈砚夜谈");
    expect(splitPreview.previewNodes[1].sceneText).toBe("茶杯放在桌上。");
    expect(splitPreview.previewNodes[2].displayTitle).toBe("沈砚与林舟");
    expect(splitPreview.previewNodes[3].displayTitle).toBe("沈砚夜谈");

    let splitNodeSequence = 0;
    const plan = planImportStructureRefresh({
      currentNodes: [],
      previewNodes: splitPreview.previewNodes.map((node, index) => ({
        ...node,
        sceneFileRelativePath: `${sourcePath}-${index + 1}`,
      })),
      provideNewNodeId: () => {
        splitNodeSequence += 1;
        return `01900000-0000-7000-8000-000000000c${String(splitNodeSequence).padStart(2, "0")}`;
      },
    });
    expect(plan.sceneFileActions).toHaveLength(4);
  });

  it("识别 UTF-16LE/BE BOM、GB18030 与中文路径，正确处理 2 字人名与代理对", () => {
    const sourcePath = "scenes/沈砚·夜谈.md";
    const utf16LeBytes = encodeUtf16("# 第一卷\n沈砚把茶杯放在桌上。", true, true);
    const utf16BeBytes = encodeUtf16("# 第一卷\n沈砚把茶杯放在桌上。", false, true);
    const leDecoded = decodeImportSourceBytes(utf16LeBytes, "auto");
    const beDecoded = decodeImportSourceBytes(utf16BeBytes, "auto");
    expect(leDecoded.encoding).toBe("utf-16le");
    expect(beDecoded.encoding).toBe("utf-16be");
    expect(leDecoded.text).toBe("# 第一卷\n沈砚把茶杯放在桌上。");
    expect(beDecoded.text).toBe(leDecoded.text);

    const gbEncoded = new Uint8Array([
      0xB5, 0xDA, 0xD2, 0xBB, 0xD5, 0xC2, 0x0A, 0xC9, 0xF2, 0xD1, 0xE2,
      0xB0, 0xD1, 0xB2, 0xE8, 0xB1, 0xAD, 0xB7, 0xC5, 0xD4, 0xDA, 0xD7, 0xC0, 0xC9, 0xCF,
    ]);
    const gbDecoded = decodeImportSourceBytes(gbEncoded, "auto");
    expect(gbDecoded.encoding).toBe("gb18030");
    expect(gbDecoded.text).toBe("第一章\n沈砚把茶杯放在桌上");
    expect(gbDecoded.text).toContain("沈砚");

    const astralPreview = planImportStructurePreview({
      text: "# 第一卷\n沈砚 😀 茶杯",
      sourcePath,
    });
    expect(astralPreview.previewNodes[0].sceneText).toBe("沈砚 😀 茶杯");
    expect(Array.from(astralPreview.previewNodes[0].sceneText ?? "").length).toBe(7);
    expect(utf16LeBytes.length).toBe(2 + "# 第一卷\n沈砚把茶杯放在桌上。".length * 2);
    const outline = parseImportHeadingOutline("沈砚 😀 茶杯", { sourcePath: "旧稿.txt" });
    expect(outline.headings).toEqual([]);
  });

  it("拒绝不存在调整目标与非法父子链，输出待核问题而不生成越界写盘动作", () => {
    const preview = planImportStructurePreview({
      text: "# 第一卷\n沈砚推开门。",
      sourcePath: "scenes/夜雨.md",
      adjustments: [
        { previewId: "import-preview-99", levelKind: "scene" },
        { previewId: "import-preview-1", parentPreviewId: "import-preview-1" },
      ],
    });
    expect(preview.issues.map((issue) => issue.code)).toEqual([
      "invalid_preview_node",
      "parent_cycle",
    ]);
    expect(preview.previewNodes[0].parentPreviewId).toBe("import-preview-1");
    const refreshPlan = planImportStructureRefresh({
      currentNodes: [],
      previewNodes: preview.previewNodes,
    });
    expect(refreshPlan.sceneFileActions).toEqual([]);
  });
});
