import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Compartment, StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import {
  applyAutomaticNumbering,
  checkSceneHeadingNormalization,
  computeScreenplayFormatState,
  createEditorView,
  createFormatKeymap,
  createMentionExtension,
  createPairedBackspaceKeymap,
  createScreenplayFormatExtension,
  findEscTransitionsInPreset,
  SceneSaveQueue,
  type EditorAppearanceSettings,
  type MentionEntry,
  type SceneEditorHandle,
} from '../editor-infra';
import type { SaveStatus } from '../app-state/store-types';
import { classifyScreenplayLine } from '../../core/manuscript/line-classifier';
import type { FormatPreset } from '../../core/manuscript/format-preset';
import { calculateSceneDuration, calculateScriptDuration, type SceneTextInput } from '../../core/manuscript/screenplay-duration';
import type { ViewpointViolation } from '../editor-infra/viewpoint-diagnostics';
import {
  formatDurationSummary,
  formatHeadingIssueMessages,
  formatScriptDurationSummary,
  formatViewpointViolationNotice,
  resolveSearchNarrativeRange,
  saveStatusLabel,
  WRITING_MODE_LABELS,
  type EditorWritingMode,
  type SearchNarrativeRange,
} from './editor-ui';
import './feature-ui.css';

export interface EditorPanelProps {
  readonly sceneId?: string;
  readonly sceneTitle: string;
  readonly viewpointCharacter?: string;
  readonly sceneText: string;
  readonly writingMode: EditorWritingMode;
  readonly formatPreset: FormatPreset;
  readonly availablePresets?: readonly FormatPreset[];
  readonly saveStatus: SaveStatus;
  readonly focusMode?: boolean;
  readonly mentionEntries?: readonly MentionEntry[];
  readonly searchRangeDecorations?: DecorationSet;
  readonly viewpointViolations?: readonly ViewpointViolation[];
  readonly scriptSceneInputs?: readonly SceneTextInput[];
  readonly appearance?: EditorAppearanceSettings;
  readonly comparisonText?: string;
  readonly comparisonSourceText?: string;
  readonly comparisonLabel?: string;
  readonly pomodoroEnabled?: boolean;
  readonly typewriterScrollEnabled?: boolean;
  readonly paragraphFadeEnabled?: boolean;
  readonly onWritingModeChange: (mode: EditorWritingMode) => void;
  readonly onFormatPresetChange: (presetId: string) => void;
  readonly onFocusModeChange: (enabled: boolean) => void;
  readonly onComparisonToggle: (enabled: boolean) => void;
  readonly onSceneTextChange: (sceneId: string | undefined, sceneText: string) => void;
  readonly onSaveRequested?: () => void;
  readonly onReorderDuplicateLocations?: () => void;
  readonly searchEnabled?: boolean;
  readonly searchNarrativeRange?: SearchNarrativeRange;
  readonly replaceUndoSnapshotId?: string;
  readonly replaceUndoStatusText?: string;
  readonly onSearchNarrativeRangeChange?: (range: SearchNarrativeRange | undefined) => void;
  readonly onUndoReplace?: (snapshotId: string) => void;
}

const setSearchRangeDecorations = StateEffect.define<DecorationSet>();
const setViewpointViolationDecorations = StateEffect.define<DecorationSet>();

// 只读诊断装饰按 UTF-16 偏移映射；文档变化时清空，绝不回写正文真源。
const searchRangeDecorationField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setSearchRangeDecorations)) {
        return effect.value;
      }
    }
    return transaction.docChanged ? Decoration.none : decorations.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const searchRangeExtension = [searchRangeDecorationField];

const viewpointViolationDecorationField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setViewpointViolationDecorations)) {
        return effect.value;
      }
    }
    return transaction.docChanged ? Decoration.none : decorations.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const viewpointViolationExtension = [viewpointViolationDecorationField];

const viewpointViolationMark = Decoration.mark({
  class: 'xi-feature-editor__viewpoint-violation',
  attributes: { 'data-viewpoint-violation': 'true' },
});

const viewpointViolationLine = Decoration.line({
  class: 'xi-feature-editor__viewpoint-violation-line',
});

function buildViewpointViolationDecorations(
  documentText: string,
  violations: readonly ViewpointViolation[],
): DecorationSet {
  if (violations.length === 0) {
    return Decoration.none;
  }
  const ranges: { readonly from: number; readonly to: number; readonly decoration: Decoration }[] = [];
  const lineStarts = [0];
  for (let offset = 0; offset < documentText.length; offset += 1) {
    if (documentText[offset] === '\n') {
      lineStarts.push(offset + 1);
    }
  }
  const markedLines = new Set<number>();
  for (const violation of violations) {
    const from = Math.max(0, Math.min(violation.from, documentText.length));
    const to = Math.max(from, Math.min(violation.to, documentText.length));
    const lineStart = lineStarts[Math.max(0, violation.lineNumber - 1)] ?? 0;
    if (!markedLines.has(lineStart)) {
      markedLines.add(lineStart);
      ranges.push({ from: lineStart, to: lineStart, decoration: viewpointViolationLine });
    }
    if (to > from) {
      ranges.push({ from, to, decoration: viewpointViolationMark });
    }
  }
  ranges.sort((left, right) => left.from - right.from || left.to - right.to);
  return Decoration.set(ranges.map((range) => range.decoration.range(range.from, range.to)), true);
}

interface FormatBuildResult {
  readonly extensions: Extension[];
  readonly screenplayFormatActive: boolean;
}

function characterNamesFromMentions(mentionEntries?: readonly MentionEntry[]): readonly string[] {
  if (mentionEntries === undefined) {
    return [];
  }
  const names = new Set<string>();
  for (const entry of mentionEntries) {
    if (entry.kind !== undefined && entry.kind !== 'character') {
      continue;
    }
    for (const candidate of [entry.displayName, ...(entry.aliases ?? [])]) {
      const trimmed = candidate.trim();
      if (trimmed.length > 0) {
        names.add(trimmed);
      }
    }
  }
  return [...names];
}

function buildFormattingExtensions(
  formatPreset: FormatPreset,
  writingMode: EditorWritingMode,
  mentionEntries?: readonly MentionEntry[],
): FormatBuildResult {
  const screenplayFormatActive = writingMode === 'screenplay';
  const extensions: Extension[] = [];
  if (screenplayFormatActive) {
    extensions.push(
      createFormatKeymap({
        preset: formatPreset,
        escTransitions: findEscTransitionsInPreset(formatPreset),
        characterNames: characterNamesFromMentions(mentionEntries),
        classifyOnPaste: true,
      }),
      createPairedBackspaceKeymap(),
      createScreenplayFormatExtension({ preset: formatPreset }),
    );
  }
  if (mentionEntries !== undefined) {
    extensions.push(createMentionExtension({ entries: mentionEntries }));
  }
  return { extensions, screenplayFormatActive };
}

export function EditorPanel({
  sceneId,
  sceneTitle,
  viewpointCharacter,
  sceneText,
  writingMode,
  formatPreset,
  availablePresets = [],
  saveStatus,
  focusMode = false,
  mentionEntries,
  searchRangeDecorations,
  viewpointViolations = [],
  scriptSceneInputs,
  appearance,
  comparisonText,
  comparisonSourceText,
  comparisonLabel = '对照文本',
  pomodoroEnabled = false,
  typewriterScrollEnabled = false,
  paragraphFadeEnabled = false,
  onWritingModeChange,
  onFormatPresetChange,
  onFocusModeChange,
  onComparisonToggle,
  onSceneTextChange,
  onSaveRequested,
  onReorderDuplicateLocations,
  searchEnabled = false,
  searchNarrativeRange,
  replaceUndoSnapshotId,
  replaceUndoStatusText,
  onSearchNarrativeRangeChange,
  onUndoReplace,
}: EditorPanelProps) {
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const editorHandleRef = useRef<SceneEditorHandle | null>(null);
  const onSceneTextChangeRef = useRef(onSceneTextChange);
  // 切场景销毁时的待写回文本一律经此队列串行落盘，避免与下一次场景的保存并发竞争。
  const pendingSceneSaveQueueRef = useRef<SceneSaveQueue | null>(null);
  if (pendingSceneSaveQueueRef.current === null) {
    pendingSceneSaveQueueRef.current = new SceneSaveQueue({
      saveSceneText: (pendingSceneId, pendingText) => {
        onSceneTextChangeRef.current(pendingSceneId, pendingText);
      },
    });
  }
  // 构建 EditorView 时一次性锁定场景身份与初始文本，避免后续切场景读陈旧 ref。
  const initialSceneSnapshotRef = useRef({ sceneId, sceneText, formatPreset, writingMode, mentionEntries });
  const formattingCompartmentRef = useRef(new Compartment());
  const screenplayFormatCompartmentRef = useRef(new Compartment());
  const [isComparisonVisible, setIsComparisonVisible] = useState(false);
  const [pomodoroPhase, setPomodoroPhase] = useState<'focus' | 'break'>('focus');
  const [pomodoroRemainingSeconds, setPomodoroRemainingSeconds] = useState(25 * 60);
  const [isPomodoroRunning, setIsPomodoroRunning] = useState(false);
  const [searchFromText, setSearchFromText] = useState('');
  const [searchToText, setSearchToText] = useState('');
  const [formatSuggestion, setFormatSuggestion] = useState<{
    readonly title: string;
    readonly lines: readonly string[];
    readonly apply: (lines: readonly string[]) => string;
  } | null>(null);
  onSceneTextChangeRef.current = onSceneTextChange;

  useEffect(() => {
    if (!isPomodoroRunning) {
      return undefined;
    }
    const intervalId = setInterval(() => {
      setPomodoroRemainingSeconds((previousSeconds) => {
        if (previousSeconds > 1) {
          return previousSeconds - 1;
        }
        setPomodoroPhase((previousPhase) => (previousPhase === 'focus' ? 'break' : 'focus'));
        setIsPomodoroRunning(false);
        return 0;
      });
    }, 1000);
    return () => clearInterval(intervalId);
  }, [isPomodoroRunning]);

  const pomodoroDurationSeconds = pomodoroPhase === 'focus' ? 25 * 60 : 5 * 60;
  const displayedPomodoroSeconds =
    pomodoroRemainingSeconds > 0 ? pomodoroRemainingSeconds : pomodoroDurationSeconds;
  const pomodoroMinutes = String(Math.floor(displayedPomodoroSeconds / 60)).padStart(2, '0');
  const pomodoroSeconds = String(displayedPomodoroSeconds % 60).padStart(2, '0');

  const handlePomodoroReset = () => {
    setIsPomodoroRunning(false);
    setPomodoroRemainingSeconds(pomodoroDurationSeconds);
  };

  const handlePomodoroPhaseChange = (phase: 'focus' | 'break') => {
    setIsPomodoroRunning(false);
    setPomodoroPhase(phase);
    setPomodoroRemainingSeconds(phase === 'focus' ? 25 * 60 : 5 * 60);
  };

  // 仅场景身份变化才重建 EditorView；按键回传与预设切换均不打断中文 IME 与光标滚动。
  useEffect(() => {
    const parent = editorContainerRef.current;
    if (parent === null) {
      return undefined;
    }
    const initialSnapshot = initialSceneSnapshotRef.current;
    const initialFormat = buildFormattingExtensions(
      initialSnapshot.formatPreset,
      initialSnapshot.writingMode,
      initialSnapshot.mentionEntries,
    );
    const handle = createEditorView({
      parent,
      sceneText: initialSnapshot.sceneText,
      autosaveText: (updatedText) => onSceneTextChangeRef.current(initialSnapshot.sceneId, updatedText),
      formatPreset: initialSnapshot.formatPreset,
      formatting: false,
      extraExtensions: [
        ...searchRangeExtension,
        ...viewpointViolationExtension,
        screenplayFormatCompartmentRef.current.of(
          initialFormat.screenplayFormatActive
            ? createScreenplayFormatExtension({ preset: initialSnapshot.formatPreset })
            : [],
        ),
        formattingCompartmentRef.current.of(initialFormat.extensions),
      ],
    });
    editorHandleRef.current = handle;
    return () => {
      editorHandleRef.current = null;
      const pendingSceneText = handle.destroy();
      if (pendingSceneText !== null) {
        const pendingSceneId = initialSnapshot.sceneId ?? '';
        void pendingSceneSaveQueueRef.current?.enqueue({
          sceneId: pendingSceneId,
          sceneText: pendingSceneText.sceneText,
        }).catch(() => {});
      }
    };
  }, [sceneId]);

  useEffect(() => {
    const handle = editorHandleRef.current;
    if (handle === null) {
      return;
    }
    const nextFormat = buildFormattingExtensions(formatPreset, writingMode, mentionEntries);
    handle.editorView.dispatch({
      effects: [
        screenplayFormatCompartmentRef.current.reconfigure(
          nextFormat.screenplayFormatActive
            ? createScreenplayFormatExtension({ preset: formatPreset })
            : [],
        ),
        formattingCompartmentRef.current.reconfigure(nextFormat.extensions),
      ],
    });
    setFormatSuggestion(null);
  }, [formatPreset, writingMode, mentionEntries]);

  useEffect(() => {
    const handle = editorHandleRef.current;
    if (handle === null) {
      return;
    }
    handle.editorView.dispatch({
      effects: setSearchRangeDecorations.of(searchRangeDecorations ?? Decoration.none),
    });
  }, [searchRangeDecorations]);

  useEffect(() => {
    const handle = editorHandleRef.current;
    if (handle === null) {
      return;
    }
    handle.editorView.dispatch({
      effects: setViewpointViolationDecorations.of(
        buildViewpointViolationDecorations(handle.editorView.state.doc.toString(), viewpointViolations),
      ),
    });
  }, [viewpointViolations, sceneText]);

  useEffect(() => {
    const handle = editorHandleRef.current;
    if (handle === null || appearance === undefined) {
      return;
    }
    handle.applyAppearance(appearance);
  }, [appearance]);

  // 外部裁决写回或场景切换时，同步 CM6 文档而不重建视图或触发自动保存回环。
  useEffect(() => {
    const handle = editorHandleRef.current;
    if (handle === null || handle.getPlainText() === sceneText) {
      return;
    }
    handle.applyExternalText(sceneText);
    setFormatSuggestion(null);
  }, [sceneText]);

  const handleToggleComparison = () => {
    const nextVisible = !isComparisonVisible;
    setIsComparisonVisible(nextVisible);
    onComparisonToggle(nextVisible);
  };

  const handlePreviewAutomaticNumbering = () => {
    const handle = editorHandleRef.current;
    if (handle === null) {
      return;
    }
    const lines = handle.getPlainText().split('\n');
    const result = applyAutomaticNumbering(lines, formatPreset);
    setFormatSuggestion(
      result.changed
        ? {
            title: '自动编号建议',
            lines: result.lines,
            apply: (updatedLines) => updatedLines.join('\n'),
          }
        : {
            title: '自动编号：当前正文已符合预设编号规则',
            lines,
            apply: (updatedLines) => updatedLines.join('\n'),
          },
    );
  };

  const handlePreviewHeadingNormalization = () => {
    const handle = editorHandleRef.current;
    if (handle === null) {
      return;
    }
    const lines = handle.getPlainText().split('\n');
    const result = checkSceneHeadingNormalization(lines, formatPreset);
    const messages = [
      ...result.issues.map((issue) => issue.message),
      ...result.duplicateLocationMessages,
    ];
    setFormatSuggestion({
      title: messages.length === 0 ? '场景标题规范校验：未发现问题' : '场景标题规范校验建议',
      lines: messages.length === 0 ? [] : messages,
      apply: () => lines.join('\n'),
    });
  };

  const handleConfirmFormatSuggestion = () => {
    const handle = editorHandleRef.current;
    if (formatSuggestion === null || handle === null) {
      return;
    }
    const updatedText = formatSuggestion.apply(formatSuggestion.lines);
    if (updatedText !== handle.getPlainText()) {
      onSceneTextChange(sceneId, updatedText);
      handle.editorView.dispatch({
        changes: { from: 0, to: handle.editorView.state.doc.length, insert: updatedText },
      });
    }
    setFormatSuggestion(null);
  };

  const editorStyle: CSSProperties = {
    ...(typewriterScrollEnabled ? { paddingBottom: '35vh' } : {}),
    ...(paragraphFadeEnabled ? { opacity: 0.92 } : {}),
  };

  const comparisonContent = comparisonSourceText ?? comparisonText;

  const presetOptions = availablePresets.length > 0 ? availablePresets : [formatPreset];

  const formatState = computeScreenplayFormatState(sceneText, { preset: formatPreset, sceneIds: [sceneId ?? 'current'] });
  const duration = calculateSceneDuration(
    { sceneId: sceneId ?? 'current', lines: sceneText.split(/\r\n|\r|\n/) },
    formatPreset,
    {
      classifyLine: (line, previousElementId) => {
        if (line.trim().length === 0) {
          return 'blank';
        }
        return classifyScreenplayLine(line, previousElementId, formatPreset);
      },
    },
  );
  const headingMessages = formatHeadingIssueMessages(formatState.headingIssues);
  const headingDuplicateMessages = formatState.numberingReport.duplicateLocations.map((notice) => notice.message);
  const hasHeadingReminders = writingMode === 'screenplay' && (headingMessages.length > 0 || headingDuplicateMessages.length > 0);
  const durationSummary = formatDurationSummary(duration.pages, duration.minutes, formatPreset.displayName);
  const scriptDurationSummary = writingMode === 'screenplay' && scriptSceneInputs !== undefined
    ? formatScriptDurationSummary(
        duration.minutes,
        calculateScriptDuration(
          scriptSceneInputs.map((input) => (
            input.sceneId === (sceneId ?? 'current')
              ? { ...input, text: sceneText }
              : input
          )),
          formatPreset,
          { classifyLine: (line, previousElementId) => {
            if (line.trim().length === 0) {
              return 'blank';
            }
            return classifyScreenplayLine(line, previousElementId, formatPreset);
          } },
        ).minutes,
        formatPreset.displayName,
      )
    : null;

  return (
    <section
      className={`xi-feature-panel xi-feature-editor${focusMode ? ' xi-feature-editor--focus' : ''}`}
      aria-label="场景编辑区"
    >
      <header className="xi-feature-panel__header xi-feature-editor__auxiliary">
        <h2 className="xi-feature-panel__title">{sceneTitle}</h2>
        <p className="xi-feature-panel__scope">
          F5 小说编辑器 / F6 剧本编辑器 · 正文纯文本为真源
        </p>
      </header>

      <div className="xi-feature-toolbar xi-feature-editor__auxiliary">
        <div className="xi-feature-toolbar__group" role="group" aria-label="创作模式">
          {(['prose', 'screenplay'] as const).map((mode) => (
            <button
              key={mode}
              className={`xi-feature-button${writingMode === mode ? ' xi-feature-button--active' : ''}`}
              type="button"
              aria-pressed={writingMode === mode}
              onClick={() => onWritingModeChange(mode)}
            >
              {WRITING_MODE_LABELS[mode]}
            </button>
          ))}
        </div>

        <div className="xi-feature-toolbar__group">
          <label htmlFor="xi-editor-format-preset">格式预设</label>
          <select
            id="xi-editor-format-preset"
            className="xi-feature-select"
            value={formatPreset.presetId}
            onChange={(event) => onFormatPresetChange(event.target.value)}
          >
            {presetOptions.map((preset) => (
              <option value={preset.presetId} key={preset.presetId}>
                {preset.displayName}
              </option>
            ))}
          </select>
        </div>

        {viewpointCharacter !== undefined && (
          <span className="xi-feature-badge">视点人物：{viewpointCharacter}</span>
        )}
        <span
          className={`xi-feature-badge${saveStatus === 'error' ? ' xi-feature-badge--error' : saveStatus === 'saving' || saveStatus === 'unsaved' ? ' xi-feature-badge--warning' : ''}`}
          role="status"
        >
          {saveStatusLabel(saveStatus)}
        </span>
        {writingMode === 'screenplay' && (
          <span className="xi-feature-badge xi-numeric" role="status" aria-label="单场时长与页数估算">
            {durationSummary}
          </span>
        )}
        {scriptDurationSummary !== null && (
          <span className="xi-feature-badge xi-numeric" role="status" aria-label="当前场景与剧本总时长">
            {scriptDurationSummary}
          </span>
        )}

        <span className="xi-feature-toolbar__spacer" />

        <div className="xi-feature-toolbar__group">
          <button
            className="xi-feature-button"
            type="button"
            onClick={handlePreviewAutomaticNumbering}
          >
            自动编号建议
          </button>
          <button
            className="xi-feature-button"
            type="button"
            onClick={handlePreviewHeadingNormalization}
          >
            场景标题规范校验
          </button>
          <button
            className={`xi-feature-button${isComparisonVisible ? ' xi-feature-button--active' : ''}`}
            type="button"
            aria-pressed={isComparisonVisible}
            onClick={handleToggleComparison}
          >
            分屏对照
          </button>
          <button
            className={`xi-feature-button${focusMode ? ' xi-feature-button--active' : ''}`}
            type="button"
            aria-pressed={focusMode}
            onClick={() => onFocusModeChange(!focusMode)}
          >
            {focusMode ? '退出专注模式' : '专注模式'}
          </button>
          {onSaveRequested !== undefined && (
            <button className="xi-feature-button" type="button" onClick={onSaveRequested}>
              立即保存
            </button>
          )}
        </div>
      </div>

      {formatSuggestion !== null && (
        <div className="xi-feature-toolbar xi-feature-editor__auxiliary" role="group" aria-label="格式建议">
          <strong>{formatSuggestion.title}</strong>
          {formatSuggestion.lines.length > 0 && (
            <pre>{formatSuggestion.lines.join('\n')}</pre>
          )}
          <button className="xi-feature-button" type="button" onClick={handleConfirmFormatSuggestion}>
            确认写入正文
          </button>
          <button className="xi-feature-button" type="button" onClick={() => setFormatSuggestion(null)}>
            放弃建议
          </button>
        </div>
      )}

      {hasHeadingReminders && (
        <div className="xi-feature-toolbar xi-feature-editor__auxiliary" role="status" aria-label="场景标题与同名地点提醒">
          <strong>场景标题与同名地点提醒</strong>
          <pre>{[...headingMessages, ...headingDuplicateMessages].join('\n')}</pre>
          {headingDuplicateMessages.length > 0 && (
            <button
              className="xi-feature-button"
              type="button"
              disabled={onReorderDuplicateLocations === undefined}
              onClick={onReorderDuplicateLocations}
            >
              一键重排地点
            </button>
          )}
        </div>
      )}

      {viewpointViolations.length > 0 && (
        <div className="xi-feature-toolbar xi-feature-editor__auxiliary" role="status" aria-label="视角越界只读提示">
          <strong>视角越界只读提示（{viewpointViolations.length} 条，不改写正文）</strong>
          <pre>{viewpointViolations.map(formatViewpointViolationNotice).join('\n')}</pre>
        </div>
      )}

      {searchEnabled && (
        <div className="xi-feature-toolbar xi-feature-editor__auxiliary" role="group" aria-label="检索叙事顺序范围与替换撤销">
          <label htmlFor="xi-editor-search-from">起始叙事顺序</label>
          <input
            id="xi-editor-search-from"
            className="xi-feature-input xi-numeric"
            type="number"
            min={0}
            value={searchFromText}
            onChange={(event) => {
              const nextFromText = event.target.value;
              setSearchFromText(nextFromText);
              onSearchNarrativeRangeChange?.(resolveSearchNarrativeRange(nextFromText, searchToText));
            }}
          />
          <label htmlFor="xi-editor-search-to">结束叙事顺序</label>
          <input
            id="xi-editor-search-to"
            className="xi-feature-input xi-numeric"
            type="number"
            min={0}
            value={searchToText}
            onChange={(event) => {
              const nextToText = event.target.value;
              setSearchToText(nextToText);
              onSearchNarrativeRangeChange?.(resolveSearchNarrativeRange(searchFromText, nextToText));
            }}
          />
          {searchNarrativeRange !== undefined && (
            <span className="xi-feature-badge xi-numeric">
              范围 {searchNarrativeRange.fromNarrativeOrder ?? '不限'}–{searchNarrativeRange.toNarrativeOrder ?? '不限'}
            </span>
          )}
          {replaceUndoSnapshotId !== undefined && onUndoReplace !== undefined && (
            <button
              className="xi-feature-button"
              type="button"
              onClick={() => onUndoReplace(replaceUndoSnapshotId)}
            >
              撤销批量替换
            </button>
          )}
          {replaceUndoStatusText !== undefined && (
            <span className="xi-feature-badge xi-numeric">{replaceUndoStatusText}</span>
          )}
        </div>
      )}

      {pomodoroEnabled && (
        <div className="xi-feature-toolbar xi-feature-editor__auxiliary" role="group" aria-label="番茄钟">
          <span className="xi-feature-badge xi-numeric" role="timer">
            {pomodoroPhase === 'focus' ? '专注' : '休息'} {pomodoroMinutes}:{pomodoroSeconds}
          </span>
          <button
            className="xi-feature-button"
            type="button"
            aria-pressed={pomodoroPhase === 'focus'}
            onClick={() => handlePomodoroPhaseChange('focus')}
          >
            25 分钟专注
          </button>
          <button
            className="xi-feature-button"
            type="button"
            aria-pressed={pomodoroPhase === 'break'}
            onClick={() => handlePomodoroPhaseChange('break')}
          >
            5 分钟休息
          </button>
          <button
            className="xi-feature-button"
            type="button"
            onClick={() => setIsPomodoroRunning(!isPomodoroRunning)}
          >
            {isPomodoroRunning ? '暂停' : '开始'}
          </button>
          <button className="xi-feature-button" type="button" onClick={handlePomodoroReset}>
            重置
          </button>
        </div>
      )}

      <div className="xi-feature-editor__body">
        <div
          className="xi-feature-editor__surface"
          ref={editorContainerRef}
          aria-label="场景正文"
          style={editorStyle}
        />
        {isComparisonVisible && (
          <div className="xi-feature-editor__preview" aria-label="分屏对照">
            <h3 className="xi-feature-section__title">{comparisonLabel}</h3>
            <pre>{comparisonContent ?? ''}</pre>
          </div>
        )}
      </div>

      <p className="xi-feature-note xi-feature-editor__auxiliary">
        装饰高亮、建议块与格式预设均不改写正文真源；自动保存仅提交当前场景纯文本。
      </p>
    </section>
  );
}
