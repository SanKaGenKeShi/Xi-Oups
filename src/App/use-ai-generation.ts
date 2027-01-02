import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { buildGenerationPrompt, type GenerationMode } from '../core/ai/generation-modes';
import { renderPromptTemplate, validatePromptTemplate, type PromptTemplate } from '../core/ai/prompt-template';
import { buildDialoguePolishPrompt, type DialoguePolishTask, type VoiceSampleInjectionInput } from '../core/ai/dialogue-polish';
import { wrapManuscriptForPrompt } from '../core/context/prompt-guard';
import { appendOperationHistory, buildRetryOperationParams, type OperationHistoryEntry } from '../core/ai/operation-history';
import { buildSummaryTaskPrompt, type SummaryRequest } from '../core/ai/summary-suggestions';
import { SuggestionBlockSchema, type SuggestionBlock } from '../core/diff/suggestion-block';
import type { LayeredContextSnapshot } from '../core/context/context-assembler';
import type { StructureNode } from '../core/workspace/project-model';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import { startAiStream, type AiStreamCompletion, type AiStreamHandle } from '../platform';
import { DEFAULT_AI_PROVIDER_ID, type WorkspaceProject } from './shared';

export interface StreamState {
  readonly operationId: string;
  readonly slotId: string;
  readonly draftText: string;
}

export function slotToTaskKind(slotId: string): 'continue_writing' | 'consistency_review' | 'incremental_fact_extraction' | 'summary' {
  if (slotId === 'long-form-review') return 'consistency_review';
  if (slotId === 'card-fact-extraction') return 'incremental_fact_extraction';
  if (slotId === 'summary-extraction') return 'summary';
  return 'continue_writing';
}

export function buildSummaryRequest(
  operationId: string,
  activeSceneId: string | null,
  activeSceneNode: StructureNode | null,
  activeSceneText: string,
  characterNames: readonly string[],
  selectedPresetName: string | null | undefined,
): SummaryRequest | null {
  if (activeSceneId === null) return null;
  return {
    operationId,
    snapshotId: `xiopus-context-${selectedPresetName ?? 'default'}`,
    slotId: 'summary-extraction',
    sources: [{
      sourceId: activeSceneId,
      scope: activeSceneNode?.parentNodeId === null ? 'volume' : 'chapter',
      displayTitle: activeSceneNode?.displayTitle ?? '当前场景',
      manuscriptText: activeSceneText,
      characterNames: [...characterNames],
      styleConstraints: [],
    }],
    candidateCount: 3,
  };
}

interface AiGenerationDeps {
  readonly project: WorkspaceProject | null;
  readonly activeSceneId: string | null;
  readonly activeSceneText: string;
  readonly activeSceneNode: StructureNode | null;
  readonly contextSnapshot: LayeredContextSnapshot;
  readonly activeSuggestion: SuggestionBlock | null;
  readonly viewpointCharacter: string | null;
  readonly characterNames: readonly string[];
  readonly selectedPresetName: string | null | undefined;
  readonly customBaseUrlByProvider: Readonly<Record<string, string>>;
  readonly modelBySlot: Readonly<Record<string, string>>;
  readonly generationMode: GenerationMode;
  readonly promptTemplates: readonly PromptTemplate[];
  readonly selectedPromptTemplateId: string | null;
  readonly workspaceStore: WorkspaceStore;
  readonly dialogueContext: { readonly task: DialoguePolishTask } | null;
  readonly aiHandleRef: MutableRefObject<AiStreamHandle | null>;
  readonly streamedDraftRef: MutableRefObject<string>;
  readonly streamState: StreamState | null;
  readonly setStreamState: Dispatch<SetStateAction<StreamState | null>>;
  readonly setOperationHistory: Dispatch<SetStateAction<readonly OperationHistoryEntry[]>>;
  readonly setActiveSuggestion: Dispatch<SetStateAction<SuggestionBlock | null>>;
  readonly setDraftSuggestion: Dispatch<SetStateAction<SuggestionBlock | null>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setAiErrorText: Dispatch<SetStateAction<string | null>>;
  readonly handleModelSuggestionOutput: (slotId: string, rawOutput: string) => void;
}

export function useAiGeneration(deps: AiGenerationDeps) {
  const {
    project, activeSceneId, activeSceneText, activeSceneNode, contextSnapshot, activeSuggestion,
    viewpointCharacter, characterNames, selectedPresetName,
    customBaseUrlByProvider, modelBySlot, generationMode, promptTemplates,
    selectedPromptTemplateId, workspaceStore, dialogueContext,
    aiHandleRef, streamedDraftRef, streamState, setStreamState, setOperationHistory,
    setActiveSuggestion, setDraftSuggestion, setSlotStatusText, setAiErrorText,
    handleModelSuggestionOutput,
  } = deps;

  const handleRetryOperation = useCallback((failedEntry: OperationHistoryEntry) => {
    const params = buildRetryOperationParams(failedEntry, uuidv7(), 'user_regenerate');
    void startAiStream({
      operationId: params.operationId,
      projectId: params.projectId,
      providerId: params.providerId,
      taskKind: slotToTaskKind(params.slotId),
      slotId: params.slotId,
      baseUrl: customBaseUrlByProvider[params.providerId],
      prompt: '重试上次失败或取消的 AI 任务；仅输出建议文本，不得直接改写正文。',
      onChunk: (chunk) => setStreamState((previous) => previous === null ? previous : { ...previous, draftText: previous.draftText + chunk.deltaText }),
      onCompletion: (completion) => setSlotStatusText(`重试任务 ${params.operationId}：${completion.reason}`),
    }).catch((error: unknown) => setAiErrorText(`重试失败：${String(error)}`));
  }, [customBaseUrlByProvider]);

  const handleCancelAiOperation = useCallback(() => {
    const handle = aiHandleRef.current;
    if (handle === null) {
      setSlotStatusText('当前没有运行中的 AI 流式任务');
      return;
    }
    void handle.cancel().then((cancelled) => {
      setSlotStatusText(cancelled ? 'AI 流式任务已显式取消' : 'AI 流式任务已结束或无法取消');
    }).catch((error: unknown) => {
      setAiErrorText(`取消 AI 操作失败：${String(error)}`);
    });
  }, []);

  const handleRunSlot = useCallback((slotId: string) => {
    if (project === null) {
      setAiErrorText('作品尚未创建，无法启动 AI 操作');
      return;
    }
    if (aiHandleRef.current !== null) {
      setAiErrorText('已有 AI 流式任务运行中，请先取消或等待完成');
      return;
    }
    // L0/L1 无模型时仍允许通过默认 provider 发起显式人工请求；档位在调用历史与审阅门槛中生效。
    const currentAutonomyLevel = workspaceStore.autonomyLevel;
    const streamedProviderId = modelBySlot[slotId] ?? DEFAULT_AI_PROVIDER_ID;
    // 实际发送内容与七层上下文预览同源，正文只作为变量值经高熵分隔符包裹发送。
    const generationBundle = buildGenerationPrompt({
      mode: generationMode,
      sceneText: activeSceneText,
      characterSheet: contextSnapshot.includedSegments.map((segment) => segment.text).join('\n'),
      targetViewpointName: viewpointCharacter,
      tenseTarget: null,
      emotionTarget: null,
      styleConstraints: [],
    });
    const activeTemplate = promptTemplates.find((template) => template.templateId === selectedPromptTemplateId);
    let systemPrompt = generationBundle.systemPrompt;
    if (activeTemplate !== undefined) {
      validatePromptTemplate(activeTemplate);
      const guarded = wrapManuscriptForPrompt(activeSceneText);
      const rendered = renderPromptTemplate(
        activeTemplate,
        { SceneText: activeSceneText, CharacterSheet: generationBundle.systemPrompt },
        activeTemplate.wrapManuscriptWithDelimiter ? guarded : null,
      );
      systemPrompt = `${rendered.systemPrompt}\n${generationBundle.systemPrompt}`;
    }
    const summaryRequest = slotId === 'summary-extraction'
      ? buildSummaryRequest(uuidv7(), activeSceneId, activeSceneNode, activeSceneText, characterNames, selectedPresetName)
      : null;
    const summaryPrompt = summaryRequest === null ? null : buildSummaryTaskPrompt(summaryRequest);
    const dialoguePrompt = slotId === 'dialogue-polish' && dialogueContext !== null
      ? buildDialoguePolishPrompt({
          operationId: uuidv7(),
          slotId: 'dialogue-polish',
          characterId: dialogueContext.task.characterId,
          characterName: dialogueContext.task.characterName,
          sceneText: dialogueContext.task.sceneText,
          originalUtterance: dialogueContext.task.originalUtterance,
          voiceSamples: [...dialogueContext.task.positiveSamples, ...dialogueContext.task.negativeSamples].map(
            (sample): VoiceSampleInjectionInput => ({
              sampleId: sample.sampleId,
              characterId: sample.characterId,
              characterName: sample.characterName,
              polarity: sample.polarity,
              utterance: sample.utterance,
              context: sample.note,
              emotion: null,
            }),
          ),
          styleConstraints: dialogueContext.task.styleConstraints,
          candidateCount: 3,
        })
      : null;
    const prompt = summaryPrompt !== null
      ? [summaryPrompt.systemPrompt, summaryPrompt.wrappedManuscript].join('\n')
      : dialoguePrompt !== null
        ? [dialoguePrompt.systemPrompt, dialoguePrompt.wrappedSceneText].join('\n')
        : [
            ...contextSnapshot.includedSegments.map((segment) => `[${segment.sourceLabel}]\n${segment.text}`),
            systemPrompt,
            generationBundle.wrappedManuscript,
          ].join('\n');
    const operationId = uuidv7();
    streamedDraftRef.current = '';
    void (async () => {
      try {
        const handle = await startAiStream({
          operationId,
          projectId: project.projectId,
          providerId: streamedProviderId,
          taskKind: slotToTaskKind(slotId),
          slotId,
          baseUrl: customBaseUrlByProvider[streamedProviderId],
          autonomyLevel: workspaceStore.autonomyLevel,
          prompt,
          onChunk: (chunk) => {
            streamedDraftRef.current += chunk.deltaText;
            setStreamState((previous) => previous === null ? previous : {
              ...previous,
              draftText: previous.draftText + chunk.deltaText,
            });
          },
          onCompletion: (completion: AiStreamCompletion) => {
            aiHandleRef.current = null;
            if (completion.reason === 'completed') {
              setSlotStatusText(`任务槽位 ${slotId} 流式完成，建议在审阅区人工裁决`);
            } else if (completion.reason === 'cancelled') {
              setSlotStatusText(`任务槽位 ${slotId} 已取消`);
            } else {
              setAiErrorText(`任务槽位 ${slotId} 失败：${completion.errorMessage ?? '未知错误'}`);
            }
            if (completion.reason === 'completed') {
              handleModelSuggestionOutput(slotId, streamedDraftRef.current);
            }
            setStreamState(null);
          },
        });
        aiHandleRef.current = handle;
        setOperationHistory((previous) => appendOperationHistory(previous, {
          entryId: uuidv7(),
          operationId: handle.operationId,
          projectId: project.projectId,
          rootOperationId: handle.operationId,
          attemptNumber: 1,
          slotId: slotId as OperationHistoryEntry['slotId'],
          providerId: streamedProviderId,
          modelId: streamedProviderId,
          snapshotId: '',
          autonomyLevel: currentAutonomyLevel,
          status: 'running',
          startedAt: new Date().toISOString(),
          finishedAt: null,
          usage: null,
          retryReason: null,
          parentOperationId: null,
          errorMessage: null,
          idempotencyKey: handle.operationId,
        }));
        setStreamState({ operationId: handle.operationId, slotId, draftText: '' });
        setSlotStatusText(`任务槽位 ${slotId} 已通过 ${streamedProviderId} 启动真实流式请求`);
      } catch (error: unknown) {
        aiHandleRef.current = null;
        setStreamState(null);
        setAiErrorText(`任务槽位 ${slotId} 启动失败：${String(error)}`);
      }
    })();
  }, [activeSceneId, activeSceneNode, activeSceneText, characterNames, contextSnapshot.includedSegments, customBaseUrlByProvider, dialogueContext, generationMode, handleModelSuggestionOutput, modelBySlot, project, promptTemplates, selectedPresetName, selectedPromptTemplateId, viewpointCharacter, workspaceStore.autonomyLevel]);

  const handleFinalizeStreamDraft = useCallback(() => {
    if (streamState === null || activeSceneId === null) return;
    const draftText = streamState.draftText.trim();
    if (draftText.length === 0) {
      setAiErrorText('流式输出为空，无法生成建议块');
      return;
    }
    setActiveSuggestion(
      SuggestionBlockSchema.parse({
        id: uuidv7(),
        sceneId: activeSceneId,
        originalText: activeSceneText,
        suggestedText: draftText,
        status: 'pending',
        origin: 'ai',
        snapshotBeforeAcceptance: null,
        acceptedText: null,
      }),
    );
    setStreamState(null);
    setDraftSuggestion(activeSuggestion);
    setSlotStatusText('已生成待审阅建议块草稿；请逐条人工裁决，采纳前会先留快照');
  }, [activeSceneId, activeSceneText, activeSuggestion, setActiveSuggestion, setDraftSuggestion, setSlotStatusText, setStreamState, streamState]);

  return {
    handleRetryOperation,
    handleCancelAiOperation,
    handleRunSlot,
    handleFinalizeStreamDraft,
  };
}
