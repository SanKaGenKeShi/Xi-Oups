import { useCallback, useMemo } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { platformClient, startAiStream } from '../platform';
import { StructureNodeSchema, type StructureNode } from '../core/workspace/project-model';
import { planFinalizationSnapshot, type ExistingSnapshot } from '../core/workspace/finalization-policy';
import { generateInitialStructureTree } from '../core/workspace/project-templates';
import type { ProjectWizardConfig } from '../core/workspace/project-wizard';
import { buildOutlineGenerationPlan } from '../core/outline/outline-generation-plan';
import { PlotLineSchema, type PlotLine } from '../core/outline/plot-line';
import { SuggestionBlockSchema } from '../core/diff/suggestion-block';
import { extractSettingNetwork } from '../features/visualization/setting-network-adapter';
import { buildDualAxisTimelineProps, createStoryTimeSourceInput } from '../features/visualization/story-time-adapter';
import { buildStoryTimeTimeline } from '../features/visualization/story-time-source';
import { calculateScriptDuration } from '../core/manuscript/screenplay-duration';
import { evaluateStoryTimeKey } from '../features/visualization/story-time-evaluation';
import type { FormatPreset } from '../core/manuscript/format-preset';
import type { SnapshotListItem } from '../features/history/snapshot-ui';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { ResolvedDropTarget, StructureTreeActions } from '../features/workspace';
import type { OutlineGenerationConfirmation, OutlineGenerationRequestPayload } from '../features/outline/OutlineGenerationPanel';
import type { OutlineGenerationStepId } from '../features/outline/outline-p1-helpers';
import type { PlotLineCreateDraft } from '../features/outline/PlotLinePanel';
import type { AutomationEventEmitter, CardBundle, WorkspaceProject } from './shared';
import type { TrashEntryPayload } from '../platform/commands';

export interface OutlineActionsDeps {
  readonly project: WorkspaceProject | null;
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly activeSceneId: string | null;
  readonly activeSceneText: string;
  readonly activeSuggestion: import('../core/diff/suggestion-block').SuggestionBlock | null;
  readonly activeFormatPreset: FormatPreset;
  readonly nodes: readonly StructureNode[];
  readonly sceneTextByNode: Readonly<Record<string, string>>;
  readonly sceneTextByNodeRef: RefObject<Record<string, string>>;
  readonly cardBundle: CardBundle;
  readonly cardBundleRef: RefObject<CardBundle>;
  readonly snapshots: readonly SnapshotListItem[];
  readonly confirmedOutlineDrafts: Partial<Record<OutlineGenerationStepId, string>>;
  readonly modelBySlot: Record<string, string>;
  readonly flushPendingSaveRef: RefObject<() => void>;
  readonly workspaceStore: WorkspaceStore;
  readonly emitAutomationEvent: AutomationEventEmitter;
  readonly sceneRelativePathForNode: (node: StructureNode | null, nodeId: string) => string;
  readonly toWorkspaceProject: (summary: import('../platform/commands').ProjectSummary | {
    readonly projectId: string;
    readonly title: string;
    readonly creationMode: string;
    readonly projectDirectory: string;
    readonly defaultFormatPresetId: string;
  }) => WorkspaceProject;
  readonly openProject: (target: WorkspaceProject) => Promise<void>;
  readonly markCardsChanged: () => void;
  readonly persistCardBundle: (bundle: CardBundle, projectId: string, deletedAnnotationIds?: readonly string[], deletedRelationEventIds?: readonly string[]) => Promise<void>;
  readonly setNodes: Dispatch<SetStateAction<readonly StructureNode[]>>;
  readonly setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setCardBundle: Dispatch<SetStateAction<CardBundle>>;
  readonly setIsWizardVisible: Dispatch<SetStateAction<boolean>>;
  readonly setActiveSuggestion: Dispatch<SetStateAction<import('../core/diff/suggestion-block').SuggestionBlock | null>>;
  readonly setStreamState: Dispatch<SetStateAction<{ readonly operationId: string; readonly slotId: string; readonly draftText: string } | null>>;
  readonly setConfirmedOutlineDrafts: Dispatch<SetStateAction<Partial<Record<OutlineGenerationStepId, string>>>>;
  readonly setSaveErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setAiErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setTrashEntries: Dispatch<SetStateAction<readonly TrashEntryPayload[]>>;
  readonly setTrashStatusText: Dispatch<SetStateAction<string | null>>;
}

export function useOutlineActions(deps: OutlineActionsDeps) {
  const {
    project, projectRef, activeSceneId, activeSceneText, activeSuggestion,
    activeFormatPreset, nodes, sceneTextByNode, sceneTextByNodeRef,
    cardBundle, cardBundleRef, snapshots, confirmedOutlineDrafts,
    modelBySlot, flushPendingSaveRef, workspaceStore, emitAutomationEvent,
    sceneRelativePathForNode, toWorkspaceProject, openProject, persistCardBundle,
    markCardsChanged, setNodes, setSelectedNodeId, setSceneTextByNode,
    setCardBundle, setIsWizardVisible, setActiveSuggestion, setStreamState,
    setConfirmedOutlineDrafts, setSaveErrorText, setSlotStatusText, setAiErrorText,
    setTrashEntries, setTrashStatusText,
  } = deps;

  const persistStructureNodes = useCallback(async (updatedNodes: readonly StructureNode[], previousNodes: readonly StructureNode[]) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    await platformClient.saveProjectStructure({
      projectId: currentProject.projectId,
      nodes: updatedNodes.map((node) => ({
        nodeId: node.nodeId,
        parentNodeId: node.parentNodeId,
        levelKind: node.levelKind,
        displayTitle: node.displayTitle,
        summary: node.summary,
        status: node.status,
        narrativeOrder: node.narrativeOrder,
        sceneFileRelativePath: node.sceneFileRelativePath,
        formatPresetId: node.formatPresetId,
        writingMode: node.writingMode,
      })),
    });
    for (const node of updatedNodes) {
      const before = previousNodes.find((candidate) => candidate.nodeId === node.nodeId);
      if (before !== undefined && before.status !== node.status && node.status === 'finalized') {
        const body = sceneTextByNodeRef.current[node.nodeId] ?? '';
        const transition = { nodeId: node.nodeId, previousStatus: before.status, nextStatus: node.status, contentHash: body };
        const plan = planFinalizationSnapshot(transition, snapshots as unknown as readonly ExistingSnapshot[], node.displayTitle);
        if (plan.decision.shouldCreateSnapshot) {
          await platformClient.createSnapshot({
            projectDirectory: currentProject.projectDirectory,
            projectId: currentProject.projectId,
            sceneId: node.nodeId,
            label: plan.label,
            reason: 'manual',
          });
        }
        emitAutomationEvent('chapter_completed');
      }
    }
  }, [emitAutomationEvent, projectRef, sceneTextByNodeRef, snapshots]);

  const persistNodes = useCallback((updatedNodes: readonly StructureNode[], previousNodes: readonly StructureNode[]) => {
    setNodes(updatedNodes);
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void persistStructureNodes(updatedNodes, previousNodes).catch((error: unknown) => {
      setSaveErrorText(`结构树保存失败（当前改动仅在内存）：${String(error)}`);
    });
  }, [persistStructureNodes, projectRef, setNodes, setSaveErrorText]);

  const structureActions: StructureTreeActions = useMemo(() => ({
    onSelectNode: (nodeId) => {
      const node = nodes.find((candidate) => candidate.nodeId === nodeId) ?? null;
      if (node === null) return;
      flushPendingSaveRef.current();
      setSelectedNodeId(nodeId);
      workspaceStore.selectScene(nodeId);
      if (node.levelKind !== 'scene') return;
      const currentProject = projectRef.current;
      if (currentProject === null) return;
      const cachedText = sceneTextByNodeRef.current[nodeId];
      if (cachedText !== undefined) return;
      void platformClient.loadSceneText({
        projectDirectory: currentProject.projectDirectory,
        sceneRelativePath: sceneRelativePathForNode(node, node.nodeId),
      })
        .then((loadedText) => {
          setSceneTextByNode((previous) => ({ ...previous, [nodeId]: loadedText }));
          workspaceStore.setSaveStatus('saved');
        })
        .catch((error: unknown) => {
          setSaveErrorText(`场景正文加载失败（${node.displayTitle}）：${String(error)}`);
          workspaceStore.setSaveStatus('error');
        });
    },
    onMoveNode: (draggedNodeId, target: ResolvedDropTarget) => {
      const before = nodes;
      const draggedNode = before.find((node) => node.nodeId === draggedNodeId);
      if (draggedNode === undefined) return;
      const anchorNode = target.anchorNodeId === null
        ? undefined
        : before.find((node) => node.nodeId === target.anchorNodeId);
      const updatedOrder = anchorNode === undefined
        ? Math.max(0, ...before.map((node) => node.narrativeOrder)) + 1
        : target.position === 'before'
          ? anchorNode.narrativeOrder
          : anchorNode.narrativeOrder + 1;
      const updatedDraggedNode: StructureNode = {
        ...draggedNode,
        parentNodeId: target.parentNodeId,
        narrativeOrder: updatedOrder,
      };
      const updated = [...before.filter((node) => node.nodeId !== draggedNodeId), updatedDraggedNode]
        .sort((left, right) => left.narrativeOrder - right.narrativeOrder)
        .map((node, index) => ({ ...node, narrativeOrder: index }));
      persistNodes(updated, before);
    },
    onSplitNode: (nodeId) => {
      const before = nodes;
      const sourceNode = before.find((node) => node.nodeId === nodeId);
      if (sourceNode === undefined) return;
      const newNodeId = uuidv7();
      const insertedNode = StructureNodeSchema.parse({
        nodeId: newNodeId,
        parentNodeId: sourceNode.parentNodeId,
        levelKind: sourceNode.levelKind,
        displayTitle: `${sourceNode.displayTitle} · 续`,
        summary: '',
        status: 'concept',
        narrativeOrder: Math.max(0, ...before.map((node) => node.narrativeOrder)) + 1,
        sceneFileRelativePath: null,
      });
      setSelectedNodeId(newNodeId);
      persistNodes([...before, insertedNode], before);
    },
    onMergeWithNext: (nodeId) => {
      const before = nodes;
      const ordered = [...before].sort((left, right) => left.narrativeOrder - right.narrativeOrder);
      const currentIndex = ordered.findIndex((node) => node.nodeId === nodeId);
      const nextNode = ordered[currentIndex + 1];
      if (currentIndex < 0 || nextNode === undefined) return;
      persistNodes(
        before
          .filter((node) => node.nodeId !== nextNode.nodeId)
          .map((node) => (node.nodeId === nodeId ? { ...node, summary: node.summary || nextNode.summary } : node)),
        before,
      );
    },
    onPromoteNode: (nodeId) => {
      const before = nodes;
      persistNodes(before.map((node) => (
        node.nodeId === nodeId && node.levelKind !== 'act'
          ? { ...node, levelKind: node.levelKind === 'scene' ? 'sequence' : 'act' }
          : node
      )), before);
    },
    onDemoteNode: (nodeId) => {
      const before = nodes;
      persistNodes(before.map((node) => (
        node.nodeId === nodeId && node.levelKind !== 'scene'
          ? { ...node, levelKind: node.levelKind === 'act' ? 'sequence' : 'scene' }
          : node
      )), before);
    },
  }), [flushPendingSaveRef, nodes, persistNodes, projectRef, sceneRelativePathForNode, sceneTextByNodeRef, setSaveErrorText, setSceneTextByNode, setSelectedNodeId, workspaceStore]);

  const refreshTrashEntries = useCallback(() => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.listTrashEntries({ projectId: currentProject.projectId })
      .then((entries) => setTrashEntries(entries))
      .catch((error: unknown) => setTrashStatusText(`回收站加载失败：${String(error)}`));
  }, [projectRef, setTrashEntries, setTrashStatusText]);

  const handleSoftDeleteScene = useCallback((nodeId: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    const node = nodes.find((candidate) => candidate.nodeId === nodeId) ?? null;
    const relativePath = sceneRelativePathForNode(node, nodeId);
    void platformClient.listTrashEntries({ projectId: currentProject.projectId })
      .then((existing) => {
        const matched = existing.find((entry) => entry.original_relative_path === relativePath);
        const impact = matched?.reference_impact;
        const impactText = impact === undefined
          ? ''
          : `（引用影响：设定卡 ${impact.referencing_card_paths.length}、正文 ${impact.referencing_scene_paths.length}、场景卡 ${impact.referencing_scene_card_paths.length}）`;
        setTrashStatusText(`确认删除场景「${node?.displayTitle ?? relativePath}」到回收站${impactText}`);
        setTrashStatusText(`正在删除场景「${node?.displayTitle ?? relativePath}」到回收站`);
        return platformClient.softDeleteScene({ projectId: currentProject.projectId, originalRelativePath: relativePath });
      })
      .then((entry) => {
        setTrashStatusText(`已移入回收站：${entry.original_relative_path}（引用影响由主进程记录）`);
        setNodes((previous) => previous.filter((candidate) => candidate.nodeId !== nodeId));
        void persistStructureNodes(nodes.filter((candidate) => candidate.nodeId !== nodeId), nodes);
        refreshTrashEntries();
      })
      .catch((error: unknown) => setTrashStatusText(`删除到回收站失败：${String(error)}`));
  }, [nodes, persistStructureNodes, projectRef, refreshTrashEntries, sceneRelativePathForNode, setNodes, setTrashStatusText]);

  const handleRestoreFromTrash = useCallback((trashId: string) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.restoreFromTrash({ projectId: currentProject.projectId, trashId })
      .then((entry) => {
        setTrashStatusText(`已还原到原位置：${entry.original_relative_path}`);
        refreshTrashEntries();
        void openProject(currentProject);
      })
      .catch((error: unknown) => setTrashStatusText(`回收站还原失败：${String(error)}`));
  }, [openProject, projectRef, refreshTrashEntries, setTrashStatusText]);

  const handlePurgeExpiredTrash = useCallback(() => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void platformClient.purgeExpiredTrash({ projectId: currentProject.projectId, retentionDays: 30 })
      .then((result) => {
        setTrashStatusText(`回收站清理完成：移除 ${result.removedCount} 条，剩余 ${result.remainingCount} 条`);
        refreshTrashEntries();
      })
      .catch((error: unknown) => setTrashStatusText(`回收站清理失败：${String(error)}`));
  }, [projectRef, refreshTrashEntries, setTrashStatusText]);

  const handleConfirmWizard = useCallback((config: ProjectWizardConfig) => {
    void (async () => {
      try {
        const created = await platformClient.createProject({
          title: config.title,
          creationMode: config.creationMode,
          defaultFormatPresetId: config.defaultFormatPresetId,
          parentDirectory: '',
        });
        const target = toWorkspaceProject(created);
        const generated = generateInitialStructureTree(config.templateId, () => uuidv7(), {
          status: 'draft',
          sceneFileExtension: config.creationMode === 'screenplay' ? '.fountain' : '.md',
        });
        const treeNodes = generated.ok ? generated.tree.nodes : [];
        await platformClient.saveProjectStructure({ projectId: target.projectId, nodes: treeNodes });
        for (const node of treeNodes.filter((candidate) => candidate.levelKind === 'scene' && candidate.sceneFileRelativePath !== null)) {
          await platformClient.saveSceneText({
            projectDirectory: target.projectDirectory,
            projectId: target.projectId,
            sceneId: node.nodeId,
            sceneRelativePath: node.sceneFileRelativePath as string,
            text: '',
          });
        }
        setIsWizardVisible(false);
        await openProject(target);
        setSlotStatusText(`已按模板「${config.templateId}」创建作品「${created.title}」并落盘 ${treeNodes.length} 个结构节点`);
      } catch (error: unknown) {
        setSaveErrorText(`创建作品失败：${String(error)}`);
      }
    })();
  }, [openProject, setIsWizardVisible, setSaveErrorText, setSlotStatusText, toWorkspaceProject]);

  const { entities: settingNetworkEntities, references: settingNetworkReferences } = useMemo(
    () => extractSettingNetwork({
      characterCards: cardBundle.characterCards,
      locationCards: cardBundle.locationCards,
      factionCards: cardBundle.factionCards,
      itemCards: cardBundle.itemCards,
      termCards: cardBundle.termCards,
      worldRules: cardBundle.worldRules,
    }),
    [cardBundle.characterCards, cardBundle.factionCards, cardBundle.itemCards, cardBundle.locationCards, cardBundle.termCards, cardBundle.worldRules],
  );

  const handleCreatePlotLine = useCallback((draft: PlotLineCreateDraft) => {
    const parsed = PlotLineSchema.safeParse(draft);
    if (!parsed.success) {
      setSlotStatusText(`情节线校验失败：${parsed.error.issues[0]?.message ?? '未知原因'}`);
      return;
    }
    setCardBundle((previous) => ({ ...previous, plotLines: [...previous.plotLines, parsed.data] }));
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(cardBundleRef.current, currentProject.projectId);
  }, [cardBundleRef, markCardsChanged, persistCardBundle, projectRef, setCardBundle, setSlotStatusText]);

  const handleUpdatePlotLine = useCallback((plotLine: PlotLine) => {
    setCardBundle((previous) => ({
      ...previous,
      plotLines: previous.plotLines.map((entry) => (entry.plotLineId === plotLine.plotLineId ? plotLine : entry)),
    }));
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(cardBundleRef.current, currentProject.projectId);
  }, [cardBundleRef, markCardsChanged, persistCardBundle, projectRef, setCardBundle]);

  const handleRequestStepDraft = useCallback((request: OutlineGenerationRequestPayload) => {
    if (project === null) return;
    void startAiStream({
      operationId: uuidv7(),
      projectId: project.projectId,
      providerId: modelBySlot[request.stepId] ?? 'deepseek',
      taskKind: 'continue_writing',
      slotId: request.stepId,
      prompt: [request.instruction, request.delimiter, request.wrappedText].join('\n'),
      onChunk: (chunk) => setStreamState((previous) => previous === null ? previous : { ...previous, draftText: previous.draftText + chunk.deltaText }),
      onCompletion: (completion) => setSlotStatusText(`分步大纲草稿 ${request.stepId}：${completion.reason}（须人工确认后才写结构树）`),
    }).catch((error: unknown) => setAiErrorText(`分步大纲草稿失败：${String(error)}`));
  }, [modelBySlot, project, setAiErrorText, setSlotStatusText, setStreamState]);

  const handleConfirmStepDraft = useCallback((confirmation: OutlineGenerationConfirmation) => {
    if (activeSceneId === null || activeSuggestion !== null) return;
    const nextDrafts = { ...confirmedOutlineDrafts, [confirmation.stepId]: confirmation.acceptedText };
    setConfirmedOutlineDrafts(nextDrafts);
    const outcome = buildOutlineGenerationPlan({
      planId: uuidv7(),
      confirmedDrafts: nextDrafts,
      provideId: () => uuidv7(),
      startingNarrativeOrder: Math.max(0, ...nodes.map((node) => node.narrativeOrder)) + 1,
    });
    if (outcome.plan.canCommit && outcome.plan.structureNodes.length > 0) {
      const currentProject = projectRef.current;
      const mergedNodes = [...nodes, ...outcome.plan.structureNodes];
      const nextSceneCards = { ...cardBundleRef.current.sceneCards };
      for (const card of outcome.plan.sceneCards) {
        nextSceneCards[card.nodeId] = card;
      }
      const nextBundle: CardBundle = {
        ...cardBundleRef.current,
        sceneCards: nextSceneCards,
        blueprints: [...cardBundleRef.current.blueprints, ...outcome.plan.actBlueprints],
      };
      const commit = async (): Promise<void> => {
        if (currentProject !== null) {
          await platformClient.createSnapshot({
            projectDirectory: currentProject.projectDirectory,
            projectId: currentProject.projectId,
            sceneId: activeSceneId,
            label: `分步大纲确认前快照 · ${confirmation.stepId}`,
            reason: 'before_ai_acceptance',
          });
          await persistCardBundle(nextBundle, currentProject.projectId);
        }
        persistNodes(mergedNodes, nodes);
      };
      void commit().then(() => {
        setSlotStatusText(`分步大纲「${confirmation.stepId}」确认后新增 ${outcome.plan.structureNodes.length} 个结构节点、${outcome.plan.sceneCards.length} 张场景卡，已留快照并落盘`);
      }).catch((error: unknown) => setAiErrorText(`分步大纲落盘失败：${String(error)}`));
      return;
    }
    if (outcome.plan.warnings.length > 0) {
      setSlotStatusText(`分步大纲「${confirmation.stepId}」暂未生成结构节点：${outcome.plan.warnings[0]}；文本保留待确认`);
    }
    setActiveSuggestion(SuggestionBlockSchema.parse({
      id: uuidv7(),
      sceneId: activeSceneId,
      originalText: activeSceneText,
      suggestedText: confirmation.acceptedText,
      status: 'pending',
      origin: 'ai',
      snapshotBeforeAcceptance: null,
      acceptedText: null,
    }));
    setSlotStatusText(`分步大纲「${confirmation.stepId}」已加入待确认建议块，人工裁决后才写入正文真源`);
  }, [activeSceneId, activeSceneText, activeSuggestion, cardBundleRef, confirmedOutlineDrafts, nodes, persistCardBundle, persistNodes, projectRef, setActiveSuggestion, setConfirmedOutlineDrafts, setSlotStatusText]);

  const storyTimeAdapterInput = useMemo(() => ({
    structureNodes: nodes,
    sceneCards: Object.values(cardBundle.sceneCards),
    stateEvents: cardBundle.stateEvents,
    storyTimeKeysById: new Map(
      nodes.flatMap((node) => node.storyTimeKey === null || typeof node.storyTimeKey === 'string'
        ? []
        : [[node.nodeId, node.storyTimeKey] as const]),
    ),
  }), [cardBundle.sceneCards, cardBundle.stateEvents, nodes]);

  const durationAxisInput = useMemo(() => {
    const timelineSource = buildStoryTimeTimeline(createStoryTimeSourceInput(storyTimeAdapterInput));
    const duration = calculateScriptDuration(
      nodes
        .filter((node) => node.levelKind === 'scene')
        .map((node) => ({ sceneId: node.nodeId, text: sceneTextByNode[node.nodeId] ?? '' })),
      activeFormatPreset,
    );
    return {
      duration,
      timelineEvents: timelineSource.events.map((event) => ({
        eventId: event.eventId,
        title: event.title,
        kind: event.sourceKind === 'state_event' ? 'state_change' as const : 'scene' as const,
        narrativeOrder: event.narrativeOrder,
        storyTimeKey: event.storyTimeKey ?? null,
        nodeId: event.sourceKind === 'structure_node' ? event.eventId : null,
        characterId: null,
        summary: event.title,
      })),
      axisContext: {
        anchorTicksById: timelineSource.anchorTicksById,
      },
    };
  }, [activeFormatPreset, nodes, sceneTextByNode, storyTimeAdapterInput]);

  const dualAxisTimelineProps = useMemo(() => buildDualAxisTimelineProps(storyTimeAdapterInput, {
    onPageChange: (page) => setSlotStatusText(`可视化分页：${page.actId ?? '全幕'} / ${page.sequenceId ?? '全序列'}`),
    onEventSelect: (eventId) => {
      const targetNode = nodes.find((node) => node.nodeId === eventId);
      if (targetNode !== undefined) structureActions.onSelectNode(targetNode.nodeId);
      const storyTimeKey = targetNode?.storyTimeKey;
      if (storyTimeKey !== null && typeof storyTimeKey === 'object') {
        const evaluated = evaluateStoryTimeKey(storyTimeKey, { structureNodes: nodes });
        setSlotStatusText(
          evaluated.resolved === null
            ? `事件 ${eventId} 的故事时间锚点未解析，按叙事顺序 ${evaluated.narrativeOrderFallback ?? '未知'} 回退`
            : `事件 ${eventId} 故事时间刻度 ${evaluated.resolved.startTick}（${evaluated.precision}）`,
        );
      }
    },
  }), [nodes, setSlotStatusText, storyTimeAdapterInput, structureActions]);

  return {
    persistStructureNodes,
    persistNodes,
    structureActions,
    refreshTrashEntries,
    handleSoftDeleteScene,
    handleRestoreFromTrash,
    handlePurgeExpiredTrash,
    handleConfirmWizard,
    settingNetworkEntities,
    settingNetworkReferences,
    handleCreatePlotLine,
    handleUpdatePlotLine,
    handleRequestStepDraft,
    handleConfirmStepDraft,
    durationAxisInput,
    dualAxisTimelineProps,
  };
}
