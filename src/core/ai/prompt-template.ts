import { z } from "zod";
import {
  renderTemplate,
  validateTemplateVariables,
  type TemplateVariableValidation,
} from "../context/prompt-guard";

export const PromptTemplateSchema = z.strictObject({
  templateId: z.string().min(1),
  displayName: z.string().min(1),
  slotId: z.string().min(1),
  projectId: z.string().min(1).nullable(),
  systemPrompt: z.string().min(1),
  styleConstraints: z.array(z.string().min(1)).max(12),
  allowedVariables: z.array(z.string().regex(/^[A-Za-z0-9_]+$/)).min(1),
  wrapManuscriptWithDelimiter: z.boolean(),
  neutralizeRoleMarkers: z.boolean(),
});
export type PromptTemplate = z.infer<typeof PromptTemplateSchema>;

export const RenderedPromptSchema = z.strictObject({
  systemPrompt: z.string(),
  manuscriptWrapperDelimiter: z.string().nullable(),
  wrappedManuscriptText: z.string().nullable(),
});
export type RenderedPrompt = z.infer<typeof RenderedPromptSchema>;

/**
 * 正文只作为 {{ManuscriptText}} 变量的值插入，不参与占位符编译；
 * 高熵分隔符与角色标记中性化由 prompt-guard 提供，模板层只声明是否启用。
 */
export class PromptTemplateRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromptTemplateRenderError";
  }
}

export function validatePromptTemplate(
  template: PromptTemplate,
): TemplateVariableValidation {
  const parsed = PromptTemplateSchema.parse(template);
  if (!parsed.allowedVariables.includes("ManuscriptText")) {
    throw new PromptTemplateRenderError("提示词模板必须声明 ManuscriptText 变量以隔离正文");
  }
  return validateTemplateVariables(
    `${parsed.systemPrompt}\n${parsed.styleConstraints.join("\n")}`,
    parsed.allowedVariables,
  );
}

export function renderPromptTemplate(
  template: PromptTemplate,
  variables: Record<string, string>,
  guardedManuscript: { readonly delimiter: string; readonly wrappedText: string } | null,
): RenderedPrompt {
  const parsed = PromptTemplateSchema.parse(template);
  const validation = validatePromptTemplate(parsed);
  if (!validation.isValid) {
    throw new PromptTemplateRenderError(
      `提示词模板包含未声明变量：${validation.unknownVariableNames.join(", ")}`,
    );
  }
  if (parsed.wrapManuscriptWithDelimiter && guardedManuscript === null) {
    throw new PromptTemplateRenderError("模板要求高熵分隔符包裹正文，但未提供包装结果");
  }
  if (guardedManuscript !== null && !parsed.wrapManuscriptWithDelimiter) {
    throw new PromptTemplateRenderError("已包装正文的模板必须启用 wrapManuscriptWithDelimiter");
  }
  if (guardedManuscript !== null && !guardedManuscript.wrappedText.startsWith(guardedManuscript.delimiter)) {
    throw new PromptTemplateRenderError("正文包装结果缺少高熵分隔符前缀");
  }

  const mergedValues = { ...variables };
  if (guardedManuscript !== null) {
    mergedValues.ManuscriptText = guardedManuscript.wrappedText;
  }
  if (Object.hasOwn(mergedValues, "ManuscriptText") && mergedValues.ManuscriptText.length === 0) {
    throw new PromptTemplateRenderError("ManuscriptText 正文变量不能为空");
  }

  // 模板字符串本身由受控配置提供，正文值只做纯文本替换且绝不二次解析。
  const rendered = renderTemplate(parsed.systemPrompt, mergedValues, parsed.allowedVariables);
  return RenderedPromptSchema.parse({
    systemPrompt: rendered,
    manuscriptWrapperDelimiter: guardedManuscript?.delimiter ?? null,
    wrappedManuscriptText: guardedManuscript?.wrappedText ?? null,
  });
}
