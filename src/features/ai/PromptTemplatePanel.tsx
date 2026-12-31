import { useMemo, useState } from 'react';
import type { PromptTemplate } from '../../core/ai/prompt-template';
import {
  inspectPromptTemplate,
  previewRenderedPrompt,
} from './prompt-template-ui';
import './ai-ui.css';

export interface PromptTemplatePanelProps {
  readonly templates: readonly PromptTemplate[];
  readonly selectedTemplateId?: string | null;
  readonly currentProjectId: string | null;
  readonly disabled?: boolean;
  readonly onSelectTemplate?: (templateId: string) => void;
  readonly onSaveTemplate?: (template: PromptTemplate) => void;
  readonly onRenderPreview?: (systemPrompt: string, delimiter: string | null) => void;
}

function placeholderTemplate(projectId: string | null): PromptTemplate {
  return {
    templateId: 'draft-prompt-template',
    displayName: '新提示词预设',
    slotId: 'continue-prose',
    projectId,
    systemPrompt: '依据场景卡续写 {{SceneSummary}}，保持 {{CharacterName}} 的既定口吻。\n{{ManuscriptText}}',
    styleConstraints: ['不改动已定稿正文'],
    allowedVariables: ['SceneSummary', 'CharacterName', 'ManuscriptText'],
    wrapManuscriptWithDelimiter: true,
    neutralizeRoleMarkers: true,
  };
}

export function PromptTemplatePanel({
  templates,
  selectedTemplateId,
  currentProjectId,
  disabled = false,
  onSelectTemplate,
  onSaveTemplate,
  onRenderPreview,
}: PromptTemplatePanelProps) {
  const selectedTemplate = useMemo(
    () => templates.find((template) => template.templateId === selectedTemplateId) ?? templates[0] ?? null,
    [templates, selectedTemplateId],
  );
  const [draft, setDraft] = useState<PromptTemplate | null>(selectedTemplate);
  const [showRendered, setShowRendered] = useState(false);
  const [variableText, setVariableText] = useState('');
  const [manuscriptText, setManuscriptText] = useState('');

  const activeTemplate = draft ?? (selectedTemplate !== null ? selectedTemplate : placeholderTemplate(currentProjectId));
  const validation = inspectPromptTemplate(activeTemplate);
  const variables = useMemo(() => {
    const parsed: Record<string, string> = {};
    for (const line of variableText.split('\n')) {
      const separatorIndex = line.indexOf('=');
      if (separatorIndex > 0) {
        const key = line.slice(0, separatorIndex).trim();
        parsed[key] = line.slice(separatorIndex + 1).trim();
      }
    }
    return parsed;
  }, [variableText]);
  const rendered = useMemo(
    () =>
      showRendered
        ? previewRenderedPrompt({
            template: activeTemplate,
            variableValues: variables,
            manuscriptText,
          })
        : null,
    [showRendered, activeTemplate, variables, manuscriptText],
  );

  const projectTemplates = templates.filter(
    (template) => template.projectId === null || template.projectId === currentProjectId,
  );

  const updateDraft = (patch: Partial<PromptTemplate>) => {
    setDraft({ ...activeTemplate, ...patch });
  };

  return (
    <section className="ai-ui" aria-label="自定义提示词">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>F8.9 自定义提示词</h3>
          <span className="ai-ui__badge ai-ui__badge--within">
            {validation.isValid ? '变量校验通过' : '变量校验未通过'}
          </span>
        </div>
        <p className="ai-ui__hint">
          项目级预设与全局预设共用一份模板契约；正文仅通过 <code>{'{{ManuscriptText}}'}</code> 变量传入，不参与模板编译。
        </p>
        <ul className="ai-ui__list">
          {projectTemplates.map((template) => (
            <li className="ai-ui__item" key={template.templateId}>
              <div className="ai-ui__item-header">
                <strong>{template.displayName}</strong>
                <span className={`ai-ui__badge${template.projectId === null ? '' : ' ai-ui__badge--included'}`}>
                  {template.projectId === null ? '全局预设' : '项目级预设'}
                </span>
              </div>
              <div className="ai-ui__actions">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={activeTemplate.templateId === template.templateId}
                  onClick={() => {
                    onSelectTemplate?.(template.templateId);
                    setDraft(template);
                  }}
                >
                  载入此预设
                </button>
                <span className="ai-ui__hint">
                  任务槽位 <span className="xi-numeric">{template.slotId}</span> · 允许变量 <span className="xi-numeric">{template.allowedVariables.length}</span> 个
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>编辑预设</h3>
          <span className="ai-ui__hint">
            允许变量：<span className="xi-numeric">{activeTemplate.allowedVariables.length}</span> 个
          </span>
        </div>
        <label>
          预设名称
          <input
            type="text"
            aria-label="提示词预设名称"
            value={activeTemplate.displayName}
            disabled={disabled}
            onChange={(event) => updateDraft({ displayName: event.target.value })}
          />
        </label>
        <label>
          系统提示词（仅受控配置可含占位符）
          <textarea
            aria-label="系统提示词"
            rows={4}
            value={activeTemplate.systemPrompt}
            disabled={disabled}
            onChange={(event) => updateDraft({ systemPrompt: event.target.value })}
          />
        </label>
        <label>
          风格约束（每行一条）
          <textarea
            aria-label="风格约束"
            rows={2}
            value={activeTemplate.styleConstraints.join('\n')}
            disabled={disabled}
            onChange={(event) =>
              updateDraft({
                styleConstraints: event.target.value
                  .split('\n')
                  .map((line) => line.trim())
                  .filter((line) => line.length > 0),
              })
            }
          />
        </label>
        <label>
          允许变量（逗号分隔，须含 ManuscriptText）
          <input
            type="text"
            aria-label="允许变量"
            className="xi-numeric"
            value={activeTemplate.allowedVariables.join(', ')}
            disabled={disabled}
            onChange={(event) =>
              updateDraft({
                allowedVariables: event.target.value
                  .split(',')
                  .map((name) => name.trim())
                  .filter((name) => name.length > 0),
              })
            }
          />
        </label>
        <div className="ai-ui__actions">
          <label>
            <input
              type="checkbox"
              checked={activeTemplate.wrapManuscriptWithDelimiter}
              disabled={disabled}
              onChange={(event) => updateDraft({ wrapManuscriptWithDelimiter: event.target.checked })}
            />
            高熵分隔符包裹正文
          </label>
          <label>
            <input
              type="checkbox"
              checked={activeTemplate.neutralizeRoleMarkers}
              disabled={disabled}
              onChange={(event) => updateDraft({ neutralizeRoleMarkers: event.target.checked })}
            />
            中性化角色分隔符
          </label>
        </div>
        {!validation.isValid && (
          <p className="ai-ui__badge ai-ui__badge--over">
            校验未通过：{validation.reason ?? validation.unknownVariableNames.join('、')}
          </p>
        )}
        <div className="ai-ui__actions">
          <button
            type="button"
            disabled={disabled || !validation.isValid || onSaveTemplate === undefined}
            onClick={() => onSaveTemplate?.(activeTemplate)}
          >
            保存项目级预设
          </button>
          <button type="button" disabled={disabled} onClick={() => setShowRendered((previous) => !previous)}>
            {showRendered ? '收起渲染预览' : '展开渲染预览'}
          </button>
        </div>
      </div>

      {showRendered && (
        <div className="ai-ui__section">
          <h3>渲染预览</h3>
          <p className="ai-ui__hint">变量值按「变量名=值」逐行填写；正文仅作纯文本替换。</p>
          <textarea
            aria-label="模板变量值"
            rows={3}
            placeholder={'SceneSummary=夜雨对峙\nCharacterName=沈砚'}
            value={variableText}
            disabled={disabled}
            onChange={(event) => setVariableText(event.target.value)}
          />
          <textarea
            aria-label="正文输入"
            rows={3}
            placeholder="待包裹的正文纯文本"
            value={manuscriptText}
            disabled={disabled}
            onChange={(event) => setManuscriptText(event.target.value)}
          />
          {rendered?.error !== null && rendered !== null && (
            <p className="ai-ui__badge ai-ui__badge--over">{rendered.error}</p>
          )}
          {rendered?.error === null && rendered !== null && (
            <>
              <p className="ai-ui__segment-text">{rendered.systemPrompt}</p>
              <p className="ai-ui__hint">
                分隔符：{rendered.manuscriptWrapperDelimiter === null ? '未启用' : <span className="xi-numeric">{rendered.manuscriptWrapperDelimiter}</span>}
              </p>
              <button
                type="button"
                disabled={disabled || onRenderPreview === undefined}
                onClick={() => onRenderPreview?.(rendered.systemPrompt, rendered.manuscriptWrapperDelimiter)}
              >
                提交预览结果
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
