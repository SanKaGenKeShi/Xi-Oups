import { useMemo, useRef, useState } from 'react';
import {
  analyzeTransitionGraph,
  validateCustomFormat,
  type CustomFormat,
  type CustomFormatValidationIssue,
  type TransitionGraphReport,
} from '../../core/manuscript/custom-format-schema';
import { ScriptModeSchema, TransitionKeySchema, type LineElement, type TransitionKey } from '../../core/manuscript/format-preset';
import type { WorkspaceStorageAdapter } from '../app-state/workspace-persistence';
import {
  CUSTOM_FORMAT_STORAGE_KEY,
  loadCustomFormat,
  resolveCustomFormatStorage,
  saveCustomFormat,
} from './custom-format-storage';
import '../editor/feature-ui.css';

export interface CustomFormatEditorProps {
  readonly initialFormat?: CustomFormat;
  readonly availablePresets?: readonly CustomFormat[];
  readonly onSave?: (format: CustomFormat) => void;
  readonly storage?: WorkspaceStorageAdapter | null;
}

const TRANSITION_KEYS: readonly TransitionKey[] = TransitionKeySchema.options;
const SCRIPT_MODES = ScriptModeSchema.options;

function toEditableJson(format: CustomFormat): string {
  return JSON.stringify(format, null, 2);
}

function cloneFormat(format: CustomFormat): CustomFormat {
  return structuredClone(format);
}

function createFallbackFormat(): CustomFormat {
  const fallback = {
    presetId: 'custom-format',
    displayName: '自定义格式',
    mode: 'screenplay',
    basedOnPresetId: 'custom-template',
    version: 1,
    customElementIds: [],
    lineElements: [
      {
        elementId: 'sceneHeading',
        displayName: '场景标题',
        indentLeft: 0,
        indentRight: 0,
        uppercaseRule: 'always',
        fontStyle: {
          fontFamily: 'Courier New, Noto Sans Mono CJK SC',
          fontSizePt: 12,
          bold: true,
          italic: false,
          underline: false,
          lineSpacing: 1.15,
          spaceBeforePt: 12,
          spaceAfterPt: 6,
        },
        recognitionRule: {
          regex: '^(?:INT\\.?|EXT\\.?|内景|外景|场景)',
          matchesScenePathHint: true,
          requiresPreviousBlankLine: false,
          requiresFollowingNonBlankLine: false,
          rejectsAllUppercaseLatin: false,
          excludesTrailingColon: false,
          excludesCjkPunctuation: false,
        },
        cssClass: 'xiopuspreset-custom-scene-heading',
      },
      {
        elementId: 'action',
        displayName: '动作',
        indentLeft: 0,
        indentRight: 0,
        uppercaseRule: 'none',
        fontStyle: {
          fontFamily: 'Courier New, Noto Sans Mono CJK SC',
          fontSizePt: 12,
          bold: false,
          italic: false,
          underline: false,
          lineSpacing: 1.15,
          spaceBeforePt: 0,
          spaceAfterPt: 6,
        },
        recognitionRule: {
          matchesScenePathHint: false,
          requiresPreviousBlankLine: false,
          requiresFollowingNonBlankLine: false,
          rejectsAllUppercaseLatin: false,
          excludesTrailingColon: false,
          excludesCjkPunctuation: false,
        },
        cssClass: 'xiopuspreset-custom-action',
      },
    ],
    transitions: {
      Enter: [
        { fromElementId: 'sceneHeading', toElementId: 'action' },
        { fromElementId: 'action', toElementId: 'action' },
      ],
      Tab: [
        { fromElementId: 'sceneHeading', toElementId: 'action' },
        { fromElementId: 'action', toElementId: 'action' },
      ],
      'Shift+Enter': [
        { fromElementId: 'sceneHeading', toElementId: 'sceneHeading' },
        { fromElementId: 'action', toElementId: 'action' },
      ],
    },
    numbering: {
      autoNumber: true,
      formatTemplate: '第{sequence}场',
      targetElementId: 'sceneHeading',
      startAt: 1,
    },
    duration: {
      sceneHeading: { unit: 'secondsPerLine', seconds: 0 },
      action: { unit: 'secondsPerLine', seconds: 3 },
    },
    levelLabels: { act: '幕', sequence: '场次', scene: '场景' },
    exportMapping: {
      fountainElementName: { sceneHeading: 'Scene Heading', action: 'Action' },
      fdxParagraphType: { sceneHeading: 'Scene Heading', action: 'Action' },
      csvColumns: [{ columnName: '动作', sourceElementId: 'action' }],
      cssClassPrefix: 'xiopuspreset-custom-',
    },
  };
  const result = validateCustomFormat(fallback);
  if (!result.success || result.format === null) {
    throw new Error(`内置回退格式无效：${result.issues.map(issueText).join('; ')}`);
  }
  return result.format;
}


function createNewElement(existingIds: readonly string[]): LineElement {
  let suffix = existingIds.length + 1;
  while (existingIds.includes(`customElement${suffix}`)) {
    suffix += 1;
  }
  const elementId = `customElement${suffix}`;
  return {
    elementId,
    displayName: `自定义元素 ${suffix}`,
    indentLeft: 0,
    indentRight: 0,
    uppercaseRule: 'none',
    fontStyle: {
      fontFamily: 'Noto Sans CJK SC, Microsoft YaHei',
      fontSizePt: 12,
      bold: false,
      italic: false,
      underline: false,
      lineSpacing: 1.3,
      spaceBeforePt: 2,
      spaceAfterPt: 4,
    },
    recognitionRule: {
      prefix: `自定义${suffix}：`,
      matchesScenePathHint: false,
      requiresPreviousBlankLine: false,
      requiresFollowingNonBlankLine: false,
      rejectsAllUppercaseLatin: false,
      excludesTrailingColon: false,
      excludesCjkPunctuation: false,
    },
    cssClass: `xiopuspreset-custom-element-${suffix}`,
  };
}

function syncAddedElement(format: CustomFormat, element: LineElement): CustomFormat {
  const next = cloneFormat(format);
  next.lineElements.push(element);
  next.customElementIds = [...next.customElementIds, element.elementId];
  next.duration[element.elementId] = { unit: 'secondsPerLine', seconds: 1 };
  next.exportMapping.fountainElementName[element.elementId] = 'Action';
  next.exportMapping.fdxParagraphType[element.elementId] = 'Action';
  for (const key of TRANSITION_KEYS) {
    next.transitions[key] = next.transitions[key].filter(
      (target) => target.fromElementId !== element.elementId,
    );
    next.transitions[key].push({ fromElementId: element.elementId, toElementId: element.elementId });
  }
  return next;
}

function syncRemovedElement(format: CustomFormat, elementId: string): CustomFormat {
  const next = cloneFormat(format);
  next.lineElements = next.lineElements.filter((element) => element.elementId !== elementId);
  next.customElementIds = next.customElementIds.filter((id) => id !== elementId);
  delete next.duration[elementId];
  delete next.exportMapping.fountainElementName[elementId];
  delete next.exportMapping.fdxParagraphType[elementId];
  next.exportMapping.csvColumns = next.exportMapping.csvColumns.filter(
    (column) => column.sourceElementId !== elementId,
  );
  for (const key of TRANSITION_KEYS) {
    next.transitions[key] = next.transitions[key].filter(
      (target) => target.fromElementId !== elementId && target.toElementId !== elementId,
    );
  }
  if (next.numbering.targetElementId === elementId) {
    next.numbering.targetElementId = next.lineElements[0]?.elementId ?? '';
  }
  return next;
}

function syncElementId(format: CustomFormat, oldId: string, rawNextId: string): CustomFormat {
  const nextId = rawNextId.trim();
  if (nextId.length === 0 || nextId === oldId || format.lineElements.some((element) => element.elementId === nextId)) {
    return format;
  }
  const next = cloneFormat(format);
  const element = next.lineElements.find((item) => item.elementId === oldId);
  if (element === undefined) {
    return format;
  }
  element.elementId = nextId;
  next.customElementIds = next.customElementIds.map((id) => (id === oldId ? nextId : id));
  if (next.duration[oldId] !== undefined) {
    next.duration[nextId] = next.duration[oldId];
    delete next.duration[oldId];
  }
  if (next.exportMapping.fountainElementName[oldId] !== undefined) {
    next.exportMapping.fountainElementName[nextId] = next.exportMapping.fountainElementName[oldId];
    delete next.exportMapping.fountainElementName[oldId];
  }
  if (next.exportMapping.fdxParagraphType[oldId] !== undefined) {
    next.exportMapping.fdxParagraphType[nextId] = next.exportMapping.fdxParagraphType[oldId];
    delete next.exportMapping.fdxParagraphType[oldId];
  }
  next.exportMapping.csvColumns = next.exportMapping.csvColumns.map((column) =>
    column.sourceElementId === oldId ? { ...column, sourceElementId: nextId } : column,
  );
  for (const key of TRANSITION_KEYS) {
    next.transitions[key] = next.transitions[key].map((target) => ({
      fromElementId: target.fromElementId === oldId ? nextId : target.fromElementId,
      toElementId: target.toElementId === oldId ? nextId : target.toElementId,
    }));
  }
  if (next.numbering.targetElementId === oldId) {
    next.numbering.targetElementId = nextId;
  }
  return next;
}

function issueText(issue: CustomFormatValidationIssue): string {
  return issue.path.length > 0 ? `${issue.path}：${issue.message}` : issue.message;
}

function graphSummary(report: TransitionGraphReport): string[] {
  const parts: string[] = [];
  if (report.cycles.length > 0) {
    parts.push(`成环 ${report.cycles.length} 处`);
  }
  if (report.deadEnds.length > 0) {
    parts.push(`死路 ${report.deadEnds.length} 处`);
  }
  if (report.unreachableElementIds.length > 0) {
    parts.push(`不可达元素 ${report.unreachableElementIds.join('、')}`);
  }
  return parts.length > 0 ? parts : ['三键流转无死路、无不可达、无环'];
}

export function CustomFormatEditor({
  initialFormat,
  availablePresets = [],
  onSave,
  storage,
}: CustomFormatEditorProps) {
  const defaultStorage = useMemo(() => resolveCustomFormatStorage(), []);
  const activeStorage = storage === undefined ? defaultStorage : storage;
  const [seed, setSeed] = useState<CustomFormat>(() => {
    if (activeStorage !== null) {
      const stored = loadCustomFormat(activeStorage);
      if (stored.format !== null) {
        return stored.format;
      }
    }
    return initialFormat ?? availablePresets[0] ?? createFallbackFormat();
  });
  const [format, setFormat] = useState<CustomFormat>(() => cloneFormat(seed));
  const [jsonDraft, setJsonDraft] = useState<string>(() => toEditableJson(seed));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [selectedElementId, setSelectedElementId] = useState<string>(
    () => seed.lineElements[0]?.elementId ?? '',
  );
  const [transitionKey, setTransitionKey] = useState<TransitionKey>('Enter');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const validation = useMemo(() => validateCustomFormat(format), [format]);
  const graphReport = useMemo(() => analyzeTransitionGraph(format), [format]);
  const selectedElement = format.lineElements.find(
    (element) => element.elementId === selectedElementId,
  );

  const applyFormat = (next: CustomFormat): void => {
    setSeed(next);
    setFormat(next);
    setJsonDraft(toEditableJson(next));
    setJsonError(null);
    setGraphError(null);
    setStatusMessage(null);
    setSelectedElementId((previous) =>
      next.lineElements.some((element) => element.elementId === previous)
        ? previous
        : (next.lineElements[0]?.elementId ?? ''),
    );
  };

  const handleJsonDraftChange = (value: string): void => {
    setJsonDraft(value);
    setStatusMessage(null);
    try {
      const parsed: unknown = JSON.parse(value);
      const result = validateCustomFormat(parsed);
      if (result.format !== null) {
        setFormat(result.format);
        setJsonError(null);
        return;
      }
      setJsonError(result.issues.map(issueText).join('；'));
    } catch (error) {
      setJsonError(error instanceof Error ? `JSON 语法错误：${error.message}` : 'JSON 语法错误');
    }
  };

  const handleImportText = (text: string): void => {
    try {
      const parsed: unknown = JSON.parse(text);
      const result = validateCustomFormat(parsed);
      if (!result.success || result.format === null) {
        setStatusMessage(`导入失败：${result.issues.map(issueText).join('；')}`);
        return;
      }
      applyFormat(result.format);
      setStatusMessage(`已导入格式「${result.format.displayName}」`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? `导入失败：${error.message}` : '导入失败：JSON 无法解析');
    }
  };

  const handleExportJson = (): void => {
    const blob = new Blob([toEditableJson(format)], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `${format.presetId}.json`;
    anchor.click();
    URL.revokeObjectURL(objectUrl);
    setStatusMessage(`已导出 ${format.presetId}.json`);
  };

  const handleCopyJson = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(toEditableJson(format));
      setStatusMessage('已复制当前格式 JSON');
    } catch {
      setStatusMessage('剪贴板不可用，请从 JSON 文本框手动复制');
    }
  };

  const handleSave = (): void => {
    if (!validation.success || validation.format === null) {
      setStatusMessage(`保存前需修复 ${validation.issues.length} 项校验问题`);
      return;
    }
    if (activeStorage !== null) {
      const saved = saveCustomFormat(activeStorage, validation.format, CUSTOM_FORMAT_STORAGE_KEY);
      if (saved.format === null) {
        setStatusMessage(`本地保存失败：${saved.issues.join('；')}`);
        return;
      }
      setSeed(saved.format);
    }
    onSave?.(validation.format);
    setStatusMessage(activeStorage === null ? '当前格式已通过校验' : `自定义格式已保存至 ${CUSTOM_FORMAT_STORAGE_KEY}`);
  };

  const handleTransitionTargetChange = (
    key: TransitionKey,
    fromElementId: string,
    toElementId: string,
  ): void => {
    const next = cloneFormat(format);
    const list = next.transitions[key];
    const index = list.findIndex((target) => target.fromElementId === fromElementId);
    if (toElementId.length === 0) {
      if (index >= 0) {
        list.splice(index, 1);
      }
    } else if (index >= 0) {
      list[index] = { fromElementId, toElementId };
    } else {
      list.push({ fromElementId, toElementId });
    }
    setFormat(next);
    const nextGraph = analyzeTransitionGraph(next);
    setGraphError(nextGraph.cycles.length > 0 ? `流转成环：${nextGraph.cycles[0].elementIds.join(' -> ')}` : null);
    setStatusMessage(null);
  };

  const updateSelectedElement = (updater: (element: LineElement) => void): void => {
    if (selectedElement === undefined) {
      return;
    }
    const next = cloneFormat(format);
    const target = next.lineElements.find((element) => element.elementId === selectedElement.elementId);
    if (target === undefined) {
      return;
    }
    updater(target);
    setFormat(next);
    setStatusMessage(null);
  };

  return (
    <section className="xi-feature-section xi-custom-format" aria-label="F6.8 自定义剧本格式">
      <div className="xi-feature-card__title">
        <h3 className="xi-feature-section__title">F6.8 自定义剧本格式</h3>
        <span className={`xi-feature-badge${validation.success ? ' xi-feature-badge--active' : ' xi-feature-badge--error'}`}>
          {validation.success ? '校验通过' : `${validation.issues.length} 项问题`}
        </span>
      </div>
      <p className="xi-feature-section__hint">
        按 CustomFormatSchema 编辑元素、缩进、三键流转与编号；保存写入 {CUSTOM_FORMAT_STORAGE_KEY}，导入导出均为 UTF-8 JSON，真源仍为场景纯文本。
      </p>

      <div className="xi-feature-toolbar">
        <label htmlFor="xi-custom-format-preset">载入内置预设</label>
        <select
          id="xi-custom-format-preset"
          className="xi-feature-select"
          value=""
          onChange={(event) => {
            const preset = availablePresets.find((item) => item.presetId === event.target.value);
            if (preset !== undefined) {
              applyFormat(cloneFormat(preset));
              setStatusMessage(`已载入预设「${preset.displayName}」`);
            }
          }}
        >
          <option value="">选择预设…</option>
          {availablePresets.map((preset) => (
            <option key={preset.presetId} value={preset.presetId}>
              {preset.displayName}（{preset.presetId}）
            </option>
          ))}
        </select>
        <input
          ref={fileInputRef}
          className="xi-custom-format__file"
          type="file"
          accept=".json,application/json"
          aria-label="导入自定义格式 JSON 文件"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file !== undefined) {
              void file.text().then(handleImportText);
              event.target.value = '';
            }
          }}
        />
        <button className="xi-feature-button" type="button" onClick={() => fileInputRef.current?.click()}>
          导入 JSON
        </button>
        <button className="xi-feature-button" type="button" onClick={handleExportJson}>
          导出 JSON
        </button>
        <button className="xi-feature-button" type="button" onClick={() => void handleCopyJson()}>
          复制 JSON
        </button>
        <button
          className="xi-feature-button xi-feature-button--active"
          type="button"
          disabled={!validation.success}
          onClick={handleSave}
        >
          应用格式
        </button>
      </div>

      {statusMessage !== null && <p className="xi-feature-note" role="status">{statusMessage}</p>}

      <div className="xi-custom-format__fields">
        <label>
          格式标识
          <input
            className="xi-feature-input"
            value={format.presetId}
            onChange={(event) => setFormat({ ...format, presetId: event.target.value })}
          />
        </label>
        <label>
          显示名称
          <input
            className="xi-feature-input"
            value={format.displayName}
            onChange={(event) => setFormat({ ...format, displayName: event.target.value })}
          />
        </label>
        <label>
          模式
          <select
            className="xi-feature-select"
            value={format.mode}
            onChange={(event) => {
              const mode = SCRIPT_MODES.find((item) => item === event.target.value);
              if (mode !== undefined) {
                setFormat({ ...format, mode });
              }
            }}
          >
            {SCRIPT_MODES.map((mode) => (
              <option key={mode} value={mode}>{mode}</option>
            ))}
          </select>
        </label>
        <label>
          版本
          <input
            className="xi-feature-input xi-numeric"
            type="number"
            min={1}
            value={format.version}
            onChange={(event) => setFormat({ ...format, version: Number(event.target.value) })}
          />
        </label>
      </div>

      <div className="xi-custom-format__columns">
        <section className="xi-custom-format__column" aria-label="行元素与缩进">
          <h4 className="xi-feature-section__title">行元素与缩进</h4>
          <div className="xi-feature-actions">
            <button
              className="xi-feature-button"
              type="button"
              onClick={() => {
                const element = createNewElement(format.lineElements.map((item) => item.elementId));
                applyFormat(syncAddedElement(format, element));
                setSelectedElementId(element.elementId);
              }}
            >
              新增元素
            </button>
            <button
              className="xi-feature-button"
              type="button"
              disabled={selectedElement === undefined || format.lineElements.length <= 1}
              onClick={() => {
                if (selectedElement === undefined) {
                  return;
                }
                applyFormat(syncRemovedElement(format, selectedElement.elementId));
              }}
            >
              删除所选元素
            </button>
          </div>
          <table className="xi-feature-table">
            <thead>
              <tr><th>元素 ID</th><th>显示名</th><th>左缩进</th><th>右缩进</th><th>时长秒</th></tr>
            </thead>
            <tbody>
              {format.lineElements.map((element) => (
                <tr key={element.elementId}>
                  <td>
                    <input
                      className="xi-feature-input"
                      aria-label={`${element.elementId} 元素 ID`}
                      value={element.elementId}
                      onBlur={(event) => {
                        const next = syncElementId(format, element.elementId, event.target.value);
                        if (next !== format) {
                          applyFormat(next);
                          setSelectedElementId(event.target.value.trim());
                        }
                      }}
                    />
                  </td>
                  <td>
                    <input
                      className="xi-feature-input"
                      aria-label={`${element.elementId} 显示名`}
                      value={element.displayName}
                      onChange={(event) => {
                        const next = cloneFormat(format);
                        const target = next.lineElements.find((item) => item.elementId === element.elementId);
                        if (target !== undefined) {
                          target.displayName = event.target.value;
                        }
                        setFormat(next);
                      }}
                    />
                  </td>
                  <td>
                    <input
                      className="xi-feature-input xi-numeric"
                      type="number"
                      min={0}
                      aria-label={`${element.elementId} 左缩进`}
                      value={element.indentLeft}
                      onChange={(event) => {
                        const next = cloneFormat(format);
                        const target = next.lineElements.find((item) => item.elementId === element.elementId);
                        if (target !== undefined) {
                          target.indentLeft = Number(event.target.value);
                        }
                        setFormat(next);
                      }}
                    />
                  </td>
                  <td>
                    <input
                      className="xi-feature-input xi-numeric"
                      type="number"
                      min={0}
                      aria-label={`${element.elementId} 右缩进`}
                      value={element.indentRight}
                      onChange={(event) => {
                        const next = cloneFormat(format);
                        const target = next.lineElements.find((item) => item.elementId === element.elementId);
                        if (target !== undefined) {
                          target.indentRight = Number(event.target.value);
                        }
                        setFormat(next);
                      }}
                    />
                  </td>
                  <td>
                    <input
                      className="xi-feature-input xi-numeric"
                      type="number"
                      min={0}
                      step={0.05}
                      aria-label={`${element.elementId} 时长秒`}
                      value={format.duration[element.elementId]?.seconds ?? 0}
                      onChange={(event) => {
                        const next = cloneFormat(format);
                        const previousRule = next.duration[element.elementId];
                        next.duration[element.elementId] = {
                          unit: previousRule?.unit ?? 'secondsPerLine',
                          seconds: Number(event.target.value),
                        };
                        setFormat(next);
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {selectedElement !== undefined && (
            <div className="xi-custom-format__detail">
              <p className="xi-feature-section__hint">
                选中元素 <strong>{selectedElement.elementId}</strong> 的识别与排版
              </p>
              <div className="xi-custom-format__fields">
                <label>
                  识别前缀
                  <input
                    className="xi-feature-input"
                    value={selectedElement.recognitionRule.prefix ?? ''}
                    placeholder="例如：画面："
                    onChange={(event) => {
                      const value = event.target.value;
                      updateSelectedElement((element) => {
                        if (value.length === 0) {
                          delete element.recognitionRule.prefix;
                        } else {
                          element.recognitionRule.prefix = value;
                        }
                      });
                    }}
                  />
                </label>
                <label>
                  识别正则（JS Unicode）
                  <input
                    className="xi-feature-input"
                    value={selectedElement.recognitionRule.regex ?? ''}
                    placeholder="例如：^(?:内景|外景|场景)"
                    onChange={(event) => {
                      const value = event.target.value;
                      updateSelectedElement((element) => {
                        if (value.length === 0) {
                          delete element.recognitionRule.regex;
                        } else {
                          element.recognitionRule.regex = value;
                        }
                      });
                    }}
                  />
                </label>
                <label>
                  CSS 类
                  <input
                    className="xi-feature-input"
                    value={selectedElement.cssClass}
                    onChange={(event) => {
                      const value = event.target.value;
                      updateSelectedElement((element) => { element.cssClass = value; });
                    }}
                  />
                </label>
                <label>
                  时长单位
                  <select
                    className="xi-feature-select"
                    value={format.duration[selectedElement.elementId]?.unit ?? 'secondsPerLine'}
                    onChange={(event) => {
                      const unit = event.target.value === 'secondsPerCharacter' ? 'secondsPerCharacter' : 'secondsPerLine';
                      const next = cloneFormat(format);
                      const rule = next.duration[selectedElement.elementId];
                      next.duration[selectedElement.elementId] = {
                        unit,
                        seconds: rule?.seconds ?? 0,
                      };
                      setFormat(next);
                    }}
                  >
                    <option value="secondsPerLine">每行秒数</option>
                    <option value="secondsPerCharacter">每字秒数</option>
                  </select>
                </label>
              </div>
            </div>
          )}
        </section>

        <section className="xi-custom-format__column" aria-label="流转、编号与流转图">
          <h4 className="xi-feature-section__title">流转与编号</h4>
          <div className="xi-feature-toolbar">
            <label htmlFor="xi-custom-format-transition-key">触发键</label>
            <select
              id="xi-custom-format-transition-key"
              className="xi-feature-select"
              value={transitionKey}
              onChange={(event) => {
                const key = TRANSITION_KEYS.find((item) => item === event.target.value);
                if (key !== undefined) {
                  setTransitionKey(key);
                }
              }}
            >
              {TRANSITION_KEYS.map((key) => <option key={key} value={key}>{key}</option>)}
            </select>
          </div>
          <table className="xi-feature-table">
            <thead>
              <tr><th>当前元素</th><th>{transitionKey} 目标元素</th></tr>
            </thead>
            <tbody>
              {format.lineElements.map((element) => (
                <tr key={element.elementId}>
                  <td>{element.elementId}</td>
                  <td>
                    <select
                      className="xi-feature-select"
                      aria-label={`${transitionKey} 从 ${element.elementId} 到`}
                      value={
                        format.transitions[transitionKey].find(
                          (target) => target.fromElementId === element.elementId,
                        )?.toElementId ?? ''
                      }
                      onChange={(event) =>
                        handleTransitionTargetChange(
                          transitionKey,
                          element.elementId,
                          event.target.value,
                        )
                      }
                    >
                      <option value="">（无出边）</option>
                      {format.lineElements.map((target) => (
                        <option key={target.elementId} value={target.elementId}>
                          {target.elementId}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`xi-feature-note${graphReport.cycles.length > 0 || graphReport.deadEnds.length > 0 || graphReport.unreachableElementIds.length > 0 ? ' xi-feature-alert' : ''}`}>
            流转图：{graphSummary(graphReport).join('；')}
          </p>
          {graphError !== null && <p className="xi-feature-alert" role="alert">{graphError}</p>}

          <div className="xi-custom-format__fields">
            <label>
              编号目标元素
              <select
                className="xi-feature-select"
                value={format.numbering.targetElementId}
                onChange={(event) =>
                  setFormat({
                    ...format,
                    numbering: { ...format.numbering, targetElementId: event.target.value },
                  })
                }
              >
                <option value="">选择元素…</option>
                {format.lineElements.map((element) => (
                  <option key={element.elementId} value={element.elementId}>{element.elementId}</option>
                ))}
              </select>
            </label>
            <label>
              编号模板
              <input
                className="xi-feature-input"
                value={format.numbering.formatTemplate}
                onChange={(event) =>
                  setFormat({
                    ...format,
                    numbering: { ...format.numbering, formatTemplate: event.target.value },
                  })
                }
              />
            </label>
            <label>
              起始编号
              <input
                className="xi-feature-input xi-numeric"
                type="number"
                min={1}
                value={format.numbering.startAt}
                onChange={(event) =>
                  setFormat({
                    ...format,
                    numbering: { ...format.numbering, startAt: Number(event.target.value) },
                  })
                }
              />
            </label>
            <label>
              自动编号
              <input
                type="checkbox"
                checked={format.numbering.autoNumber}
                onChange={(event) =>
                  setFormat({
                    ...format,
                    numbering: { ...format.numbering, autoNumber: event.target.checked },
                  })
                }
              />
            </label>
          </div>
        </section>
      </div>

      <section className="xi-custom-format__json" aria-label="自定义格式 JSON">
        <div className="xi-feature-card__title">
          <h4 className="xi-feature-section__title">JSON 直编与导入校验</h4>
          <span className="xi-feature-section__hint">可直接粘贴内置预设或自定义格式 JSON</span>
        </div>
        <textarea
          className="xi-feature-input xi-custom-format__textarea"
          aria-label="自定义格式 JSON"
          spellCheck={false}
          rows={12}
          value={jsonDraft}
          onChange={(event) => handleJsonDraftChange(event.target.value)}
        />
        {jsonError !== null && <p className="xi-feature-alert" role="alert">{jsonError}</p>}
        {validation.issues.length > 0 && (
          <div className="xi-feature-alert" role="alert">
            {validation.issues.map((issue, index) => (
              <p key={`${issue.path}-${index}`} style={{ margin: 0 }}>{issueText(issue)}</p>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
