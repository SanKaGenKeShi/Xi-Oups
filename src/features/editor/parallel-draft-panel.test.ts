import { describe, expect, it } from 'vitest';
import {
  appendParallelDraftBranch,
  buildParallelDraftPreviewPlan,
  createParallelDraftBranch,
  validateParallelDraftOffsets,
  type ParallelDraftWorkspace,
} from '../../core/manuscript/parallel-draft';

const baseContent = '沈砚推门，雨夜的灯亮了。林晚说：「你终于来了。」';

describe('平行草稿只读预览计划与 UTF-16 偏移', () => {
  it('中文与代理对场景下偏移边界精确且只读标记固定', () => {
    const astralBase = '沈砚𠮷推门，𠮷日再会。';
    const startOffset = astralBase.indexOf('推门');
    const endOffset = astralBase.indexOf('，');
    expect(validateParallelDraftOffsets(astralBase, startOffset, endOffset).valid).toBe(true);
    expect(validateParallelDraftOffsets(astralBase, 3, 4).valid).toBe(false);

    const branch = createParallelDraftBranch({
      branchId: 'branch-1',
      sceneId: 'scene-1',
      parentBranchId: null,
      baseContent: astralBase,
      utf16StartOffset: startOffset,
      utf16EndOffset: endOffset,
      previewText: '轻轻推门',
    });
    let workspace: ParallelDraftWorkspace = {
      sceneId: 'scene-1',
      baseContentHash: branch.baseContentHash,
      branches: [],
    };
    workspace = appendParallelDraftBranch(workspace, branch);
    const plan = buildParallelDraftPreviewPlan(workspace, astralBase);

    expect(plan.readOnly).toBe(true);
    expect(plan.canOverwriteSourceOfTruth).toBe(false);
    expect(plan.requiresSnapshotBeforeAdoption).toBe(true);
    expect(plan.branchPreviews).toHaveLength(1);
    expect(plan.branchPreviews[0].originalText).toBe('推门');
    expect(plan.branchPreviews[0].previewText).toContain('轻轻推门');
    expect(plan.branchPreviews[0].previewText).toContain('𠮷日再会');
  });

  it('基线正文变化后拒绝构建旧哈希预览计划', () => {
    const firstBranch = createParallelDraftBranch({
      branchId: 'branch-1',
      sceneId: 'scene-1',
      parentBranchId: null,
      baseContent,
      utf16StartOffset: 0,
      utf16EndOffset: 2,
      previewText: '沈砚缓缓',
    });
    const workspace: ParallelDraftWorkspace = {
      sceneId: 'scene-1',
      baseContentHash: firstBranch.baseContentHash,
      branches: [firstBranch],
    };
    expect(() => buildParallelDraftPreviewPlan(workspace, `${baseContent}新增`)).toThrow('基线正文已变化');
  });
});
