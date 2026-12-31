import { describe, expect, it } from 'vitest';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import type { StructureNode } from '../../core/workspace/project-model';
import {
  filterNodesBySmartView,
  filterNodesByStatus,
  formatChineseProjectPath,
  getLevelDisplayName,
  getLevelLabelsFromPreset,
  getProjectDirectoryTitle,
  resolveDropTarget,
  splitChinesePathSegments,
  wouldCreateCycle,
  type SmartViewDefinition,
} from './structure-helpers';
import { buildForeshadowBoardItems } from '../outline/outline-helpers';

const ROOT_NODE_ID = '0199a000-0000-7000-8000-000000000001';
const SEQUENCE_NODE_ID = '0199a000-0000-7000-8000-000000000002';
const SCENE_NODE_ID = '0199a000-0000-7000-8000-000000000003';
const SIBLING_SCENE_NODE_ID = '0199a000-0000-7000-8000-000000000004';
const OUTSIDE_NODE_ID = '0199a000-0000-7000-8000-000000000005';

const structureNodes: StructureNode[] = [
  {
    nodeId: ROOT_NODE_ID,
    parentNodeId: null,
    levelKind: 'act',
    displayTitle: '第一卷·风起',
    summary: '',
    status: 'concept',
    narrativeOrder: 1,
    storyTimeKey: null,
    tags: [],
    sceneFileRelativePath: null,
  },
  {
    nodeId: SEQUENCE_NODE_ID,
    parentNodeId: ROOT_NODE_ID,
    levelKind: 'sequence',
    displayTitle: '第三章·夜访',
    summary: '',
    status: 'draft',
    narrativeOrder: 2,
    storyTimeKey: null,
    tags: ['主线'],
    sceneFileRelativePath: null,
  },
  {
    nodeId: SCENE_NODE_ID,
    parentNodeId: SEQUENCE_NODE_ID,
    levelKind: 'scene',
    displayTitle: '沈砚抵京',
    summary: '',
    status: 'finalized',
    narrativeOrder: 3,
    storyTimeKey: null,
    tags: ['关键'],
    sceneFileRelativePath: '第一卷/第三章/沈砚抵京.md',
  },
  {
    nodeId: SIBLING_SCENE_NODE_ID,
    parentNodeId: SEQUENCE_NODE_ID,
    levelKind: 'scene',
    displayTitle: '茶楼密谈',
    summary: '',
    status: 'revising',
    narrativeOrder: 4,
    storyTimeKey: null,
    tags: [],
    sceneFileRelativePath: '第一卷/第三章/茶楼密谈.md',
  },
  {
    nodeId: OUTSIDE_NODE_ID,
    parentNodeId: null,
    levelKind: 'act',
    displayTitle: '第二卷·潮涌',
    summary: '',
    status: 'needs_patch',
    narrativeOrder: 5,
    storyTimeKey: null,
    tags: [],
    sceneFileRelativePath: null,
  },
];

function createFormatPreset(levelLabels: FormatPreset['levelLabels']): FormatPreset {
  return {
    presetId: 'test-preset',
    displayName: '测试预设',
    mode: 'screenplay',
    lineElements: [],
    transitions: { Enter: [], Tab: [], 'Shift+Enter': [] },
    numbering: { autoNumber: false, formatTemplate: '', targetElementId: 'sceneHeading', startAt: 1 },
    duration: {},
    levelLabels,
    exportMapping: { fountainElementName: {}, fdxParagraphType: {}, csvColumns: [], cssClassPrefix: 'test-' },
  };
}

describe('中文路径显示', () => {
  it('统一反斜杠与重复分隔符并保留中文目录与文件名', () => {
    expect(formatChineseProjectPath('E:\\作品\\长安夜话\\正文\\第一卷\\第三章.md')).toBe(
      'E:/作品/长安夜话/正文/第一卷/第三章.md',
    );
    expect(splitChinesePathSegments('E:\\作品\\长安夜话\\\\正文')).toEqual([
      'E:',
      '作品',
      '长安夜话',
      '正文',
    ]);
    expect(getProjectDirectoryTitle('E:\\作品\\长安夜话\\')).toBe('长安夜话');
  });
});

describe('拖拽防环判定', () => {
  it('拒绝把单元挂到自身或子孙下', () => {
    expect(wouldCreateCycle(structureNodes, ROOT_NODE_ID, ROOT_NODE_ID)).toBe(true);
    expect(wouldCreateCycle(structureNodes, ROOT_NODE_ID, SCENE_NODE_ID)).toBe(true);
    expect(wouldCreateCycle(structureNodes, SEQUENCE_NODE_ID, SIBLING_SCENE_NODE_ID)).toBe(true);
    expect(wouldCreateCycle(structureNodes, SCENE_NODE_ID, ROOT_NODE_ID)).toBe(false);
    expect(wouldCreateCycle(structureNodes, SCENE_NODE_ID, null)).toBe(false);
  });

  it('把悬浮目标折算为合法投放位置，并拒绝成环投放', () => {
    expect(
      resolveDropTarget(structureNodes, SIBLING_SCENE_NODE_ID, {
        targetNodeId: OUTSIDE_NODE_ID,
        position: 'inside',
      }),
    ).toEqual({ parentNodeId: OUTSIDE_NODE_ID, anchorNodeId: null, position: 'after' });

    expect(
      resolveDropTarget(structureNodes, ROOT_NODE_ID, {
        targetNodeId: SCENE_NODE_ID,
        position: 'inside',
      }),
    ).toBeNull();

    expect(
      resolveDropTarget(structureNodes, SIBLING_SCENE_NODE_ID, {
        targetNodeId: SCENE_NODE_ID,
        position: 'before',
      }),
    ).toEqual({
      parentNodeId: SEQUENCE_NODE_ID,
      anchorNodeId: SCENE_NODE_ID,
      position: 'before',
    });
  });
});

describe('状态筛选', () => {
  it('保留命中单元及其祖先以维持结构树连通', () => {
    expect(filterNodesByStatus(structureNodes, []).map((node) => node.nodeId)).toEqual(
      structureNodes.map((node) => node.nodeId),
    );
    expect(filterNodesByStatus(structureNodes, ['finalized']).map((node) => node.nodeId)).toEqual([
      ROOT_NODE_ID,
      SEQUENCE_NODE_ID,
      SCENE_NODE_ID,
    ]);
    expect(filterNodesByStatus(structureNodes, ['discarded'])).toEqual([]);
  });

  it('智能视图按状态与标签组合筛选并保留祖先', () => {
    const smartView: SmartViewDefinition = {
      viewId: 'key-drafts',
      label: '关键草稿',
      statuses: ['draft', 'finalized'],
      tags: ['关键', '主线'],
    };
    expect(filterNodesBySmartView(structureNodes, smartView).map((node) => node.nodeId)).toEqual([
      ROOT_NODE_ID,
      SEQUENCE_NODE_ID,
      SCENE_NODE_ID,
    ]);
  });
});

describe('层级显示名由格式预设驱动', () => {
  it('小说与剧本预设给出不同显示名且同一节点跟随预设变化', () => {
    const novelPreset = createFormatPreset({ act: '卷', sequence: '章', scene: '场景' });
    const screenplayPreset = createFormatPreset({ act: '幕', sequence: '场次', scene: '场景' });
    const actNode = structureNodes[0];
    const sequenceNode = structureNodes[1];

    expect(getLevelLabelsFromPreset(novelPreset)).toEqual({ act: '卷', sequence: '章', scene: '场景' });
    expect(getLevelDisplayName(actNode.levelKind, getLevelLabelsFromPreset(novelPreset))).toBe('卷');
    expect(getLevelDisplayName(sequenceNode.levelKind, getLevelLabelsFromPreset(novelPreset))).toBe('章');
    expect(getLevelDisplayName(actNode.levelKind, getLevelLabelsFromPreset(screenplayPreset))).toBe('幕');
    expect(getLevelDisplayName(sequenceNode.levelKind, getLevelLabelsFromPreset(screenplayPreset))).toBe('场次');
    expect(getLevelDisplayName('branch', getLevelLabelsFromPreset(screenplayPreset), '分支节点')).toBe('分支节点');
    expect(getLevelDisplayName('sequence', null)).toBe('sequence');
  });
});

describe('伏笔超期与未回收清单', () => {
  it('按当前叙事位置计算超期条目', () => {
    const foreshadowId = '0199a000-0000-7000-8000-000000000010';
    const items = buildForeshadowBoardItems(
      [
        {
          foreshadowId,
          type: 'key',
          description: '玄铁令的来历',
          plantedAt: { nodeId: SCENE_NODE_ID, narrativeOrder: 3 },
          expectedRecoveryAt: { nodeId: SIBLING_SCENE_NODE_ID, narrativeOrder: 5 },
          actualRecoveryAt: null,
          recoveryDescription: '',
          status: 'planted',
        },
      ],
      8,
      3,
      'planted',
      'all',
    );
    expect(items).toHaveLength(1);
    expect(items[0].isOverdue).toBe(true);
    expect(items[0].elapsedNarrativePositions).toBe(5);
    expect(items[0].overdueByNarrativePositions).toBe(2);
  });
});
