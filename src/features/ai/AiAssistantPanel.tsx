import { useState } from 'react';
import type { AutonomyLevel } from '../../core/automation/autonomy-policy';
import type { TaskSlotConfig } from '../../core/ai/task-slots';
import type { ContextSegment, ContextSnapshot } from '../../core/context/context-snapshot';
import type { PartialAcceptance, SuggestionBlock } from '../../core/diff/suggestion-block';
import type { PanelVisibility } from '../app-state/store-types';
import { SuggestionReviewPane } from '../interaction';
import { ContextPreviewPane } from './ContextPreviewPane';
import type { ContextPresetSettings } from './context-preset-ui';
import { TaskSlotPanel } from './TaskSlotPanel';
import { isSidebarVisibleUnderLevel } from './task-slot-ui';

export interface AiAssistantPanelProps {
  readonly slots: readonly TaskSlotConfig[];
  readonly availableModels: readonly string[];
  readonly autonomyLevel: AutonomyLevel;
  readonly panels: PanelVisibility;
  readonly contextSnapshot: ContextSnapshot;
  readonly activeSuggestion?: SuggestionBlock;
  readonly onAutonomyLevelChange: (level: AutonomyLevel) => void;
  readonly onShutdownAi: (next: { readonly level: AutonomyLevel; readonly panels: PanelVisibility }) => void;
  readonly onModelChange: (slotId: TaskSlotConfig['slotId'], modelId: string) => void;
  readonly onRunSlot: (slotId: TaskSlotConfig['slotId']) => void;
  readonly onToggleContextSegment: (segmentId: string, included: boolean) => void;
  readonly onAddManualContextSegment: (segment: ContextSegment) => void;
  readonly onSaveContextPreset?: (presetName: string) => void;
  readonly savedContextPresets?: readonly string[];
  readonly contextPresetSettings?: ContextPresetSettings;
  readonly onSelectContextPreset?: (presetName: string | null) => void;
  readonly onAcceptSuggestion?: (suggestion: SuggestionBlock, acceptedText: string) => void;
  readonly onRejectSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onPartialAcceptSuggestion?: (
    suggestion: SuggestionBlock,
    acceptance: PartialAcceptance,
  ) => void;
  readonly onSaveSuggestionDraft?: (suggestion: SuggestionBlock, draftText: string) => void;
}

export function AiAssistantPanel({
  slots,
  availableModels,
  autonomyLevel,
  panels,
  contextSnapshot,
  activeSuggestion,
  onAutonomyLevelChange,
  onShutdownAi,
  onModelChange,
  onRunSlot,
  onToggleContextSegment,
  onAddManualContextSegment,
  onSaveContextPreset,
  savedContextPresets,
  contextPresetSettings,
  onSelectContextPreset,
  onAcceptSuggestion,
  onRejectSuggestion,
  onPartialAcceptSuggestion,
  onSaveSuggestionDraft,
}: AiAssistantPanelProps) {
  const [activeTab, setActiveTab] = useState<'slots' | 'context' | 'suggestion'>('slots');
  const isVisible = isSidebarVisibleUnderLevel(autonomyLevel, panels);

  if (!isVisible) {
    return (
      <section className="ai-ui" aria-label="AI 辅助">
        <p className="ai-ui__hint">AI 已关闭（L0 纯手写）。正文与角色卡保持纯手写状态，不主动触发任何任务。</p>
      </section>
    );
  }

  return (
    <section className="ai-ui" aria-label="AI 辅助">
      <div className="ai-ui__actions" role="tablist" aria-label="AI 侧栏视图">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'slots'}
          onClick={() => setActiveTab('slots')}
        >
          任务槽位
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'context'}
          onClick={() => setActiveTab('context')}
        >
          上下文快照
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'suggestion'}
          onClick={() => setActiveTab('suggestion')}
        >
          建议块审阅{activeSuggestion !== undefined ? ' · ' : ''}
          {activeSuggestion !== undefined && <span className="xi-numeric">1</span>}
        </button>
      </div>

      {activeTab === 'slots' && (
        <TaskSlotPanel
          slots={slots}
          availableModels={availableModels}
          autonomyLevel={autonomyLevel}
          panels={panels}
          onAutonomyLevelChange={onAutonomyLevelChange}
          onShutdownAi={onShutdownAi}
          onModelChange={onModelChange}
          onRunSlot={onRunSlot}
        />
      )}

      {activeTab === 'context' && (
        <ContextPreviewPane
          snapshot={contextSnapshot}
          onToggleSegment={onToggleContextSegment}
          onAddManualSegment={onAddManualContextSegment}
          onSavePreset={onSaveContextPreset}
          savedPresets={savedContextPresets}
          presetSettings={contextPresetSettings}
          onSelectPreset={onSelectContextPreset}
        />
      )}

      {activeTab === 'suggestion' && (
        activeSuggestion === undefined ? (
          <p className="ai-ui__hint">暂无待审阅建议块。建议块附中文词级 diff，须经人工裁决才写入正文真源。</p>
        ) : (
          <SuggestionReviewPane
            suggestion={activeSuggestion}
            onAccept={(suggestion, acceptedText) => onAcceptSuggestion?.(suggestion, acceptedText)}
            onReject={(suggestion) => onRejectSuggestion?.(suggestion)}
            onPartialAccept={(suggestion, acceptance) =>
              onPartialAcceptSuggestion?.(suggestion, acceptance)
            }
            onSaveDraft={
              onSaveSuggestionDraft === undefined
                ? undefined
                : (suggestion, draftText) => onSaveSuggestionDraft(suggestion, draftText)
            }
          />
        )
      )}
    </section>
  );
}
