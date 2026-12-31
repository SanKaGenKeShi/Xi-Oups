import { useState } from 'react';
import type { ThemeName } from '../app-state/store-types';
import { detectHotkeyConflicts, type KeymapBinding } from '../interaction';
import { describeKeymapConflicts, type KeymapBindingView } from '../editor/editor-ui';
import '../editor/feature-ui.css';

export interface EditorPaperSettings {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly paperColor: string;
  readonly pageWidth: number;
}

export interface CredentialProviderStatus {
  readonly providerId: string;
  readonly displayName: string;
  readonly status: 'configured' | 'missing' | 'error';
  readonly fingerprint?: string;
}

export interface SettingsPanelProps {
  readonly themeName: ThemeName;
  readonly editorPaper: EditorPaperSettings;
  readonly keymapBindings: readonly KeymapBindingView[];
  readonly credentialProviders: readonly CredentialProviderStatus[];
  readonly onThemeChange: (themeName: ThemeName) => void;
  readonly onEditorPaperChange: (paper: EditorPaperSettings) => void;
  readonly onKeymapBindingChange: (commandId: string, hotkey: string) => void;
  readonly onCredentialManageRequested: (providerId: string) => void;
  readonly onIntegrityCheckRequested?: () => void;
  readonly onTestProviderConnection?: (providerId: string, baseUrl?: string) => void;
  readonly onCustomBaseUrlChange?: (providerId: string, baseUrl: string) => void;
  readonly onPersistKeymap?: (bindings: readonly KeymapBindingView[]) => void;
  readonly onPersistEditorPaper?: (paper: EditorPaperSettings) => void;
}

type SettingsSectionId = 'appearance' | 'keymap' | 'credentials' | 'maintenance';

/** 只允许 https，避免前端把 provider 请求指向明文或非主进程端点。 */
function isValidHttpsBaseUrl(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

function credentialStatusLabel(status: CredentialProviderStatus['status']): string {
  switch (status) {
    case 'configured':
      return '已配置';
    case 'error':
      return '异常';
    case 'missing':
      return '未配置';
  }
}

function credentialStatusBadgeClass(status: CredentialProviderStatus['status']): string {
  switch (status) {
    case 'error':
      return ' xi-feature-badge--error';
    case 'configured':
      return ' xi-feature-badge--active';
    case 'missing':
      return '';
  }
}

export function SettingsPanel({
  themeName,
  editorPaper,
  keymapBindings,
  credentialProviders,
  onThemeChange,
  onEditorPaperChange,
  onKeymapBindingChange,
  onCredentialManageRequested,
  onIntegrityCheckRequested,
  onTestProviderConnection,
  onCustomBaseUrlChange,
  onPersistKeymap,
  onPersistEditorPaper,
}: SettingsPanelProps) {
  const [draftHotkeys, setDraftHotkeys] = useState<Readonly<Record<string, string>>>({});
  const [customBaseUrlByProvider, setCustomBaseUrlByProvider] = useState<Readonly<Record<string, string>>>({});
  const [baseUrlValidationMessage, setBaseUrlValidationMessage] = useState<string | null>(null);
  // 展开状态仅存于本次界面会话，不写入设置表或项目目录。
  const [expandedSections, setExpandedSections] = useState<Readonly<Record<SettingsSectionId, boolean>>>({
    appearance: false,
    keymap: false,
    credentials: false,
    maintenance: false,
  });

  const toggleSection = (sectionId: SettingsSectionId) => {
    setExpandedSections((previous) => ({ ...previous, [sectionId]: !previous[sectionId] }));
  };

  const effectiveBindings: readonly KeymapBindingView[] = keymapBindings.map((binding) => ({
    ...binding,
    hotkey: draftHotkeys[binding.commandId] ?? binding.hotkey,
  }));
  // 冲突检测复用 interaction 的解析与签名，避免设置界面另写一套快捷键比较语义。
  const conflictViews = describeKeymapConflicts(
    effectiveBindings,
    detectHotkeyConflicts(
      effectiveBindings.map((binding): KeymapBinding => ({
        commandId: binding.commandId,
        hotkey: binding.hotkey,
      })),
    ),
  );
  const configuredProviderCount = credentialProviders.filter(
    (provider) => provider.status === 'configured',
  ).length;

  const handleEditorPaperChange = (nextPaper: EditorPaperSettings) => {
    onEditorPaperChange(nextPaper);
    onPersistEditorPaper?.(nextPaper);
  };

  const handleKeymapBindingChange = (commandId: string, hotkey: string) => {
    onKeymapBindingChange(commandId, hotkey);
    onPersistKeymap?.(
      effectiveBindings.map((binding) =>
        binding.commandId === commandId ? { ...binding, hotkey } : binding,
      ),
    );
  };

  const handleCustomBaseUrlChange = (providerId: string, baseUrl: string) => {
    setCustomBaseUrlByProvider((previous) => ({ ...previous, [providerId]: baseUrl }));
    setBaseUrlValidationMessage(
      baseUrl.trim().length === 0 || isValidHttpsBaseUrl(baseUrl.trim())
        ? null
        : '自定义 Base URL 必须为 https:// 地址',
    );
    if (baseUrl.trim().length === 0 || isValidHttpsBaseUrl(baseUrl.trim())) {
      onCustomBaseUrlChange?.(providerId, baseUrl.trim());
    }
  };

  return (
    <section className="xi-feature-panel" aria-label="系统与设置">
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">系统与设置</h2>
        <p className="xi-feature-panel__scope">F12 系统与数据</p>
      </header>

      <section className="xi-feature-section" aria-label="外观主题">
        <h3 className="xi-feature-section__title">外观主题</h3>
        <div className="xi-feature-toolbar" role="group" aria-label="主题选择">
          <button
            className={`xi-feature-button${themeName === 'light' ? ' xi-feature-button--active' : ''}`}
            type="button"
            aria-pressed={themeName === 'light'}
            onClick={() => onThemeChange('light')}
          >
            浅色主题
          </button>
          <button
            className={`xi-feature-button${themeName === 'dark' ? ' xi-feature-button--active' : ''}`}
            type="button"
            aria-pressed={themeName === 'dark'}
            onClick={() => onThemeChange('dark')}
          >
            深色主题
          </button>
        </div>
      </section>

      <section className="xi-feature-section" aria-label="编辑器纸面与字号行距">
        <h3 className="xi-feature-section__title">编辑器纸面与字号行距</h3>
        <div className="xi-feature-toolbar">
          <label htmlFor="xi-settings-font-size">字号（px）</label>
          <input
            id="xi-settings-font-size"
            className="xi-feature-input xi-numeric"
            type="number"
            min={12}
            max={32}
            value={editorPaper.fontSize}
            onChange={(event) =>
              handleEditorPaperChange({ ...editorPaper, fontSize: Number(event.target.value) })
            }
          />
          <label htmlFor="xi-settings-line-height">行距</label>
          <input
            id="xi-settings-line-height"
            className="xi-feature-input xi-numeric"
            type="number"
            step={0.1}
            min={1}
            max={3}
            value={editorPaper.lineHeight}
            onChange={(event) =>
              handleEditorPaperChange({ ...editorPaper, lineHeight: Number(event.target.value) })
            }
          />
          <label htmlFor="xi-settings-paper-color">纸色</label>
          <input
            id="xi-settings-paper-color"
            type="color"
            value={editorPaper.paperColor}
            onChange={(event) =>
              handleEditorPaperChange({ ...editorPaper, paperColor: event.target.value })
            }
          />
        </div>
      </section>

      <section className="xi-feature-section" aria-label="AI 密钥状态概览">
        <div className="xi-feature-card__title">
          <h3 className="xi-feature-section__title">AI 密钥状态概览</h3>
          <span className="xi-feature-badge xi-numeric">
            已配置 {configuredProviderCount} / {credentialProviders.length}
          </span>
        </div>
        <p className="xi-feature-section__hint">
          密钥仅存系统凭据库；此处只显示 provider 名称与状态，不显示密钥本体。
        </p>
        {credentialProviders.length === 0 ? (
          <p className="xi-feature-section__hint">暂无 provider 状态可显示。</p>
        ) : (
          <div className="xi-feature-grid">
            {credentialProviders.map((provider) => (
              <div className="xi-feature-card" key={provider.providerId}>
                <div className="xi-feature-card__title">
                  <span>{provider.displayName}</span>
                  <span className={`xi-feature-badge${credentialStatusBadgeClass(provider.status)}`}>
                    {credentialStatusLabel(provider.status)}
                  </span>
                </div>
                {provider.fingerprint !== undefined && (
                  <p className="xi-feature-section__hint xi-numeric">指纹 {provider.fingerprint}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="xi-feature-section" aria-label="高级设置">
        <h3 className="xi-feature-section__title">高级设置</h3>

        <details open={expandedSections.appearance}>
          <summary
            className="xi-feature-button"
            onClick={() => toggleSection('appearance')}
          >
            高级外观
          </summary>
          <div className="xi-feature-toolbar">
            <label htmlFor="xi-settings-page-width">页宽（px）</label>
            <input
              id="xi-settings-page-width"
              className="xi-feature-input xi-numeric"
              type="number"
              min={480}
              max={1600}
              value={editorPaper.pageWidth}
              onChange={(event) =>
                handleEditorPaperChange({ ...editorPaper, pageWidth: Number(event.target.value) })
              }
            />
          </div>
        </details>

        <details open={expandedSections.credentials}>
          <summary
            className="xi-feature-button"
            onClick={() => toggleSection('credentials')}
          >
            系统凭据库凭据管理
          </summary>
          {credentialProviders.length === 0 ? (
            <p className="xi-feature-section__hint">暂无可管理的 provider。</p>
          ) : (
            <table className="xi-feature-table">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>状态</th>
                  <th>指纹</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {credentialProviders.map((provider) => (
                  <tr key={provider.providerId}>
                    <td>{provider.displayName}</td>
                    <td>
                      <span
                        className={`xi-feature-badge${credentialStatusBadgeClass(provider.status)}`}
                      >
                        {credentialStatusLabel(provider.status)}
                      </span>
                    </td>
                    <td className="xi-numeric">{provider.fingerprint ?? '—'}</td>
                    <td>
                      <button
                        className="xi-feature-button"
                        type="button"
                        onClick={() => onCredentialManageRequested(provider.providerId)}
                      >
                        管理
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(onTestProviderConnection !== undefined || onCustomBaseUrlChange !== undefined) && (
            <div className="xi-feature-section" aria-label="自定义 Base URL 与连通性测试">
              <h4 className="xi-feature-section__title">自定义 Base URL 与连通性测试</h4>
              <p className="xi-feature-section__hint">
                仅向主进程传递 providerId 与 Base URL；密钥只在系统凭据库与主进程之间流转。
              </p>
              {baseUrlValidationMessage !== null && (
                <p className="xi-feature-alert" role="alert">
                  {baseUrlValidationMessage}
                </p>
              )}
              {credentialProviders.map((provider) => {
                const customBaseUrl = customBaseUrlByProvider[provider.providerId] ?? '';
                return (
                  <div className="xi-feature-toolbar" key={provider.providerId}>
                    <span>{provider.displayName}</span>
                    {onCustomBaseUrlChange !== undefined && (
                      <input
                        className="xi-feature-input"
                        type="url"
                        aria-label={`${provider.displayName} 自定义 Base URL`}
                        placeholder="https://"
                        value={customBaseUrl}
                        onChange={(event) =>
                          handleCustomBaseUrlChange(provider.providerId, event.target.value)
                        }
                      />
                    )}
                    {onTestProviderConnection !== undefined && (
                      <button
                        className="xi-feature-button"
                        type="button"
                        onClick={() =>
                          onTestProviderConnection(
                            provider.providerId,
                            customBaseUrl.trim().length > 0 ? customBaseUrl.trim() : undefined,
                          )
                        }
                      >
                        测试连通性
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </details>

        <details open={expandedSections.keymap}>
          <summary
            className="xi-feature-button"
            onClick={() => toggleSection('keymap')}
          >
            快捷键绑定与冲突详情
            <span className={`xi-feature-badge xi-numeric${conflictViews.length > 0 ? ' xi-feature-badge--error' : ''}`}>
              {conflictViews.length}
            </span>
          </summary>
          {conflictViews.length > 0 ? (
            <div className="xi-feature-alert" role="alert">
              {conflictViews.map((conflict) => (
                <p
                  key={`${conflict.firstCommandId}-${conflict.secondCommandId}-${conflict.kind}`}
                  style={{ margin: 0 }}
                >
                  {conflict.reason}
                </p>
              ))}
            </div>
          ) : (
            <p className="xi-feature-section__hint">当前快捷键无冲突。</p>
          )}
          {effectiveBindings.length === 0 ? (
            <p className="xi-feature-section__hint">暂无快捷键绑定。</p>
          ) : (
            <table className="xi-feature-table">
              <thead>
                <tr>
                  <th>命令</th>
                  <th>快捷键</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {effectiveBindings.map((binding) => {
                  const hasConflict = conflictViews.some(
                    (conflict) =>
                      conflict.firstCommandId === binding.commandId ||
                      conflict.secondCommandId === binding.commandId,
                  );
                  return (
                    <tr key={binding.commandId}>
                      <td>{binding.label}</td>
                      <td>
                        <input
                          className="xi-feature-input"
                          aria-label={`${binding.label} 快捷键`}
                          value={draftHotkeys[binding.commandId] ?? binding.hotkey}
                          onChange={(event) =>
                            setDraftHotkeys((previous) => ({
                              ...previous,
                              [binding.commandId]: event.target.value,
                            }))
                          }
                          onBlur={() => {
                            const draftHotkey = draftHotkeys[binding.commandId];
                            const normalized = draftHotkey === undefined ? '' : draftHotkey.trim();
                            if (normalized.length > 0 && normalized !== binding.hotkey) {
                              handleKeymapBindingChange(binding.commandId, normalized);
                            }
                            setDraftHotkeys((previous) => {
                              const next = { ...previous };
                              delete next[binding.commandId];
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td>
                        <span className={`xi-feature-badge${hasConflict ? ' xi-feature-badge--error' : ''}`}>
                          {hasConflict ? '冲突' : binding.enabled ? '已启用' : '已停用'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </details>

        {onIntegrityCheckRequested !== undefined && (
          <details open={expandedSections.maintenance}>
            <summary
              className="xi-feature-button"
              onClick={() => toggleSection('maintenance')}
            >
              数据完整性检查
            </summary>
            <div className="xi-feature-actions">
              <button className="xi-feature-button" type="button" onClick={onIntegrityCheckRequested}>
                项目目录完整性自检
              </button>
            </div>
          </details>
        )}
      </section>

      <p className="xi-feature-note">
        项目目录保持在应用包之外；正文纯文本为真源，系统凭据库密钥不进项目、备份、快照、预览与日志。
      </p>
    </section>
  );
}
