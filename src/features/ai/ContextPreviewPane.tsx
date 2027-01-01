import { useState } from 'react';
import {
  estimateChineseTokens,
  type ContextSegment,
  type ContextSnapshot,
} from '../../core/context/context-snapshot';
import { sortContextSegmentsForPreview, totalSnapshotTokens } from './context-preview-ui';
import {
  DEFAULT_CONTEXT_PRESET_SETTINGS,
  normalizeContextPresetName,
  type ContextPresetSettings,
} from './context-preset-ui';
import './ai-ui.css';

export interface ContextPreviewPaneProps {
  readonly snapshot: ContextSnapshot;
  readonly disabled?: boolean;
  readonly onToggleSegment: (segmentId: string, included: boolean) => void;
  readonly onAddManualSegment: (segment: ContextSegment) => void;
  readonly onSavePreset?: (presetName: string) => void;
  readonly savedPresets?: readonly string[];
  readonly presetSettings?: ContextPresetSettings;
  readonly onSelectPreset?: (presetName: string | null) => void;
}

const LONG_SEGMENT_TEXT_THRESHOLD = 80;

export function ContextPreviewPane({
  snapshot,
  disabled = false,
  onToggleSegment,
  onAddManualSegment,
  onSavePreset,
  savedPresets = [],
  presetSettings = DEFAULT_CONTEXT_PRESET_SETTINGS,
  onSelectPreset,
}: ContextPreviewPaneProps) {
  const [manualLabel, setManualLabel] = useState('');
  const [manualText, setManualText] = useState('');
  const [presetName, setPresetName] = useState('');
  const [expandedSegmentIds, setExpandedSegmentIds] = useState<readonly string[]>([]);

  const orderedSegments = sortContextSegmentsForPreview(
    snapshot,
    undefined,
    presetSettings,
  );
  const usedTokens = totalSnapshotTokens(orderedSegments);
  const usagePercent = Math.round((usedTokens / snapshot.tokenBudget) * 100);
  const canAddManual = manualLabel.trim().length > 0 && manualText.trim().length > 0;
  const isOverBudget = usedTokens > snapshot.tokenBudget;

  const toggleSegmentText = (segmentId: string) => {
    setExpandedSegmentIds((previous) =>
      previous.includes(segmentId)
        ? previous.filter((candidate) => candidate !== segmentId)
        : [...previous, segmentId],
    );
  };

  const handleAddManual = () => {
    if (!canAddManual) {
      return;
    }
    const segmentId = `manual-${snapshot.snapshotId}-${Date.now()}`;
    onAddManualSegment({
      segmentId,
      sourceLabel: manualLabel.trim(),
      priority: 90,
      text: manualText.trim(),
      indivisible: true,
      estimatedTokens: estimateChineseTokens(manualText.trim()),
    });
    setManualLabel('');
    setManualText('');
  };

  return (
    <section className="ai-ui" aria-label="上下文快照预览">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>上下文快照</h3>
          <span className="ai-ui__hint">
            模型 {snapshot.modelId} · <span className="xi-numeric">{usedTokens}</span> / <span className="xi-numeric">{snapshot.tokenBudget}</span> token（预留输出 <span className="xi-numeric">{snapshot.reservedOutputTokens}</span>）
          </span>
        </div>
        <div className="ai-ui__meter" role="progressbar" aria-valuenow={usedTokens} aria-valuemax={snapshot.tokenBudget}>
          <div
            className={`ai-ui__meter-fill${isOverBudget ? ' ai-ui__meter-fill--over' : ''}`}
            style={{ width: `${Math.min(usagePercent, 100)}%` }}
          />
        </div>
        <div className="ai-ui__item-header">
          <span className={`ai-ui__badge${isOverBudget ? ' ai-ui__badge--over' : ' ai-ui__badge--within'}`}>
            {isOverBudget ? '超出预算' : '预算内'}
          </span>
          <span className="ai-ui__hint">角色卡与知识边界为不可分固定段，预算裁剪时不从中间截断</span>
        </div>
      </div>

      <div className="ai-ui__section">
        <h3>实际发送内容 · 分层段与来源标签</h3>
        {orderedSegments.length === 0 ? (
          <p className="ai-ui__hint">本次上下文快照暂无分段</p>
        ) : (
          <ul className="ai-ui__list">
            {orderedSegments.map(({ segment, estimatedTokens, isIncluded }) => {
              const isLongText = segment.text.length > LONG_SEGMENT_TEXT_THRESHOLD;
              const isExpanded = expandedSegmentIds.includes(segment.segmentId);
              return (
                <li className="ai-ui__item" key={segment.segmentId}>
                  <label>
                    <input
                      type="checkbox"
                      checked={isIncluded}
                      disabled={disabled}
                      onChange={(event) => onToggleSegment(segment.segmentId, event.target.checked)}
                    />
                    <strong>{segment.sourceLabel}</strong>
                  </label>
                  <div className="ai-ui__item-header">
                    <span className="ai-ui__hint">
                      优先级 <span className="xi-numeric">{segment.priority}</span> · 估算 <span className="xi-numeric">{estimatedTokens}</span> token
                    </span>
                    <div className="ai-ui__actions">
                      <span className={`ai-ui__badge${isIncluded ? ' ai-ui__badge--included' : ' ai-ui__badge--excluded'}`}>
                        {isIncluded ? '纳入发送' : '已裁剪'}
                      </span>
                      <span className="ai-ui__badge">
                        {segment.indivisible ? '不可分固定段' : '可裁剪弹性段'}
                      </span>
                    </div>
                  </div>
                  {segment.text.length > 0 && (
                    isLongText ? (
                      <>
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleSegmentText(segment.segmentId)}
                        >
                          {isExpanded ? '收起原文' : <>展开原文（<span className="xi-numeric">{segment.text.length}</span> 字）</>}
                        </button>
                        {isExpanded && <p className="ai-ui__segment-text">{segment.text}</p>}
                      </>
                    ) : (
                      <p className="ai-ui__segment-text">{segment.text}</p>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="ai-ui__section">
        <h3>手动补充</h3>
        <input
          type="text"
          aria-label="补充段来源标签"
          placeholder="来源标签，例如：本场补充约定"
          value={manualLabel}
          disabled={disabled}
          onChange={(event) => setManualLabel(event.target.value)}
        />
        <textarea
          aria-label="补充段内容"
          rows={3}
          placeholder="补充进入本次上下文的文本"
          value={manualText}
          disabled={disabled}
          onChange={(event) => setManualText(event.target.value)}
        />
        <div className="ai-ui__actions">
          <button type="button" disabled={disabled || !canAddManual} onClick={handleAddManual}>
            加入上下文快照
          </button>
        </div>
      </div>

      {onSavePreset !== undefined && (
        <div className="ai-ui__section">
          <h3>上下文配置预设</h3>
          <p className="ai-ui__hint">
            当前预设：{presetSettings.selectedPresetName ?? '未选择'} · 排除 <span className="xi-numeric">{presetSettings.excludedSegmentIds.length}</span> 段
          </p>
          {savedPresets.length > 0 && (
            <div className="ai-ui__actions" role="group" aria-label="已保存预设">
              {savedPresets.map((name) => (
                <button
                  key={name}
                  type="button"
                  disabled={disabled}
                  aria-pressed={presetSettings.selectedPresetName === name}
                  onClick={() => onSelectPreset?.(name)}
                >
                  {name}
                </button>
              ))}
              <button
                type="button"
                disabled={disabled || presetSettings.selectedPresetName === null}
                onClick={() => onSelectPreset?.(null)}
              >
                取消应用预设
              </button>
            </div>
          )}
          <div className="ai-ui__actions">
            <input
              type="text"
              aria-label="上下文配置预设名称"
              placeholder="预设名称"
              value={presetName}
              disabled={disabled}
              onChange={(event) => setPresetName(event.target.value)}
            />
            <button
              type="button"
              disabled={disabled || normalizeContextPresetName(presetName) === null}
              onClick={() => {
                const name = normalizeContextPresetName(presetName);
                if (name !== null) {
                  onSavePreset(name);
                  setPresetName('');
                }
              }}
            >
              保存当前排除项与补充段为预设
            </button>
          </div>
          <p className="ai-ui__hint">保存的预设名称、排除段与手动补充段会作用于后续 buildSnapshot 与生成 prompt。</p>
        </div>
      )}
    </section>
  );
}
