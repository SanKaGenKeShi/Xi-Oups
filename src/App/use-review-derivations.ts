import { useCallback, useMemo } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { platformClient } from '../platform';
import { clearDraftRecoveryMarker } from './use-editor-history';
import { ReviewReportSchema, type ReviewReport } from '../core/ai/review-report';
import { scoreDialogueVoiceConsistency, type DialoguePolishTask, type DialogueSample } from '../core/ai/dialogue-polish';
import { diagnosePacing } from '../core/consistency/pacing-diagnostics';
import { scanBookConsistency, type BookScanMode } from '../core/consistency/book-scan';
import { validatePromptTemplate, type PromptTemplate } from '../core/ai/prompt-template';
import { AutomationRuleSchema, type AutomationRule } from '../core/ai/automation-rule';
import type { SuggestionBlock } from '../core/diff/suggestion-block';
import type { ReviewBundleInput } from '../core/consistency/review-inputs';
import type { ReviewQueueItem } from '../features/interaction/review-queue';
import type { WorkspaceProject } from './shared';
import type { StructureNode } from '../core/workspace/project-model';
import type { CharacterCard } from '../core/character/character-card';
import type { IncrementalFactKind } from '../core/consistency/incremental-fact-validator';

// F2.12 only reports identity facts, anchored state changes and card contradictions;
// personality or voice traits are never inferred from consistency issues.
const DERIVED_FACT_KIND_BY_RULE_ID: Readonly<Record<string, IncrementalFactKind>> = {
  'f7.1.name-alias-spelling': 'identity-addition',
  'f7.1.deceased-appearance': 'card-contradiction',
  'f7.1.time-inversion': 'anchored-state-change',
  'f7.2.knowledge-boundary': 'anchored-state-change',
};

export function deriveIncrementalFactQueueItems(
  issues: readonly import('../core/consistency/rule-engine').ConsistencyIssue[],
): readonly ReviewQueueItem[] {
  return issues
    .filter((issue) => issue.characterId !== null && DERIVED_FACT_KIND_BY_RULE_ID[issue.ruleId] !== undefined)
    .slice(0, 8)
    .map((issue) => ({
      itemId: issue.suppressionKey,
      riskLevel: 'high' as const,
      incrementalFact: {
        factId: issue.suppressionKey,
        kind: DERIVED_FACT_KIND_BY_RULE_ID[issue.ruleId],
        characterId: issue.characterId as string,
        claim: issue.message,
        narrativeAnchor: { sceneId: issue.sceneId ?? '', narrativeOrder: issue.narrativeOrder },
      },
      reviewNote: '仅身份事实候选，须人工确认后写入卡片',
    }));
}

export interface BeforeAutosaveSnapshotContext {
  readonly project: import('./shared').WorkspaceProject | null;
  readonly sceneId: string;
  readonly setSnapshotStatusText: Dispatch<SetStateAction<string | null>>;
}

/** 自动保存前留一份 before_autosave 快照；仅在真源确认存在时调用。 */
export async function createBeforeAutosaveSnapshot(
  context: BeforeAutosaveSnapshotContext,
): Promise<boolean> {
  const { project, sceneId, setSnapshotStatusText } = context;
  if (project === null || sceneId.length === 0) return false;
  const snapshot = await platformClient.createSnapshot({
    projectDirectory: project.projectDirectory,
    projectId: project.projectId,
    sceneId,
    reason: 'before_autosave',
  });
  setSnapshotStatusText(`自动保存前已留快照 ${snapshot.snapshot_id}`);
  return true;
}

export interface ReviewDerivationDeps {
  readonly project: WorkspaceProject | null;
  readonly nodes: readonly StructureNode[];
  readonly sceneTextByNode: Readonly<Record<string, string>>;
  readonly cardBundle: { readonly sceneCards: Record<string, { readonly tension: number; readonly viewpointCharacterId: string | null }>; readonly characterCards: readonly CharacterCard[]; readonly suppressedReviewKeys: readonly string[] };
  readonly reviewBundleInput: ReviewBundleInput;
  readonly reviewSummary: ReturnType<typeof import('../core/consistency/review-inputs').buildReviewIssueSummary>;
  readonly bookScanIssues: readonly import('../core/consistency/rule-engine').ConsistencyIssue[];
  readonly selectedCharacterId: string | null;
  readonly activeSceneText: string;
  readonly setBookScanIssues: Dispatch<SetStateAction<readonly import('../core/consistency/rule-engine').ConsistencyIssue[]>>;
  readonly setBookScanReport?: Dispatch<SetStateAction<import('../core/consistency/book-scan').BookScanReport | null>>;
  readonly setBookScanSuppressionKeys: Dispatch<SetStateAction<readonly string[]>>;
  readonly ruleSettings?: readonly import('../core/consistency/rule-settings').RuleSetting[];
  readonly setBookScanStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setPromptTemplates: Dispatch<SetStateAction<readonly PromptTemplate[]>>;
  readonly setSelectedPromptTemplateId: Dispatch<SetStateAction<string | null>>;
  readonly setAutomationRules: Dispatch<SetStateAction<readonly AutomationRule[]>>;
  readonly setActiveSuggestion: Dispatch<SetStateAction<SuggestionBlock | null>>;
  readonly setDraftSuggestion: Dispatch<SetStateAction<SuggestionBlock | null>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setAiErrorText: Dispatch<SetStateAction<string | null>>;
  readonly emitAutomationEvent: (eventType: 'consistency_issue_found') => void;
  readonly beforeAutosaveSnapshotContext?: BeforeAutosaveSnapshotContext;
  readonly draftRecoveryCleanup?: {
    readonly setDraftRecoveryCandidates: Dispatch<SetStateAction<readonly import('../features/app-shell/draft-recovery-types').DraftRecoveryCandidatePayload[]>>;
    readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  };
}

export function useReviewDerivations(deps: ReviewDerivationDeps) {
  const {
    project, nodes, sceneTextByNode, cardBundle, reviewBundleInput, reviewSummary,
    bookScanIssues, selectedCharacterId, activeSceneText,
    setBookScanIssues, setBookScanReport, setBookScanSuppressionKeys, setBookScanStatusText,
    ruleSettings,
    setPromptTemplates, setSelectedPromptTemplateId, setAutomationRules,
    setActiveSuggestion, setDraftSuggestion, setSlotStatusText, setAiErrorText, emitAutomationEvent,
    beforeAutosaveSnapshotContext, draftRecoveryCleanup,
  } = deps;

  const handleBeforeAutosaveSnapshot = useCallback(() => {
    if (beforeAutosaveSnapshotContext === undefined) return Promise.resolve(false);
    return createBeforeAutosaveSnapshot(beforeAutosaveSnapshotContext)
      .catch((error: unknown) => {
        beforeAutosaveSnapshotContext.setSnapshotStatusText(`自动保存前快照失败：${String(error)}`);
        return false;
      });
  }, [beforeAutosaveSnapshotContext]);

  const handleClearDraftRecoveryMarker = useCallback((candidate: import('../features/app-shell/draft-recovery-types').DraftRecoveryCandidatePayload) => {
    if (draftRecoveryCleanup === undefined) return Promise.resolve(false);
    return clearDraftRecoveryMarker(
      candidate,
      draftRecoveryCleanup.setDraftRecoveryCandidates,
      draftRecoveryCleanup.setSlotStatusText,
    ).catch((error: unknown) => {
      draftRecoveryCleanup.setSlotStatusText(`清除草稿脏标记失败：${String(error)}`);
      return false;
    });
  }, [draftRecoveryCleanup]);

  const handleScanBook = useCallback((mode: BookScanMode) => {
    // 全书扫描结果必须回到审稿列表，light 与实时汇总同源，full 跑全规则并带出抑制键。
    const report = scanBookConsistency(reviewBundleInput, { mode, settings: ruleSettings === undefined ? undefined : [...ruleSettings] });
    setBookScanReport?.(report);
    setBookScanIssues(report.issues);
    setBookScanSuppressionKeys(report.suppressionKeys);
    setBookScanStatusText(
      `全书扫描（${mode === 'full' ? '批量全规则' : '实时轻量'}）：${report.progress.totalScenes} 场景 · 错误 ${report.counts.error} / 警告 ${report.counts.warning} / 提示 ${report.counts.info} · ${report.suppressionKeys.length} 个抑制键`,
    );
    emitAutomationEvent('consistency_issue_found');
  }, [emitAutomationEvent, reviewBundleInput, ruleSettings, setBookScanIssues, setBookScanReport, setBookScanStatusText, setBookScanSuppressionKeys]);

  const pacingPoints = useMemo(() => diagnosePacing(
    nodes.filter((node) => node.levelKind === 'scene')
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
      .map((node) => ({
        sceneId: node.nodeId,
        chapterLabel: node.displayTitle,
        narrativeOrder: node.narrativeOrder,
        text: sceneTextByNode[node.nodeId] ?? '',
        tension: cardBundle.sceneCards[node.nodeId]?.tension ?? null,
        viewpointCharacterId: cardBundle.sceneCards[node.nodeId]?.viewpointCharacterId ?? null,
      })),
  ).pacingPoints, [cardBundle.sceneCards, nodes, sceneTextByNode]);

  const reviewReport: ReviewReport = useMemo(() => {
    const dimensions = ['motivation', 'logic', 'setting', 'pacing', 'dialogue', 'viewpoint'] as const;
    const issues: ReviewReport['issues'][number][] = reviewSummary.issues.map((issue) => ({
      issueId: issue.suppressionKey,
      dimension: issue.ruleId.includes('knowledge') ? 'setting' : issue.ruleId.includes('foreshadow') ? 'logic' : 'viewpoint',
      severity: issue.severity,
      sceneId: issue.sceneId ?? '',
      narrativeAnchor: `${issue.narrativeOrder}`,
      excerpt: issue.message,
      explanation: issue.title,
      suggestedRevision: '',
      suppressionKey: issue.suppressionKey,
    }));
    return ReviewReportSchema.parse({
      reportId: 'workspace-review-report',
      operationId: 'workspace-review',
      projectId: project?.projectId ?? 'local',
      generatedAt: new Date().toISOString(),
      dimensions: [...dimensions],
      issues,
      summary: `共 ${issues.length} 项一致性问题（错误 ${reviewSummary.issuesBySeverity.error.length}、警告 ${reviewSummary.issuesBySeverity.warning.length}）`,
    });
  }, [project?.projectId, reviewSummary]);

  const dialogueContext = useMemo(() => {
    const character = cardBundle.characterCards.find((card) => card.id === selectedCharacterId) ?? cardBundle.characterCards[0];
    if (character === undefined) return null;
    const toSample = (item: typeof character.voiceSampleLibrary.positiveSamples[number], polarity: 'positive' | 'negative'): DialogueSample => ({
      sampleId: item.id,
      characterId: character.id,
      characterName: character.canonicalName,
      polarity,
      utterance: item.text,
      sceneAnchor: null,
      note: null,
    });
    const positiveSamples = character.voiceSampleLibrary.positiveSamples.map((item) => toSample(item, 'positive'));
    const negativeSamples = character.voiceSampleLibrary.negativeSamples.map((item) => toSample(item, 'negative'));
    if (positiveSamples.length === 0) return null;
    const candidateUtterance = positiveSamples[0].utterance;
    const voiceScore = scoreDialogueVoiceConsistency({
      characterId: character.id,
      characterName: character.canonicalName,
      candidateUtterance,
      positiveSamples,
      negativeSamples,
    });
    const task: DialoguePolishTask = {
      operationId: 'workspace-dialogue-polish',
      slotId: 'dialogue-polish',
      characterId: character.id,
      characterName: character.canonicalName,
      sceneText: activeSceneText,
      originalUtterance: candidateUtterance,
      candidateUtterances: [candidateUtterance],
      positiveSamples,
      negativeSamples,
      styleConstraints: [],
    };
    return { task, voiceScore };
  }, [activeSceneText, cardBundle.characterCards, selectedCharacterId]);

  const incrementalFactQueueItems: readonly ReviewQueueItem[] = useMemo(() =>
    deriveIncrementalFactQueueItems(bookScanIssues.length > 0 ? bookScanIssues : reviewSummary.issues),
    [bookScanIssues, reviewSummary.issues],
  );

  const handleSavePromptTemplate = useCallback((template: PromptTemplate) => {
    try {
      validatePromptTemplate(template);
      setPromptTemplates((previous) => [
        ...previous.filter((entry) => entry.templateId !== template.templateId),
        template,
      ]);
      setSelectedPromptTemplateId(template.templateId);
      setSlotStatusText(`提示词模板「${template.displayName}」已保存`);
    } catch (error: unknown) {
      setAiErrorText(`提示词模板校验失败：${String(error)}`);
    }
  }, [setAiErrorText, setPromptTemplates, setSelectedPromptTemplateId, setSlotStatusText]);

  const handleSaveAutomationRule = useCallback((rule: AutomationRule) => {
    if (rule.minAutonomyLevel === 'L0') {
      setAiErrorText('自动化规则校验失败：L0 纯手写档位不允许自动化任务');
      return;
    }
    const parsed = AutomationRuleSchema.parse(rule);
    setAutomationRules((previous) => [
      ...previous.filter((entry) => entry.ruleId !== parsed.ruleId),
      parsed,
    ]);
    setSlotStatusText(`自动化规则「${parsed.displayName}」已保存`);
  }, [setAiErrorText, setAutomationRules, setSlotStatusText]);

  const handleIssueToSuggestion = useCallback((suggestion: SuggestionBlock) => {
    setActiveSuggestion(suggestion);
    setDraftSuggestion(suggestion);
    setSlotStatusText(`综合审稿问题已转为待审阅建议块 ${suggestion.id}，须人工裁决后才写入真源`);
  }, [setActiveSuggestion, setDraftSuggestion, setSlotStatusText]);

  const handleDialogueSubmitSuggestion = useCallback((suggestion: SuggestionBlock) => {
    setActiveSuggestion(suggestion);
    setDraftSuggestion(suggestion);
    setSlotStatusText(`对白打磨候选已转为待审阅建议块 ${suggestion.id}，须人工裁决后才写入真源`);
  }, [setActiveSuggestion, setDraftSuggestion, setSlotStatusText]);

  return {
    handleScanBook,
    pacingPoints,
    reviewReport,
    dialogueContext,
    incrementalFactQueueItems,
    handleSavePromptTemplate,
    handleSaveAutomationRule,
    handleIssueToSuggestion,
    handleDialogueSubmitSuggestion,
    handleBeforeAutosaveSnapshot,
    handleClearDraftRecoveryMarker,
  };
}
