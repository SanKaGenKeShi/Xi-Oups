import { useEffect, useRef, useState } from 'react';
import {
  OUTLINE_GENERATION_STEPS,
  buildOutlineGenerationRequest,
  type OutlineGenerationStepDefinition,
  type OutlineGenerationStepId,
} from './outline-p1-helpers';
import './outline-ui.css';

export interface OutlineGenerationConfirmation {
  readonly stepId: OutlineGenerationStepId;
  readonly acceptedText: string;
}

export interface OutlineGenerationRequestPayload {
  readonly stepId: OutlineGenerationStepId;
  readonly instruction: string;
  readonly confirmedDrafts: Readonly<Partial<Record<OutlineGenerationStepId, string>>>;
  readonly delimiter: string;
  readonly wrappedText: string;
}

export interface OutlineGenerationPanelProps {
  readonly onRequestStepDraft?: (request: OutlineGenerationRequestPayload) => void;
  readonly onConfirmStepDraft?: (confirmation: OutlineGenerationConfirmation) => void;
  readonly onRejectStepDraft?: (stepId: OutlineGenerationStepId) => void;
  readonly streamedDraft?: string;
  readonly streamingStepId?: OutlineGenerationStepId;
  readonly disabled?: boolean;
}

const STEP_ID_SET = new Set<OutlineGenerationStepId>(
  OUTLINE_GENERATION_STEPS.map((step) => step.stepId),
);

function nextStepAfter(
  stepId: OutlineGenerationStepId,
): OutlineGenerationStepDefinition | null {
  return OUTLINE_GENERATION_STEPS.find((step) => step.order > stepIdToOrder(stepId)) ?? null;
}

function stepIdToOrder(stepId: OutlineGenerationStepId): number {
  return OUTLINE_GENERATION_STEPS.find((step) => step.stepId === stepId)?.order ?? 0;
}

export function OutlineGenerationPanel({
  onRequestStepDraft,
  onConfirmStepDraft,
  onRejectStepDraft,
  streamedDraft,
  streamingStepId,
  disabled = false,
}: OutlineGenerationPanelProps) {
  const [seedText, setSeedText] = useState('');
  const [activeStepId, setActiveStepId] = useState<OutlineGenerationStepId>('synopsis');
  const [confirmedDrafts, setConfirmedDrafts] = useState<Partial<Record<OutlineGenerationStepId, string>>>({});
  const [pendingDraft, setPendingDraft] = useState<string>('');
  const [editingDraft, setEditingDraft] = useState<string>('');
  const [manualEditOverride, setManualEditOverride] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const lastAppliedStreamRef = useRef<string>('');

  const activeStep =
    OUTLINE_GENERATION_STEPS.find((step) => step.stepId === activeStepId) ??
    OUTLINE_GENERATION_STEPS[0];
  const completedStepIds = Object.keys(confirmedDrafts).filter((stepId): stepId is OutlineGenerationStepId =>
    STEP_ID_SET.has(stepId as OutlineGenerationStepId),
  );

  // 流式 chunk 只在未手工改写时回填，避免覆盖人工正在编辑的草稿。
  useEffect(() => {
    if (streamedDraft === undefined) {
      return;
    }
    if (streamingStepId !== undefined && streamingStepId !== activeStepId) {
      setActiveStepId(streamingStepId);
      return;
    }
    if (manualEditOverride) {
      return;
    }
    if (
      lastAppliedStreamRef.current !== '' &&
      !streamedDraft.startsWith(lastAppliedStreamRef.current)
    ) {
      setManualEditOverride(true);
      return;
    }
    setPendingDraft(streamedDraft);
    setEditingDraft('');
    lastAppliedStreamRef.current = streamedDraft;
  }, [streamedDraft, streamingStepId, activeStepId, manualEditOverride]);

  const requestDraftForStep = (step: OutlineGenerationStepDefinition) => {
    const userInput = seedText.trim();
    if (userInput === '') {
      setNotice('请先填写故事种子或已确认的上一步草稿');
      return;
    }
    const request = buildOutlineGenerationRequest(step, userInput, confirmedDrafts);
    setPendingDraft('');
    setEditingDraft('');
    setManualEditOverride(false);
    lastAppliedStreamRef.current = '';
    setNotice('草稿仅为待人工确认的建议，不写入正文真源');
    onRequestStepDraft?.({
      stepId: request.stepId,
      instruction: request.instruction,
      confirmedDrafts: request.confirmedDrafts,
      delimiter: request.promptEnvelope.delimiter,
      wrappedText: request.promptEnvelope.wrappedText,
    });
  };

  const clearDraftState = () => {
    setPendingDraft('');
    setEditingDraft('');
    setManualEditOverride(false);
    lastAppliedStreamRef.current = '';
  };

  const confirmDraft = () => {
    const acceptedText = editingDraft === '' ? pendingDraft.trim() : editingDraft.trim();
    if (acceptedText === '') {
      setNotice('请填写或采纳草稿内容后再确认');
      return;
    }
    const nextConfirmedDrafts = { ...confirmedDrafts, [activeStepId]: acceptedText };
    setConfirmedDrafts(nextConfirmedDrafts);
    onConfirmStepDraft?.({ stepId: activeStepId, acceptedText });
    const nextStep = nextStepAfter(activeStepId);
    if (nextStep !== null) {
      setActiveStepId(nextStep.stepId);
    }
    clearDraftState();
    setNotice(
      nextStep === null
        ? '四步草稿均已人工确认；正文真源仍保持未改动'
        : `${activeStep.label}已人工确认；请确认下一步「${nextStep.label}」`,
    );
  };

  const rejectDraft = () => {
    onRejectStepDraft?.(activeStepId);
    clearDraftState();
    setNotice(`${activeStep.label}草稿已拒绝，未写入任何真源`);
  };

  const displayedDraft = editingDraft === '' ? pendingDraft : editingDraft;
  const isStreamingCurrentStep =
    streamingStepId !== undefined &&
    streamingStepId === activeStepId &&
    streamedDraft !== undefined &&
    streamedDraft !== '';

  return (
    <section className="outline-pane" aria-label="AI 从零到纲">
      <header className="outline-pane__header">
        <h3>AI 从零到纲</h3>
        <span className="outline-pane__hint">四步渐进披露，每步产出均交人工确认</span>
      </header>

      <div className="outline-pane__section">
        <h4>故事种子</h4>
        <textarea
          aria-label="故事种子"
          value={seedText}
          disabled={disabled}
          placeholder="输入梗概种子；正文与用户输入均以高熵分隔符包裹，不参与模板编译"
          onChange={(changeEvent) => setSeedText(changeEvent.target.value)}
        />
      </div>

      <ol className="foreshadow-board__list" aria-label="四步向导">
        {OUTLINE_GENERATION_STEPS.map((step) => (
          <li
            className="foreshadow-board__item"
            key={step.stepId}
            aria-current={step.stepId === activeStepId ? 'step' : undefined}
          >
            <p>
              步骤 <span className="xi-numeric">{step.order}</span> · {step.label}
              {completedStepIds.includes(step.stepId) && '（已人工确认）'}
            </p>
            <p className="outline-pane__hint">{step.instruction}</p>
            <div className="outline-pane__actions">
              <button
                type="button"
                aria-pressed={step.stepId === activeStepId}
                disabled={disabled}
                onClick={() => {
                  setActiveStepId(step.stepId);
                  setNotice(null);
                }}
              >
                选择此步
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setActiveStepId(step.stepId);
                  requestDraftForStep(step);
                }}
              >
                生成{step.outputLabel}
              </button>
            </div>
          </li>
        ))}
      </ol>

      <div className="outline-pane__section" aria-label="当前步骤人工裁决">
        <h4>
          {activeStep.outputLabel} · 人工确认
        </h4>
        {notice !== null && <p className="outline-pane__hint">{notice}</p>}
        {isStreamingCurrentStep && (
          <p className="outline-pane__hint">
            AI 流式回填中（<span className="xi-numeric">{streamedDraft.length}</span> 字）
          </p>
        )}
        <textarea
          aria-label={`${activeStep.outputLabel}草稿`}
          value={displayedDraft}
          disabled={disabled}
          placeholder="草稿由上方生成动作或流式回填提供；可直接编辑后确认，绝不自动落盘"
          onChange={(changeEvent) => {
            setEditingDraft(changeEvent.target.value);
            setManualEditOverride(true);
          }}
        />
        {displayedDraft !== '' && (
          <p className="outline-pane__hint">
            草稿来源：{manualEditOverride ? '人工编辑' : '待确认建议'}{' '}
            <span className="xi-numeric">{displayedDraft.length}</span> 字
          </p>
        )}
        <div className="outline-pane__actions">
          <button type="button" disabled={disabled} onClick={confirmDraft}>
            确认采纳
          </button>
          <button type="button" disabled={disabled} onClick={rejectDraft}>
            拒绝草稿
          </button>
        </div>
      </div>
    </section>
  );
}
