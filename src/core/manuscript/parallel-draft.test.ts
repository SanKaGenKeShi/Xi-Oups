import { describe, expect, it } from "vitest";
import {
  appendParallelDraftBranch,
  buildParallelDraftPreviewPlan,
  computeAnchorHash,
  createParallelDraftBranch,
  ParallelDraftBranchSchema,
  validateParallelDraftOffsets,
  type ParallelDraftWorkspace,
} from "./parallel-draft";

const SHEN_YAN_NAME = "沈砚";
const BASE_CONTENT = "沈砚把青瓷杯推到桌沿。🎐林清站在门边，窗外的𠮷字灯影摇晃。";
const NAME_START_OFFSET = 0;
const NAME_END_OFFSET = SHEN_YAN_NAME.length;
const CUP_RANGE_START = BASE_CONTENT.indexOf("青瓷杯");
const CUP_RANGE_END = CUP_RANGE_START + "青瓷杯".length;

function makeWorkspace(branch = createParallelDraftBranch({
  branchId: "0198e5c0-0000-7000-8000-000000000101",
  sceneId: "0198e5c0-0000-7000-8000-000000000001",
  parentBranchId: null,
  baseContent: BASE_CONTENT,
  utf16StartOffset: NAME_START_OFFSET,
  utf16EndOffset: NAME_END_OFFSET,
  previewText: "沈砚缓缓抬手，指尖停在半空",
})): ParallelDraftWorkspace {
  return {
    sceneId: branch.sceneId,
    baseContentHash: branch.baseContentHash,
    branches: [branch],
  };
}

describe("F9.4 平行草稿领域模型", () => {
  it("同一场景可追加多个改写分支并保持基线哈希与父分支关系", () => {
    const firstBranch = makeWorkspace().branches[0];
    const secondBranch = createParallelDraftBranch({
      branchId: "0198e5c0-0000-7000-8000-000000000102",
      sceneId: firstBranch.sceneId,
      parentBranchId: firstBranch.branchId,
      baseContent: BASE_CONTENT,
      utf16StartOffset: NAME_START_OFFSET,
      utf16EndOffset: NAME_END_OFFSET,
      previewText: "沈砚不动声色，指尖轻扣桌面",
    });
    const workspace = appendParallelDraftBranch(makeWorkspace(firstBranch), secondBranch);

    expect(workspace.branches).toHaveLength(2);
    expect(workspace.branches[1].parentBranchId).toBe(firstBranch.branchId);
    expect(workspace.branches[0].baseContentHash).toBe(computeAnchorHash(BASE_CONTENT));
    expect(workspace.branches[1].status).toBe("draft");
    expect(() => appendParallelDraftBranch(workspace, secondBranch)).toThrow(/重复/);
  });

  it("UTF-16 偏移精确覆盖 2 字中文人名与 emoji/𠮷 代理对，拒绝切分代理对", () => {
    expect(BASE_CONTENT.slice(NAME_START_OFFSET, NAME_END_OFFSET)).toBe(SHEN_YAN_NAME);
    expect(validateParallelDraftOffsets(BASE_CONTENT, NAME_START_OFFSET, NAME_END_OFFSET)).toEqual({ valid: true });

    const emojiIndex = BASE_CONTENT.indexOf("🎐");
    const rareCharIndex = BASE_CONTENT.indexOf("𠮷");
    expect(BASE_CONTENT.slice(emojiIndex, emojiIndex + 2)).toBe("🎐");
    expect(BASE_CONTENT.slice(rareCharIndex, rareCharIndex + 2)).toBe("𠮷");
    expect(validateParallelDraftOffsets(BASE_CONTENT, emojiIndex, emojiIndex + 1).valid).toBe(false);
    expect(validateParallelDraftOffsets(BASE_CONTENT, rareCharIndex, rareCharIndex + 1).valid).toBe(false);
    expect(validateParallelDraftOffsets(BASE_CONTENT, 0, BASE_CONTENT.length + 1).valid).toBe(false);

    const branch = createParallelDraftBranch({
      branchId: "0198e5c0-0000-7000-8000-000000000103",
      sceneId: "0198e5c0-0000-7000-8000-000000000001",
      parentBranchId: null,
      baseContent: BASE_CONTENT,
      utf16StartOffset: CUP_RANGE_START,
      utf16EndOffset: CUP_RANGE_END,
      previewText: "琉璃杯",
    });
    expect(branch.utf16Range.startOffset).toBe(CUP_RANGE_START);
    expect(branch.utf16Range.endOffset).toBe(CUP_RANGE_END);
    expect(branch.previewText).toContain("沈砚把琉璃杯推到桌沿");
    expect(branch.previewText).toContain("🎐");
    expect(branch.previewText).toContain("𠮷");
    expect(() =>
      createParallelDraftBranch({
        branchId: "0198e5c0-0000-7000-8000-000000000104",
        sceneId: "0198e5c0-0000-7000-8000-000000000001",
        parentBranchId: null,
        baseContent: BASE_CONTENT,
        utf16StartOffset: rareCharIndex,
        utf16EndOffset: rareCharIndex + 1,
        previewText: "吉",
      }),
    ).toThrow(/代理对/);
  });

  it("只读预览计划展示分支原文与替换结果，绝不自动覆写正文真源", () => {
    const workspace = makeWorkspace();
    const plan = buildParallelDraftPreviewPlan(workspace, BASE_CONTENT);

    expect(plan.readOnly).toBe(true);
    expect(plan.canOverwriteSourceOfTruth).toBe(false);
    expect(plan.requiresSnapshotBeforeAdoption).toBe(true);
    expect(plan.branchPreviews).toHaveLength(1);
    expect(plan.branchPreviews[0].originalText).toBe(SHEN_YAN_NAME);
    expect(plan.branchPreviews[0].previewText).toContain("沈砚缓缓抬手，指尖停在半空");
    expect(plan.branchPreviews[0].previewText).toContain("🎐");
    expect(plan.branchPreviews[0].previewText).toContain("𠮷");
    expect(BASE_CONTENT).toBe("沈砚把青瓷杯推到桌沿。🎐林清站在门边，窗外的𠮷字灯影摇晃。");

    expect(() => buildParallelDraftPreviewPlan(workspace, `${BASE_CONTENT}。`)).toThrow(/基线正文已变化/);
  });

  it("分支 schema 校验状态与 diff 摘要字段", () => {
    const branch = makeWorkspace().branches[0];
    expect(() => ParallelDraftBranchSchema.parse(branch)).not.toThrow();
    expect(branch.diffSummary.deletedCharacters).toBe(0);
    expect(branch.diffSummary.insertedCharacters).toBeGreaterThan(0);
    expect(branch.diffSummary.replacementSegments[0].startOffset).toBe(NAME_END_OFFSET);
  });
});
