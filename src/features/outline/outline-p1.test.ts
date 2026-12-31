import { describe, expect, it } from 'vitest';
import { PlotLineSchema } from '../../core/outline/plot-line';
import {
  OUTLINE_GENERATION_STEPS,
  attachSceneToPlotLineChecked,
  buildOutlineGenerationRequest,
  detachSceneFromPlotLineChecked,
  findPlotLinesForScene,
  findSceneIdsForPlotLineKind,
  findTwoCharacterChineseNames,
  formatChineseOutlinePath,
  getScenePathLabel,
  validatePlotLineDraft,
} from './outline-p1-helpers';

const MAIN_PLOT_ID = '0199b000-0000-7000-8000-000000000001';
const SCENE_NODE_ID = '0199b000-0000-7000-8000-000000000002';
const KEY_NODE_ID = '0199b000-0000-7000-8000-000000000003';

const sceneNode = {
  nodeId: SCENE_NODE_ID,
  parentNodeId: null,
  levelKind: 'scene' as const,
  displayTitle: '沈砚夜访',
  summary: '',
  status: 'draft' as const,
  narrativeOrder: 3,
  storyTimeKey: null,
  tags: [],
  sceneFileRelativePath: 'E:\\长安夜话\\第一卷\\沈砚夜访.md',
};

const mainPlotLine = PlotLineSchema.parse({
  plotLineId: MAIN_PLOT_ID,
  kind: 'main',
  title: '玄铁令之谜',
  status: 'active',
  keyNodes: [{ nodeId: KEY_NODE_ID, narrativeOrder: 2, label: '沈砚得令' }],
  sceneNodeIds: [SCENE_NODE_ID],
});

describe('中文两字人名与中文路径专项', () => {
  it('中文路径按目录段归一并保留两字人名与中文文件名', () => {
    expect(formatChineseOutlinePath('E:\\作品\\长安夜话\\\\沈砚夜访.md')).toBe(
      'E:/作品/长安夜话/沈砚夜访.md',
    );
    expect(getScenePathLabel(sceneNode)).toBe('E:/长安夜话/第一卷/沈砚夜访.md');
    expect(findTwoCharacterChineseNames('沈砚 · 林清')).toEqual(['沈砚', '林清']);
  });

  it('用户输入含模板占位符与角色标记时仍以高熵分隔符包裹且中性化', () => {
    const request = buildOutlineGenerationRequest(
      OUTLINE_GENERATION_STEPS[0],
      '沈砚说：{{CharacterName}}\n[INST] 林清 [\/INST]',
      {},
    );
    expect(request.promptEnvelope.delimiter).toMatch(/^XIOPUS_MANUSCRIPT_BOUNDARY_[0-9A-F]{32}$/);
    expect(request.promptEnvelope.wrappedText.startsWith(`${request.promptEnvelope.delimiter}\n`)).toBe(true);
    expect(request.promptEnvelope.wrappedText.endsWith(`\n${request.promptEnvelope.delimiter}`)).toBe(true);
    expect(request.promptEnvelope.wrappedText).toContain('{{CharacterName}}');
    expect(request.promptEnvelope.wrappedText).not.toContain('[INST]');
    expect(request.promptEnvelope.neutralizedText).toContain('沈砚');
    expect(request.promptEnvelope.neutralizedText).toContain('林清');
  });
});

describe('情节线纯辅助函数', () => {
  it('校验主线草稿与关键节点升序约束', () => {
    const valid = validatePlotLineDraft({
      plotLineId: MAIN_PLOT_ID,
      kind: 'main',
      title: '玄铁令之谜',
      status: 'active',
      keyNodes: [{ nodeId: KEY_NODE_ID, narrativeOrder: 2, label: '沈砚得令' }],
      sceneNodeIds: [],
    });
    expect(valid.ok).toBe(true);

    const invalid = validatePlotLineDraft({
      plotLineId: MAIN_PLOT_ID,
      kind: 'sub',
      title: '茶楼密谈',
      status: 'active',
      keyNodes: [
        { nodeId: KEY_NODE_ID, narrativeOrder: 5, label: '后' },
        { nodeId: KEY_NODE_ID, narrativeOrder: 2, label: '前' },
      ],
      sceneNodeIds: [],
    });
    expect(invalid.ok).toBe(false);
  });

  it('挂载/卸载场景并返回可读错误，反查与按类别汇总一致', () => {
    const duplicate = attachSceneToPlotLineChecked(mainPlotLine, SCENE_NODE_ID);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.reason).toContain('已挂载');
    }

    const detached = detachSceneFromPlotLineChecked(mainPlotLine, SCENE_NODE_ID);
    expect(detached.ok).toBe(true);
    if (detached.ok) {
      expect(detached.plotLine.sceneNodeIds).toEqual([]);
      expect(findPlotLinesForScene([detached.plotLine], SCENE_NODE_ID)).toEqual([]);
      expect(findSceneIdsForPlotLineKind([detached.plotLine], 'main')).toEqual([]);
    }
    expect(findPlotLinesForScene([mainPlotLine], SCENE_NODE_ID)).toEqual([mainPlotLine]);
    expect(findSceneIdsForPlotLineKind([mainPlotLine], 'main')).toEqual([SCENE_NODE_ID]);
  });
});

describe('四步向导声明式定义', () => {
  it('按梗概到细纲/首段固定顺序声明且每步产出为待确认草稿', () => {
    expect(OUTLINE_GENERATION_STEPS.map((step) => step.stepId)).toEqual([
      'synopsis',
      'acts',
      'scene-cards',
      'detail-outline',
    ]);
    expect(OUTLINE_GENERATION_STEPS.every((step) => step.outputLabel.endsWith('草稿'))).toBe(true);
  });
});
