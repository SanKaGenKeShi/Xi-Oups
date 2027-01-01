import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CharacterCardSchema } from '../../core/character/character-card';
import { StructureNodeSchema } from '../../core/workspace/project-model';
import {
  SHELL_VIEWS,
  characterNamesByIdFromCards,
  characterOptionsFromCards,
  relationshipInputsFromCards,
  sceneTimelineEntriesFromNodes,
  timelineInputsFromNodes,
} from './shell-navigation';
import { DEFAULT_SHELL_EDITOR_PAPER, DEFAULT_SHELL_EXPORT_LAYOUT } from './shell-defaults';

const FIRST_CHARACTER_ID = '019b0000-0000-7000-8000-000000000001';
const SECOND_CHARACTER_ID = '019b0000-0000-7000-8000-000000000002';
const FIRST_SCENE_ID = '019b0000-0000-7000-8000-000000000003';
const SECOND_SCENE_ID = '019b0000-0000-7000-8000-000000000004';
const RELATION_ID = '019b0000-0000-7000-8000-000000000005';

describe('AppShell 主导航与派生数据', () => {
  it('主导航覆盖写作、大纲、角色卡、世界设定、审稿与待办、快照历史、统计、导出、设置', () => {
    expect(SHELL_VIEWS.map((view) => view.label)).toEqual([
      '写作',
      '大纲',
      '角色卡',
      '世界设定',
      '审稿与待办',
      '快照历史',
      '统计',
      '导出',
      '设置',
    ]);
  });

  it('将角色卡派生为关系图输入与场景卡角色选项', () => {
    const cards = [
      CharacterCardSchema.parse({
        id: FIRST_CHARACTER_ID,
        version: 1,
        canonicalName: '沈砚',
        displayName: '沈砚',
        aliasTable: [],
        identityLayer: { importance: 'protagonist' },
        voiceSampleLibrary: {
          positiveSamples: [
            { id: '019b0000-0000-7000-8000-000000000011', text: '台词一', isPositiveExample: true },
            { id: '019b0000-0000-7000-8000-000000000012', text: '台词二', isPositiveExample: true },
            { id: '019b0000-0000-7000-8000-000000000013', text: '台词三', isPositiveExample: true },
          ],
          negativeSamples: [],
        },
        relationLayer: [
          {
            id: RELATION_ID,
            targetCharacterId: SECOND_CHARACTER_ID,
            publicAttitude: '客气',
            trueAttitude: '戒备',
            trustLevel: -2,
            powerDifference: 1,
          },
        ],
      }),
      CharacterCardSchema.parse({
        id: SECOND_CHARACTER_ID,
        version: 1,
        canonicalName: '阿澜',
        displayName: '阿澜',
        aliasTable: [],
        identityLayer: { importance: 'supporting' },
        voiceSampleLibrary: {
          positiveSamples: [
            { id: '019b0000-0000-7000-8000-000000000011', text: '台词一', isPositiveExample: true },
            { id: '019b0000-0000-7000-8000-000000000012', text: '台词二', isPositiveExample: true },
            { id: '019b0000-0000-7000-8000-000000000013', text: '台词三', isPositiveExample: true },
          ],
          negativeSamples: [],
        },
      }),
    ];

    expect(characterOptionsFromCards(cards)).toEqual([
      { characterId: FIRST_CHARACTER_ID, canonicalName: '沈砚' },
      { characterId: SECOND_CHARACTER_ID, canonicalName: '阿澜' },
    ]);
    expect(characterNamesByIdFromCards(cards)).toEqual({
      [FIRST_CHARACTER_ID]: '沈砚',
      [SECOND_CHARACTER_ID]: '阿澜',
    });
    expect(relationshipInputsFromCards(cards)).toEqual([
      {
        relationId: RELATION_ID,
        sourceCharacterId: FIRST_CHARACTER_ID,
        targetCharacterId: SECOND_CHARACTER_ID,
        publicAttitude: '客气',
        trueAttitude: '戒备',
        trustLevel: -2,
        powerDifference: 1,
        startActId: null,
      },
    ]);
  });

  it('结构树场景单元按叙事顺序派生时间线与一致性场景表', () => {
    const nodes = [
      StructureNodeSchema.parse({
        nodeId: SECOND_SCENE_ID,
        parentNodeId: null,
        levelKind: 'scene',
        displayTitle: '第二场',
        summary: '',
        status: 'draft',
        narrativeOrder: 5,
        sceneFileRelativePath: null,
      }),
      StructureNodeSchema.parse({
        nodeId: FIRST_SCENE_ID,
        parentNodeId: null,
        levelKind: 'scene',
        displayTitle: '第一场',
        summary: '',
        status: 'draft',
        narrativeOrder: 2,
        sceneFileRelativePath: null,
      }),
    ];

    expect(timelineInputsFromNodes(nodes).map((event) => event.title)).toEqual(['第一场', '第二场']);
    expect(sceneTimelineEntriesFromNodes(nodes).map((entry) => entry.narrativeOrder)).toEqual([2, 5]);
  });

  it('AppShell 使用 --xi-* 主题变量并挂载完整面板入口', () => {
    const appShellSources = readdirSync(resolve(process.cwd(), 'src/features/app-shell'))
      .filter((fileName) => fileName.endsWith('.tsx'))
      .map((fileName) => readFileSync(resolve(process.cwd(), 'src/features/app-shell', fileName), 'utf8'))
      .join('\n');
    const appShellCss = readFileSync(resolve(process.cwd(), 'src/features/app-shell/AppShell.css'), 'utf8');

    for (const componentName of [
      'WorkspacePanel',
      'EditorPanel',
      'ContextPreviewPane',
      'CharacterCardPanel',
      'AiAssistantPanel',
      'OutlinePanel',
      'ReviewPanel',
      'HistoryPanel',
      'StatsPanel',
      'ExportPanel',
      'SettingsPanel',
      'WorldPanel',
      'ItemCardPanel',
      'LocationCardPanel',
      'FactionCardPanel',
      'TermCardPanel',
      'PromptTemplatePanel',
      'AutomationRulePanel',
      'ReviewReportPane',
      'DialoguePolishReview',
      'CardImportExportPanel',
      'PlotLinePanel',
      'OutlineGenerationPanel',
      'AnnotationEditorPane',
      'SettingNetworkGraph',
      'CharacterRelationshipGraph',
      'DualAxisTimeline',
      'AppearanceMatrixHeatmap',
      'PacingCurveChart',
    ]) {
      expect(appShellSources, componentName).toContain(componentName);
    }
    expect(appShellCss).toContain('var(--xi-accent)');
    expect(appShellCss).toContain('var(--xi-border)');
    expect(DEFAULT_SHELL_EDITOR_PAPER.paperColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(DEFAULT_SHELL_EXPORT_LAYOUT.includeToc).toBe(true);
  });

  it('关系变化事件回调从 AppShell 经角色卡面板透传到角色卡编辑器', () => {
    const appShellSource = readFileSync(resolve(process.cwd(), 'src/features/app-shell/AppShell.tsx'), 'utf8');
    const characterCardPanelSource = readFileSync(
      resolve(process.cwd(), 'src/features/characters/CharacterCardPanel.tsx'),
      'utf8',
    );
    for (const propName of ['relationEvents', 'onAddRelationEvent', 'onDeleteRelationEvent']) {
      expect(appShellSource, propName).toContain(propName);
      expect(characterCardPanelSource, propName).toContain(propName);
    }
  });

  it('面板折叠由受控 props 与回调驱动，不再持有本地折叠 state，并保留 aria-label 与 data 属性', () => {
    const appShellSources = readdirSync(resolve(process.cwd(), 'src/features/app-shell'))
      .filter((fileName) => fileName.endsWith('.tsx'))
      .map((fileName) => readFileSync(resolve(process.cwd(), 'src/features/app-shell', fileName), 'utf8'))
      .join('\n');
    const appShellSource = readFileSync(resolve(process.cwd(), 'src/features/app-shell/AppShell.tsx'), 'utf8');
    expect(appShellSource).not.toMatch(/const \[isLeftCollapsed,\s*setIsLeftCollapsed\]/);
    expect(appShellSource).not.toMatch(/const \[isRightCollapsed,\s*setIsRightCollapsed\]/);
    expect(appShellSource).toContain('leftCollapsed');
    expect(appShellSource).toContain('rightCollapsed');
    expect(appShellSource).toContain('onTogglePanelCollapsed');
    expect(appShellSources).toContain("aria-label={isLeftCollapsed ? '展开结构树' : '折叠结构树'}");
    expect(appShellSources).toContain("aria-label={isRightCollapsed ? '展开侧栏' : '折叠侧栏'}");
    expect(appShellSources).toContain('data-left-collapsed={isLeftCollapsed}');
    expect(appShellSources).toContain('data-right-collapsed={isRightCollapsed}');
  });
});
