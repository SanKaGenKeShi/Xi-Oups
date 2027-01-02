import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { markSnapshotBeforeAcceptance, SuggestionBlockSchema, type PartialAcceptance, type SuggestionBlock } from '../core/diff/suggestion-block';
import { validateExtractionResultsForQueue } from '../core/ai/extraction-queue-validation';
import { formatSummarySuggestions, parseSummaryModelOutputs } from '../core/ai/summary-suggestions';
import { buildSummaryRequest } from './use-ai-generation';
import type { ReviewQueueItem } from '../features/interaction/review-queue';
import type { CharacterCard } from '../core/character/character-card';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { StructureNode } from '../core/workspace/project-model';
import { platformClient } from '../platform';
import type { WorkspaceProject } from './shared';

interface SuggestionActionsDeps {
  readonly project: WorkspaceProject | null;
  readonly activeSceneId: string | null;
  readonly activeSceneText: string;
  readonly activeSceneRelativePath: string;
  readonly selectedNode: StructureNode | null;
  readonly nodes: readonly StructureNode[];
  readonly characterCards: readonly CharacterCard[];
  readonly selectedPresetName: string | null | undefined;
  readonly sceneTextByNodeRef: MutableRefObject<Readonly<Record<string, string>>>;
  readonly lastAcceptedSuggestion: { readonly suggestion: SuggestionBlock; readonly beforeText: string } | null;
  readonly setLastAcceptedSuggestion: Dispatch<SetStateAction<{ readonly suggestion: SuggestionBlock; readonly beforeText: string } | null>>;
  readonly setActiveSuggestion: Dispatch<SetStateAction<SuggestionBlock | null>>;
  readonly setDraftSuggestion: Dispatch<SetStateAction<SuggestionBlock | null>>;
  readonly setUndoHistory: Dispatch<SetStateAction<readonly import('./shared').UndoEntry[]>>;
  readonly setRedoHistory: Dispatch<SetStateAction<readonly import('./shared').UndoEntry[]>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setAiErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setPendingSummarySuggestions: Dispatch<SetStateAction<readonly string[]>>;
  readonly setPendingSummaryTexts: Dispatch<SetStateAction<readonly string[]>>;
  readonly setAutomationQueueItems: Dispatch<SetStateAction<readonly ReviewQueueItem[]>>;
  readonly setPendingExtractionRejections: Dispatch<SetStateAction<readonly string[]>>;
  readonly workspaceStore: WorkspaceStore;
  readonly emitAutomationEvent: (eventType: 'suggestion_accepted') => void;
  readonly sceneRelativePathForNode: (node: StructureNode | null, nodeId: string) => string;
}

export function useSuggestionActions(deps: SuggestionActionsDeps) {
  const {
    project, activeSceneId, activeSceneText, activeSceneRelativePath, selectedNode, nodes,
    characterCards, selectedPresetName, sceneTextByNodeRef, lastAcceptedSuggestion,
    setLastAcceptedSuggestion, setActiveSuggestion, setDraftSuggestion, setUndoHistory,
    setRedoHistory, setSceneTextByNode, setSlotStatusText, setAiErrorText,
    setPendingSummarySuggestions, setPendingSummaryTexts, setAutomationQueueItems,
    setPendingExtractionRejections, workspaceStore, emitAutomationEvent, sceneRelativePathForNode,
  } = deps;

  const createSuggestionBlockFromDraft = useCallback((rawOutput: string): SuggestionBlock | null => {
    const draftText = rawOutput.trim();
    if (draftText.length === 0 || activeSceneId === null) return null;
    return SuggestionBlockSchema.parse({
      id: uuidv7(),
      sceneId: activeSceneId,
      originalText: activeSceneText,
      suggestedText: draftText,
      status: 'pending',
      origin: 'ai',
      snapshotBeforeAcceptance: null,
      acceptedText: null,
    });
  }, [activeSceneId, activeSceneText]);

  const handleModelSuggestionOutput = useCallback((slotId: string, rawOutput: string, summaryOperationId?: string) => {
    if (slotId === 'summary-extraction') {
      const summaryRequest = buildSummaryRequest(summaryOperationId ?? uuidv7(), activeSceneId, selectedNode, activeSceneText, characterCards.map((card) => card.canonicalName), selectedPresetName);
      if (summaryRequest === null) {
        setAiErrorText('未选择场景，无法构造摘要建议');
        return;
      }
      let summaryOutputs;
      try {
        summaryOutputs = parseSummaryModelOutputs(rawOutput, summaryRequest.candidateCount);
      } catch {
        setAiErrorText('摘要输出未通过 schema 校验，未生成建议');
        return;
      }
      const bundle = formatSummarySuggestions(summaryRequest, summaryOutputs);
      setPendingSummarySuggestions(bundle.candidates.flatMap((candidate) => candidate.titleSuggestions));
      setPendingSummaryTexts(bundle.candidates.map((candidate) => candidate.summaryText));
      setSlotStatusText(`摘要建议 ${bundle.candidates.length} 条已入待确认队列，未改动正文真源`);
      return;
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawOutput);
    } catch {
      const suggestion = createSuggestionBlockFromDraft(rawOutput);
      if (suggestion === null) {
        setAiErrorText(`${slotId} 输出为空或未选择场景，未生成建议块`);
        return;
      }
      setActiveSuggestion(suggestion);
      setDraftSuggestion(suggestion);
      setSlotStatusText(`任务槽位 ${slotId} 普通文本输出已转为待审阅建议块，未改动正文真源`);
      return;
    }
    if (slotId === 'card-fact-extraction') {
      const validation = validateExtractionResultsForQueue(parsedJson);
      if (!validation.accepted || validation.mapping === null) {
        setAiErrorText(`卡片抽取输出未通过校验，未入队：${validation.reason ?? validation.reasonCode ?? '未知原因'}`);
        return;
      }
      const mapping = validation.mapping;
      const queuedItems: ReviewQueueItem[] = [];
      const rejectedReasons: string[] = mapping.rejectedClaims.map((claim) => `${claim.claimId}：${claim.reason}`);
      for (const entry of mapping.pendingEntries) {
        const matchedCard = entry.entityId !== null
          ? characterCards.find((card) => card.id === entry.entityId)
          : characterCards.find((card) =>
            card.canonicalName === entry.entityName || card.displayName === entry.entityName ||
            card.aliasTable.some((alias) => alias.text === entry.entityName));
        if (matchedCard === undefined) {
          rejectedReasons.push(`${entry.entryId}：无法按实体标识解析真实角色卡 UUID，拒绝入队`);
          continue;
        }
        queuedItems.push({
          itemId: entry.entryId,
          riskLevel: 'high' as const,
          incrementalFact: {
            factId: entry.entryId,
            kind: entry.factKind,
            characterId: matchedCard.id,
            claim: entry.claimText,
            narrativeAnchor: entry.narrativeAnchor === null
              ? { sceneId: activeSceneId ?? '', narrativeOrder: selectedNode?.narrativeOrder ?? 0 }
              : entry.narrativeAnchor,
          },
          reviewNote: `待确认抽取条目（${entry.entityKind}）须人工裁决，不写真源`,
        });
      }
      setAutomationQueueItems((previous) => [...previous, ...queuedItems]);
      setPendingExtractionRejections(rejectedReasons);
      setSlotStatusText(`抽取候选 ${queuedItems.length} 条待确认，拒绝 ${rejectedReasons.length} 条，未改卡片真源`);
    }
  }, [activeSceneId, activeSceneText, characterCards, createSuggestionBlockFromDraft, selectedNode, selectedPresetName]);

  const createSnapshotBeforeAcceptance = useCallback(async (suggestion: SuggestionBlock) => {
    if (project === null) {
      throw new Error('作品尚未落盘，无法生成采纳前快照');
    }
    const result = await platformClient.createSnapshot({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId: suggestion.sceneId,
      label: `采纳前快照 · ${suggestion.id}`,
      reason: 'before_ai_acceptance',
    });
    return markSnapshotBeforeAcceptance(suggestion, result.snapshot_id);
  }, [project]);

  const writeAcceptedTextToSource = useCallback(async (sceneId: string, acceptedText: string) => {
    if (project === null) {
      throw new Error('作品尚未落盘，无法写回真源');
    }
    const relativePath = sceneId === activeSceneId
      ? activeSceneRelativePath
      : sceneRelativePathForNode(nodes.find((node) => node.nodeId === sceneId) ?? null, sceneId);
    await platformClient.saveSceneText({
      projectDirectory: project.projectDirectory,
      projectId: project.projectId,
      sceneId,
      sceneRelativePath: relativePath,
      text: acceptedText,
    });
  }, [activeSceneId, activeSceneRelativePath, nodes, project, sceneRelativePathForNode]);

  const handleAcceptSuggestion = useCallback((suggestion: SuggestionBlock, acceptedText: string) => {
    void (async () => {
      try {
        const withSnapshot = await createSnapshotBeforeAcceptance(suggestion);
        const beforeText = sceneTextByNodeRef.current[suggestion.sceneId] ?? '';
        await writeAcceptedTextToSource(suggestion.sceneId, acceptedText);
        setLastAcceptedSuggestion({ suggestion, beforeText });
        setUndoHistory([]);
        setRedoHistory([]);
        setSceneTextByNode((previous) => ({ ...previous, [suggestion.sceneId]: acceptedText }));
        setActiveSuggestion(null);
        setDraftSuggestion(null);
        setSlotStatusText(`建议块已留快照 ${withSnapshot.snapshotBeforeAcceptance} 并人工采纳写回真源`);
        workspaceStore.setSaveStatus('saved');
        emitAutomationEvent('suggestion_accepted');
      } catch (error: unknown) {
        setAiErrorText(`建议块采纳失败，正文真源未改动：${String(error)}`);
      }
    })();
  }, [createSnapshotBeforeAcceptance, emitAutomationEvent, sceneTextByNodeRef, setActiveSuggestion, setAiErrorText, setDraftSuggestion, setLastAcceptedSuggestion, setRedoHistory, setSceneTextByNode, setSlotStatusText, setUndoHistory, workspaceStore, writeAcceptedTextToSource]);

  const handleUndoAcceptedSuggestion = useCallback(() => {
    if (lastAcceptedSuggestion === null || project === null) {
      setSlotStatusText('没有可单事务撤销的建议块采纳');
      return;
    }
    const { suggestion, beforeText } = lastAcceptedSuggestion;
    void (async () => {
      try {
        const snapshot = await platformClient.createSnapshot({
          projectDirectory: project.projectDirectory,
          projectId: project.projectId,
          sceneId: suggestion.sceneId,
          label: `撤销采纳前留档 · ${suggestion.id}`,
          reason: 'before_restore',
        });
        await platformClient.saveSceneText({
          projectDirectory: project.projectDirectory,
          projectId: project.projectId,
          sceneId: suggestion.sceneId,
          sceneRelativePath: sceneRelativePathForNode(nodes.find((node) => node.nodeId === suggestion.sceneId) ?? null, suggestion.sceneId),
          text: beforeText,
        });
        setSceneTextByNode((previous) => ({ ...previous, [suggestion.sceneId]: beforeText }));
        setLastAcceptedSuggestion(null);
        setSlotStatusText(`已采纳建议块 ${suggestion.id} 已留快照 ${snapshot.snapshot_id} 并单事务撤销写回原正文`);
      } catch (error: unknown) {
        setAiErrorText(`建议块撤销失败，正文真源未改动：${String(error)}`);
      }
    })();
  }, [lastAcceptedSuggestion, nodes, project, sceneRelativePathForNode]);

  const handleRejectSuggestion = useCallback((suggestion: SuggestionBlock) => {
    setActiveSuggestion(null);
    setDraftSuggestion(null);
    setSlotStatusText(`建议块 ${suggestion.id} 已拒绝，正文真源未改动`);
  }, []);

  const handlePartialAcceptSuggestion = useCallback((
    suggestion: SuggestionBlock,
    acceptance: PartialAcceptance,
  ) => {
    if (acceptance.status === 'rejected') {
      handleRejectSuggestion(suggestion);
      return;
    }
    void (async () => {
      try {
        const withSnapshot = await createSnapshotBeforeAcceptance(suggestion);
        const beforeText = sceneTextByNodeRef.current[suggestion.sceneId] ?? '';
        await writeAcceptedTextToSource(suggestion.sceneId, acceptance.acceptedText);
        setLastAcceptedSuggestion({ suggestion, beforeText });
        setUndoHistory([]);
        setRedoHistory([]);
        setSceneTextByNode((previous) => ({ ...previous, [suggestion.sceneId]: acceptance.acceptedText }));
        setActiveSuggestion(null);
        setSlotStatusText(
          `建议块部分采纳（${acceptance.acceptedSegmentIds.length} 段）并留快照 ${withSnapshot.snapshotBeforeAcceptance}`,
        );
        workspaceStore.setSaveStatus('saved');
      } catch (error: unknown) {
        setAiErrorText(`建议块部分采纳失败，正文真源未改动：${String(error)}`);
      }
    })();
  }, [createSnapshotBeforeAcceptance, handleRejectSuggestion, sceneTextByNodeRef, setActiveSuggestion, setAiErrorText, setLastAcceptedSuggestion, setRedoHistory, setSceneTextByNode, setSlotStatusText, setUndoHistory, workspaceStore, writeAcceptedTextToSource]);

  return {
    handleModelSuggestionOutput,
    handleAcceptSuggestion,
    handleUndoAcceptedSuggestion,
    handleRejectSuggestion,
    handlePartialAcceptSuggestion,
  };
}
