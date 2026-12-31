import { v7 } from 'uuid';
import type { CreationMode } from '../../core/workspace/project-model';
import {
  buildProjectWizardConfig,
  type NarrativePerson,
  type ProjectLength,
  type ProjectWizardConfig,
  type ProjectWizardInput,
} from '../../core/workspace/project-wizard';
import {
  getProjectTemplate,
  listProjectTemplates,
  type ProjectTemplate,
  type ProjectTemplateId,
} from '../../core/workspace/project-templates';

export const CREATION_MODE_OPTIONS = [
  { value: 'novel', label: '小说' },
  { value: 'screenplay', label: '剧本' },
  { value: 'hybrid', label: '混合' },
] as const satisfies readonly { readonly value: CreationMode; readonly label: string }[];

export const NARRATIVE_PERSON_OPTIONS = [
  { value: 'first', label: '第一人称' },
  { value: 'third_limited', label: '第三人称限知' },
  { value: 'third_omniscient', label: '第三人称全知' },
  { value: 'second', label: '第二人称' },
] as const satisfies readonly { readonly value: NarrativePerson; readonly label: string }[];

export const PROJECT_LENGTH_OPTIONS = [
  { value: 'short', label: '短篇' },
  { value: 'medium', label: '中篇' },
  { value: 'long', label: '长篇' },
  { value: 'serial', label: '连载' },
] as const satisfies readonly { readonly value: ProjectLength; readonly label: string }[];

export const LANGUAGE_OPTIONS = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁体中文' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語' },
] as const satisfies readonly { readonly value: string; readonly label: string }[];

export interface ProjectWizardFormState {
  title: string;
  creationMode: CreationMode;
  templateId: ProjectTemplateId;
  narrativePerson: NarrativePerson;
  length: ProjectLength;
  language: string;
  targetWordCount: string;
  summary: string;
  tagsText: string;
}

export interface ProjectWizardValidation {
  valid: boolean;
  titleError: string | null;
  targetWordCountError: string | null;
  languageError: string | null;
  template: ProjectTemplate | undefined;
}

export type ProjectWizardSubmitResult =
  | { ok: true; config: ProjectWizardConfig }
  | { ok: false; issues: string[] };

export function createInitialWizardForm(): ProjectWizardFormState {
  return {
    title: '',
    creationMode: 'novel',
    templateId: 'blank',
    narrativePerson: 'third_limited',
    length: 'medium',
    language: 'zh-CN',
    targetWordCount: '',
    summary: '',
    tagsText: '',
  };
}

// 模板名称按创作模式分层展示，非剧本模式不出现 .fountain 模板。
export function listAvailableTemplates(creationMode: CreationMode): readonly ProjectTemplate[] {
  const allTemplates = listProjectTemplates();
  if (creationMode === 'screenplay') {
    return allTemplates.filter((template) => template.defaultSceneFileExtension === '.fountain');
  }
  if (creationMode === 'novel') {
    return allTemplates.filter((template) => template.defaultSceneFileExtension === '.md');
  }
  return allTemplates;
}

export function resolveVisibleTemplateId(
  creationMode: CreationMode,
  currentTemplateId: ProjectTemplateId,
): ProjectTemplateId {
  const available = listAvailableTemplates(creationMode);
  return available.some((template) => template.templateId === currentTemplateId)
    ? currentTemplateId
    : (available[0]?.templateId ?? 'blank');
}

export function parseTagsText(tagsText: string): string[] {
  return tagsText
    .split(/[,，、\n]/)
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

export function validateWizardForm(form: ProjectWizardFormState): ProjectWizardValidation {
  const trimmedTitle = form.title.trim();
  const titleError = trimmedTitle.length === 0 ? '请输入书名或剧名' : null;

  let targetWordCountError: string | null = null;
  if (form.targetWordCount.trim().length > 0) {
    const parsedCount = Number(form.targetWordCount.trim());
    if (!Number.isInteger(parsedCount) || parsedCount < 0) {
      targetWordCountError = '目标字数须为非负整数';
    }
  }
  const languageError = form.language.trim().length === 0 ? '请选择作品语言' : null;
  const visibleTemplateId = resolveVisibleTemplateId(form.creationMode, form.templateId);
  const template = getProjectTemplate(visibleTemplateId);
  const templateError = template === undefined ? '请选择有效的结构模板' : null;

  return {
    valid: titleError === null && targetWordCountError === null && languageError === null && templateError === null,
    titleError,
    targetWordCountError,
    languageError: languageError ?? templateError,
    template,
  };
}

export function buildWizardInput(form: ProjectWizardFormState): ProjectWizardInput {
  const input: ProjectWizardInput = {
    title: form.title.trim(),
    creationMode: form.creationMode,
    templateId: resolveVisibleTemplateId(form.creationMode, form.templateId),
    narrativePerson: form.narrativePerson,
    length: form.length,
    language: form.language.trim(),
  };
  const trimmedWordCount = form.targetWordCount.trim();
  if (trimmedWordCount.length > 0) {
    input.targetWordCount = Number(trimmedWordCount);
  }
  const trimmedSummary = form.summary.trim();
  if (trimmedSummary.length > 0) {
    input.summary = trimmedSummary;
  }
  const tags = parseTagsText(form.tagsText);
  if (tags.length > 0) {
    input.tags = tags;
  }
  return input;
}

export function submitWizardForm(form: ProjectWizardFormState): ProjectWizardSubmitResult {
  const validation = validateWizardForm(form);
  if (!validation.valid) {
    const issues = [validation.titleError, validation.targetWordCountError, validation.languageError]
      .filter((issue): issue is string => issue !== null);
    return { ok: false, issues };
  }
  return buildProjectWizardConfig(v7(), buildWizardInput(form));
}

export function formatTargetWordCount(targetWordCount: number): string {
  return new Intl.NumberFormat('zh-CN').format(targetWordCount);
}
