import { useState } from 'react';
import type { CreationMode } from '../../core/workspace/project-model';
import type { NarrativePerson, ProjectLength, ProjectWizardConfig } from '../../core/workspace/project-wizard';
import type { ProjectTemplateId } from '../../core/workspace/project-templates';
import '../editor/feature-ui.css';
import {
  CREATION_MODE_OPTIONS,
  LANGUAGE_OPTIONS,
  NARRATIVE_PERSON_OPTIONS,
  PROJECT_LENGTH_OPTIONS,
  createInitialWizardForm,
  formatTargetWordCount,
  listAvailableTemplates,
  resolveVisibleTemplateId,
  submitWizardForm,
  validateWizardForm,
  type ProjectWizardFormState,
} from './project-wizard-ui';

export interface ProjectWizardPanelProps {
  readonly onConfirmWizard?: (config: ProjectWizardConfig) => void;
  readonly onCancel?: () => void;
  readonly disabled?: boolean;
}

export function ProjectWizardPanel({
  onConfirmWizard,
  onCancel,
  disabled = false,
}: ProjectWizardPanelProps) {
  const [form, setForm] = useState<ProjectWizardFormState>(createInitialWizardForm);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitIssues, setSubmitIssues] = useState<string[]>([]);

  const validation = validateWizardForm(form);
  const availableTemplates = listAvailableTemplates(form.creationMode);
  const activeTemplateId = resolveVisibleTemplateId(form.creationMode, form.templateId);
  const selectedTemplate = availableTemplates.find((template) => template.templateId === activeTemplateId);
  const previewResult = validation.valid ? submitWizardForm(form) : null;
  const previewConfig = previewResult !== null && previewResult.ok ? previewResult.config : null;

  const updateField = <FieldName extends keyof ProjectWizardFormState>(
    fieldName: FieldName,
    fieldValue: ProjectWizardFormState[FieldName],
  ) => {
    setSubmitIssues([]);
    setForm((previous) => ({ ...previous, [fieldName]: fieldValue }));
  };

  const changeCreationMode = (creationMode: CreationMode) => {
    setSubmitIssues([]);
    setForm((previous) => ({
      ...previous,
      creationMode,
      templateId: resolveVisibleTemplateId(creationMode, previous.templateId),
    }));
  };

  const confirmWizard = () => {
    const result = submitWizardForm(form);
    if (!result.ok) {
      setSubmitIssues(result.issues);
      return;
    }
    onConfirmWizard?.(result.config);
  };

  return (
    <section className="xi-feature-panel" aria-label="新建作品向导">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">新建作品</h2>
        <p className="xi-feature-panel__scope">F1.1 创作模式与结构模板</p>
      </header>

      <div className="xi-feature-section">
        <h3 className="xi-feature-section__title">基本信息</h3>
        <label>
          书名或剧名
          <input
            className="xi-feature-input"
            type="text"
            value={form.title}
            disabled={disabled}
            aria-invalid={validation.titleError !== null}
            placeholder="例如：长安夜雨"
            onChange={(changeEvent) => updateField('title', changeEvent.target.value)}
          />
        </label>
        {validation.titleError !== null && (
          <p className="xi-feature-alert" role="alert">{validation.titleError}</p>
        )}

        <div className="xi-feature-grid">
          <label>
            创作模式
            <select
              className="xi-feature-select"
              value={form.creationMode}
              disabled={disabled}
              onChange={(changeEvent) => changeCreationMode(changeEvent.target.value as CreationMode)}
            >
              {CREATION_MODE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label>
            作品语言
            <select
              className="xi-feature-select"
              value={form.language}
              disabled={disabled}
              onChange={(changeEvent) => updateField('language', changeEvent.target.value)}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
        {validation.languageError !== null && (
          <p className="xi-feature-alert" role="alert">{validation.languageError}</p>
        )}
      </div>

      <div className="xi-feature-section">
        <h3 className="xi-feature-section__title">结构模板</h3>
        <p className="xi-feature-section__hint">
          共 <span className="xi-numeric">{availableTemplates.length}</span> 套模板；正文后缀为
          <span className="xi-numeric"> {selectedTemplate?.defaultSceneFileExtension ?? '.md'} </span>
          ，格式预设为 <span className="xi-numeric">{selectedTemplate?.defaultFormatPresetId ?? 'novel-default'}</span>
        </p>
        <div className="xi-feature-grid">
          {availableTemplates.map((template) => {
            const selected = template.templateId === activeTemplateId;
            return (
              <button
                key={template.templateId}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                className={`xi-feature-card xi-feature-button${selected ? ' xi-feature-button--active' : ''}`}
                onClick={() => updateField('templateId', template.templateId as ProjectTemplateId)}
              >
                <span className="xi-feature-card__title">{template.displayName}</span>
                <span className="xi-feature-section__hint">{template.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="xi-feature-section">
        <button
          type="button"
          className="xi-feature-button"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((previous) => !previous)}
        >
          {showAdvanced ? '收起高级选项' : '展开高级选项'}
        </button>
        {showAdvanced && (
          <>
            <div className="xi-feature-grid">
              <label>
                叙事人称
                <select
                  className="xi-feature-select"
                  value={form.narrativePerson}
                  disabled={disabled}
                  onChange={(changeEvent) => updateField('narrativePerson', changeEvent.target.value as NarrativePerson)}
                >
                  {NARRATIVE_PERSON_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label>
                篇幅
                <select
                  className="xi-feature-select"
                  value={form.length}
                  disabled={disabled}
                  onChange={(changeEvent) => updateField('length', changeEvent.target.value as ProjectLength)}
                >
                  {PROJECT_LENGTH_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label>
                目标字数（留空按篇幅推导）
                <input
                  className="xi-feature-input"
                  type="text"
                  inputMode="numeric"
                  value={form.targetWordCount}
                  disabled={disabled}
                  aria-invalid={validation.targetWordCountError !== null}
                  onChange={(changeEvent) => updateField('targetWordCount', changeEvent.target.value)}
                />
              </label>
              <label>
                标签（逗号分隔）
                <input
                  className="xi-feature-input"
                  type="text"
                  value={form.tagsText}
                  disabled={disabled}
                  placeholder="悬疑，唐代"
                  onChange={(changeEvent) => updateField('tagsText', changeEvent.target.value)}
                />
              </label>
            </div>
            {validation.targetWordCountError !== null && (
              <p className="xi-feature-alert" role="alert">{validation.targetWordCountError}</p>
            )}
            <label>
              作品简介
              <textarea
                className="xi-feature-input"
                rows={3}
                value={form.summary}
                disabled={disabled}
                onChange={(changeEvent) => updateField('summary', changeEvent.target.value)}
              />
            </label>
          </>
        )}
      </div>

      {previewConfig !== null && (
        <p className="xi-feature-note">
          预设目标字数 <span className="xi-numeric">{formatTargetWordCount(previewConfig.targetWordCount)}</span> 字 ·
          格式预设 <span className="xi-numeric">{previewConfig.defaultFormatPresetId}</span> ·
          正文后缀 <span className="xi-numeric">{previewConfig.sceneFileExtension}</span>
        </p>
      )}

      {submitIssues.length > 0 && (
        <p className="xi-feature-alert" role="alert">{submitIssues.join('；')}</p>
      )}

      <div className="xi-feature-actions">
        <button
          type="button"
          className="xi-feature-button xi-feature-button--active"
          disabled={disabled || !validation.valid}
          onClick={confirmWizard}
        >
          创建作品
        </button>
        {onCancel !== undefined && (
          <button type="button" className="xi-feature-button" disabled={disabled} onClick={onCancel}>
            取消
          </button>
        )}
      </div>
    </section>
  );
}
