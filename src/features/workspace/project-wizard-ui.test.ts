import { describe, expect, it } from 'vitest';
import { buildProjectWizardConfig } from '../../core/workspace/project-wizard';
import { getProjectTemplate, listProjectTemplates } from '../../core/workspace/project-templates';
import {
  CREATION_MODE_OPTIONS,
  LANGUAGE_OPTIONS,
  NARRATIVE_PERSON_OPTIONS,
  PROJECT_LENGTH_OPTIONS,
  buildWizardInput,
  createInitialWizardForm,
  formatTargetWordCount,
  listAvailableTemplates,
  parseTagsText,
  resolveVisibleTemplateId,
  submitWizardForm,
  validateWizardForm,
  type ProjectWizardFormState,
} from './project-wizard-ui';

const VALID_PROJECT_ID = '01900000-0000-7000-8000-000000000092';

function createForm(patch: Partial<ProjectWizardFormState> = {}): ProjectWizardFormState {
  return { ...createInitialWizardForm(), title: '长安夜雨', ...patch };
}

describe('五套模板与表单选项', () => {
  it('listProjectTemplates 提供五套内置模板且可按模式分层', () => {
    expect(listProjectTemplates()).toHaveLength(5);
    expect(listAvailableTemplates('screenplay').map((template) => template.templateId)).toEqual([
      'film-screenplay',
      'tv-series',
    ]);
    expect(listAvailableTemplates('novel').every(
      (template) => template.defaultSceneFileExtension === '.md',
    )).toBe(true);
    expect(listAvailableTemplates('hybrid')).toHaveLength(5);
  });

  it('切换创作模式时自动收敛到可见模板', () => {
    expect(resolveVisibleTemplateId('screenplay', 'three-act')).toBe('film-screenplay');
    expect(resolveVisibleTemplateId('novel', 'tv-series')).toBe('three-act');
    expect(getProjectTemplate('film-screenplay')?.displayName).toBe('电影剧本');
  });

  it('选项覆盖创作模式、人称、篇幅与语言', () => {
    expect(CREATION_MODE_OPTIONS.map((option) => option.value)).toEqual(['novel', 'screenplay', 'hybrid']);
    expect(NARRATIVE_PERSON_OPTIONS).toHaveLength(4);
    expect(PROJECT_LENGTH_OPTIONS).toHaveLength(4);
    expect(LANGUAGE_OPTIONS.some((option) => option.value === 'zh-CN')).toBe(true);
  });
});

describe('表单校验与配置输出', () => {
  it('空白书名、非整数目标字数与空语言均给出中文错误', () => {
    const invalid = validateWizardForm(createForm({
      title: '   ',
      targetWordCount: '12.5',
      language: '  ',
    }));
    expect(invalid.valid).toBe(false);
    expect(invalid.titleError).toBe('请输入书名或剧名');
    expect(invalid.targetWordCountError).toBe('目标字数须为非负整数');
    expect(invalid.languageError).toBe('请选择作品语言');
  });

  it('2 字中文书名与中文标签输出合法 ProjectWizardConfig', () => {
    const result = submitWizardForm(createForm({
      title: '灯',
      creationMode: 'novel',
      templateId: 'three-act',
      narrativePerson: 'first',
      length: 'serial',
      tagsText: '悬疑，唐代、夜雨',
      summary: '长安夜雨中的旧案',
    }));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(buildProjectWizardConfig(VALID_PROJECT_ID, buildWizardInput(createForm({
      title: '灯',
      templateId: 'three-act',
      length: 'serial',
      tagsText: '悬疑，唐代、夜雨',
      summary: '长安夜雨中的旧案',
    }))).ok).toBe(true);
    expect(result.config.title).toBe('灯');
    expect(result.config.targetWordCount).toBe(600000);
    expect(result.config.defaultFormatPresetId).toBe('novel-default');
    expect(result.config.sceneFileExtension).toBe('.md');
    expect(result.config.narrativePerson).toBe('first');
    expect(result.config.tags).toEqual(['悬疑', '唐代', '夜雨']);
    expect(result.config.summary).toBe('长安夜雨中的旧案');
  });

  it('电影剧本模板输出 .fountain 与 film-screenplay 预设', () => {
    const result = submitWizardForm(createForm({
      creationMode: 'screenplay',
      templateId: 'film-screenplay',
      targetWordCount: '42000',
    }));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.config.targetWordCount).toBe(42000);
    expect(result.config.defaultFormatPresetId).toBe('film-screenplay');
    expect(result.config.sceneFileExtension).toBe('.fountain');
  });

  it('提交失败时给出可直接展示的中文问题清单', () => {
    const result = submitWizardForm(createForm({ title: '', targetWordCount: '-1' }));
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.issues).toEqual(['请输入书名或剧名', '目标字数须为非负整数']);
  });

  it('标签解析忽略空白项，目标字数使用中文千分位展示', () => {
    expect(parseTagsText(' 悬疑 ， , 唐代\n夜雨 ')).toEqual(['悬疑', '唐代', '夜雨']);
    expect(formatTargetWordCount(600000)).toBe('600,000');
  });
});
