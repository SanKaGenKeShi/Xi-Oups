import {
  PromptTemplateSchema,
  renderPromptTemplate,
  validatePromptTemplate,
  type PromptTemplate,
} from '../../core/ai/prompt-template';
import { wrapManuscriptForPrompt } from '../../core/context/prompt-guard';

export interface PromptTemplateValidationView {
  readonly isValid: boolean;
  readonly unknownVariableNames: readonly string[];
  readonly hasManuscriptVariable: boolean;
  readonly reason: string | null;
}

/** 正文只作为 ManuscriptText 的值进入包装流程，绝不参与模板字符串编译。 */
export function inspectPromptTemplate(
  template: PromptTemplate,
): PromptTemplateValidationView {
  const parsed = PromptTemplateSchema.safeParse(template);
  if (!parsed.success) {
    return {
      isValid: false,
      unknownVariableNames: [],
      hasManuscriptVariable: false,
      reason: parsed.error.message,
    };
  }
  try {
    const validation = validatePromptTemplate(parsed.data);
    return {
      isValid: validation.isValid,
      unknownVariableNames: validation.unknownVariableNames,
      hasManuscriptVariable: true,
      reason: validation.isValid ? null : '模板含未声明变量',
    };
  } catch (error) {
    return {
      isValid: false,
      unknownVariableNames: [],
      hasManuscriptVariable: false,
      reason: error instanceof Error ? error.message : '模板校验失败',
    };
  }
}

export interface PromptPreviewInput {
  readonly template: PromptTemplate;
  readonly variableValues: Readonly<Record<string, string>>;
  readonly manuscriptText: string;
}

export function previewRenderedPrompt(input: PromptPreviewInput): {
  readonly systemPrompt: string;
  readonly manuscriptWrapperDelimiter: string | null;
  readonly error: string | null;
} {
  const guardedManuscript = input.template.wrapManuscriptWithDelimiter
    ? wrapManuscriptForPrompt(input.manuscriptText)
    : null;
  try {
    const rendered = renderPromptTemplate(
      input.template,
      { ...input.variableValues },
      guardedManuscript,
    );
    return {
      systemPrompt: rendered.systemPrompt,
      manuscriptWrapperDelimiter: rendered.manuscriptWrapperDelimiter,
      error: null,
    };
  } catch (error) {
    return {
      systemPrompt: '',
      manuscriptWrapperDelimiter: null,
      error: error instanceof Error ? error.message : '提示词渲染失败',
    };
  }
}
