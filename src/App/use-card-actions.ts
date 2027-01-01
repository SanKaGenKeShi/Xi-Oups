import { useCallback } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { platformClient } from '../platform';
import { CharacterCardSchema, type CharacterCard } from '../core/character/character-card';
import { ItemCardSchema, type ItemCard } from '../core/item/item-card';
import type { PossessionEvent } from '../core/item/possession-stream';
import { LocationCardSchema, type LocationCard } from '../core/world/location-card';
import type { FactionCard } from '../core/world/faction-card';
import type { SceneCard } from '../core/outline/scene-card';
import type { StateEvent } from '../core/character/state-event-stream';
import type { RelationshipChangeEvent } from '../core/character/relation-events';
import { computeAnchorHash, InlineAnnotationSchema, type InlineAnnotation } from '../core/manuscript/annotation-model';
import { buildGlobalRenameUndoPlan, type GlobalRenameUndoPlan } from '../core/character/global-rename';
import { prepareGlobalRenameTransaction } from '../features/characters/global-rename-transaction';
import { buildScrapbookHotkeyCapturePlan, type ScrapbookCaptureDraft } from '../core/world/scrapbook-capture';
import type { StructureNode } from '../core/workspace/project-model';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { CharacterCardChange } from '../features/characters/CharacterCardEditor';
import type { AutomationEventEmitter, CardBundle, WorkspaceProject } from './shared';

export interface CardActionsDeps {
  readonly project: WorkspaceProject | null;
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly cardBundleRef: RefObject<CardBundle>;
  readonly nodes: readonly StructureNode[];
  readonly activeSceneId: string | null;
  readonly activeSceneText: string;
  readonly selectedNode: StructureNode | null;
  readonly lastRenameUndoPlan: GlobalRenameUndoPlan | null;
  readonly sceneTextByNodeRef: RefObject<Record<string, string>>;
  readonly flushPendingSaveRefCallback: () => void;
  readonly workspaceStore: WorkspaceStore;
  readonly emitAutomationEvent: AutomationEventEmitter;
  readonly sceneRelativePathForNode: (node: StructureNode | null, nodeId: string) => string;
  readonly persistCardBundle: (bundle: CardBundle, projectId: string, deletedAnnotationIds?: readonly string[], deletedRelationEventIds?: readonly string[]) => Promise<void>;
  readonly setCardBundle: Dispatch<SetStateAction<CardBundle>>;
  readonly setCardsDirty: Dispatch<SetStateAction<boolean>>;
  readonly setSceneTextByNode: Dispatch<SetStateAction<Record<string, string>>>;
  readonly setSelectedCharacterId: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedItemId: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedLocationId: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedHoverMention: Dispatch<SetStateAction<string | null>>;
  readonly setLastRenameUndoPlan: Dispatch<SetStateAction<GlobalRenameUndoPlan | null>>;
  readonly setSlotStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setSnapshotStatusText: Dispatch<SetStateAction<string | null>>;
}

export function useCardActions(deps: CardActionsDeps) {
  const {
    project, projectRef, cardBundleRef, nodes, activeSceneId, activeSceneText, selectedNode,
    lastRenameUndoPlan, sceneTextByNodeRef, flushPendingSaveRefCallback,
    workspaceStore, emitAutomationEvent, sceneRelativePathForNode, persistCardBundle,
    setCardBundle, setCardsDirty, setSceneTextByNode, setSelectedCharacterId,
    setSelectedItemId, setSelectedLocationId, setSelectedHoverMention,
    setLastRenameUndoPlan, setSlotStatusText, setSnapshotStatusText,
  } = deps;

  const markCardsChanged = useCallback(() => {
    setCardsDirty(true);
    workspaceStore.setSaveStatus('unsaved');
    emitAutomationEvent('card_updated');
  }, [emitAutomationEvent, workspaceStore]);

  const captureScrapbookFromQuickInput = useCallback((rawText: string) => {
    const draft: ScrapbookCaptureDraft = {
      text: rawText,
      tags: [],
      sourceSceneId: activeSceneId,
      sourceScenePath: activeSceneId === null ? null : sceneRelativePathForNode(selectedNode, activeSceneId),
    };
    const outcome = buildScrapbookHotkeyCapturePlan(draft, { entryId: uuidv7() });
    if (!outcome.ok) {
      setSlotStatusText(`素材箱捕获失败：${outcome.issues.join('；')}`);
      return;
    }
    const entry = outcome.plan.entry;
    const nextBundle: CardBundle = {
      ...cardBundleRef.current,
      scrapbookEntries: [...cardBundleRef.current.scrapbookEntries, entry],
    };
    setCardBundle(nextBundle);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId);
    setSlotStatusText(`素材箱条目已规范化落盘（${entry.tags.length} 个标签）`);
  }, [activeSceneId, markCardsChanged, persistCardBundle, selectedNode]);

  const handleUpdateCard = useCallback((characterId: string, change: CharacterCardChange) => {
    const nextCanonicalName = change.patch.canonicalName;
    const currentCard = cardBundleRef.current.characterCards.find((card) => card.id === characterId);
    if (nextCanonicalName !== undefined && currentCard !== undefined && nextCanonicalName !== currentCard.canonicalName) {
      const currentProject = projectRef.current;
      const snapshotLabel = `全局改名：${currentCard.canonicalName} → ${nextCanonicalName}`;
      const outcome = prepareGlobalRenameTransaction({
        card: currentCard,
        allCards: cardBundleRef.current.characterCards,
        newName: nextCanonicalName,
        scenes: nodes
          .filter((node) => node.levelKind === 'scene')
          .map((node) => ({ sceneId: node.nodeId, text: sceneTextByNodeRef.current[node.nodeId] ?? '' })),
        outlineCards: Object.values(cardBundleRef.current.sceneCards).map((card) => ({
          cardId: card.cardId,
          text: [card.summary, card.goal, card.conflict, card.turningPoint, card.hook, card.emotionalTone].join('\n'),
        })),
        relations: cardBundleRef.current.characterCards.flatMap((card) =>
          card.relationLayer.map((relation) => ({
            relationId: relation.id,
            targetCharacterId: relation.targetCharacterId,
            publicAttitude: relation.publicAttitude,
            trueAttitude: relation.trueAttitude,
          })),
        ),
        tags: [],
        retiredOldNameToAlias: change.includeOldNameAsAlias ?? true,
        snapshotLabel,
      });
      if (!outcome.ok) {
        setSlotStatusText(`全局改名未执行：${outcome.reason}`);
        return;
      }
      const { transaction } = outcome;
      const undoGroupId = transaction.undoMarker.eventLogUndoGroupId;
      const undoPlan = buildGlobalRenameUndoPlan({
        plan: transaction.plan,
        textPairs: transaction.textPairs.map((pair) => ({ ...pair, utf16Offsets: [...pair.utf16Offsets] })),
        undoPlanId: uuidv7(),
      });
      setLastRenameUndoPlan(undoPlan);
      const updatedTexts: Record<string, string> = { ...sceneTextByNodeRef.current };
      for (const textPair of transaction.textPairs) {
        if (textPair.targetKind !== 'manuscript-scene') continue;
        updatedTexts[textPair.targetId] = textPair.afterText;
      }
      const nextBundle: CardBundle = {
        ...cardBundleRef.current,
        characterCards: cardBundleRef.current.characterCards.map((card) =>
          card.id === characterId
            ? {
                ...transaction.renamedCard,
                ...(change.patch.displayName === undefined ? {} : { displayName: change.patch.displayName }),
              }
            : card
        ),
        sceneCards: Object.fromEntries(Object.entries(cardBundleRef.current.sceneCards).map(([cardId, card]) => {
          const textPair = transaction.textPairs.find((entry) =>
            entry.targetKind === 'outline-card' && entry.targetId === cardId
          );
          return [cardId, textPair === undefined ? card : { ...card, summary: textPair.afterText }];
        })),
      };
      let renamedCards: readonly CharacterCard[] = nextBundle.characterCards;
      for (const textPair of transaction.textPairs) {
        if (textPair.targetKind === 'character-card') {
          renamedCards = renamedCards.map((card) =>
            card.id === textPair.targetId
              ? {
                  ...card,
                  canonicalName: textPair.fieldPath === 'canonicalName' ? textPair.afterText : card.canonicalName,
                  displayName: textPair.fieldPath === 'displayName' ? textPair.afterText : card.displayName,
                  aliasTable: textPair.fieldPath.startsWith('aliasTable[')
                    ? card.aliasTable.map((alias, index) =>
                        textPair.fieldPath === `aliasTable[${index}].text`
                          ? { ...alias, text: textPair.afterText }
                          : alias,
                      )
                    : card.aliasTable,
                }
              : card,
          );
        }
        if (textPair.targetKind === 'character-relation') {
          renamedCards = renamedCards.map((card) => ({
            ...card,
            relationLayer: card.relationLayer.map((relation) =>
              relation.id === textPair.targetId
                ? {
                    ...relation,
                    publicAttitude: textPair.fieldPath === 'publicAttitude' ? textPair.afterText : relation.publicAttitude,
                    trueAttitude: textPair.fieldPath === 'trueAttitude' ? textPair.afterText : relation.trueAttitude,
                  }
                : relation,
            ),
          }));
        }
      }
      const finalBundle: CardBundle = { ...nextBundle, characterCards: [...renamedCards] };
      setCardBundle(finalBundle);
      setSceneTextByNode(updatedTexts);
      const saveRename = async (): Promise<void> => {
        if (currentProject === null) return;
        const firstSceneId = transaction.plan.items.find((item) => item.targetKind === 'manuscript-scene')?.targetId
          ?? nodes.find((node) => node.levelKind === 'scene')?.nodeId;
        if (firstSceneId !== undefined) {
          await platformClient.createSnapshot({
            projectDirectory: currentProject.projectDirectory,
            projectId: currentProject.projectId,
            sceneId: firstSceneId,
            label: transaction.snapshotLabel,
            reason: 'before_ai_acceptance',
          });
        }
        await persistCardBundle(finalBundle, currentProject.projectId);
        for (const [sceneId, textToSave] of Object.entries(updatedTexts)) {
          const node = nodes.find((candidate) => candidate.nodeId === sceneId) ?? null;
          await platformClient.saveSceneText({
            projectDirectory: currentProject.projectDirectory,
            projectId: currentProject.projectId,
            sceneId,
            sceneRelativePath: sceneRelativePathForNode(node, sceneId),
            text: textToSave,
          });
        }
      };
      void saveRename().then(() => {
        setSnapshotStatusText(`全局改名已留快照「${transaction.snapshotLabel}」，撤销组 ${undoGroupId}`);
        setSlotStatusText(`全局改名 ${transaction.preview.oldName} → ${transaction.preview.newName}：${transaction.preview.totalOccurrences} 处影响，卡片/大纲/正文已落盘`);
      }).catch((error: unknown) => {
        setSlotStatusText(`全局改名落盘失败：${String(error)}`);
      });
      return;
    }
    setCardBundle((previous) => ({
      ...previous,
      characterCards: previous.characterCards.map((card) => (
        card.id === characterId ? { ...card, ...change.patch, version: card.version + 1 } : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged, nodes, persistCardBundle]);

  const handleAddStateEvent = useCallback((event: StateEvent) => {
    setCardBundle((previous) => ({ ...previous, stateEvents: [...previous.stateEvents, event] }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleDeleteStateEvent = useCallback((eventId: string) => {
    setCardBundle((previous) => ({
      ...previous,
      stateEvents: previous.stateEvents.filter((event) => event.id !== eventId),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleSceneCardChange = useCallback((updatedCard: SceneCard) => {
    setCardBundle((previous) => ({
      ...previous,
      sceneCards: { ...previous.sceneCards, [updatedCard.nodeId]: updatedCard },
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleUpdateItem = useCallback((itemId: string, patch: Partial<ItemCard>) => {
    setCardBundle((previous) => ({
      ...previous,
      itemCards: previous.itemCards.map((card) => (
        card.id === itemId ? { ...card, ...patch, version: card.version + 1 } : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleCreateItem = useCallback((textNote?: string) => {
    const newItemId = uuidv7();
    const trimmed = textNote?.trim() ?? '';
    const created = ItemCardSchema.parse({
      id: newItemId,
      version: 1,
      name: trimmed.length === 0 ? '新物品' : trimmed.slice(0, 24),
      importance: 'supporting',
      appearance: trimmed,
    });
    const nextBundle: CardBundle = { ...cardBundleRef.current, itemCards: [...cardBundleRef.current.itemCards, created] };
    setCardBundle(nextBundle);
    setSelectedItemId(newItemId);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleAddPossessionEvent = useCallback((event: PossessionEvent) => {
    setCardBundle((previous) => ({
      ...previous,
      possessionEvents: [...previous.possessionEvents, event],
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleCreateLocation = useCallback(() => {
    const created = LocationCardSchema.parse({
      locationId: uuidv7(),
      version: 1,
      canonicalName: '新地点',
      locationType: 'other',
    });
    const nextBundle: CardBundle = { ...cardBundleRef.current, locationCards: [...cardBundleRef.current.locationCards, created] };
    setCardBundle(nextBundle);
    setSelectedLocationId(created.locationId);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId);
    setSlotStatusText(`已新建地点卡「${created.canonicalName}」并落盘`);
  }, [markCardsChanged, persistCardBundle]);

  const handleUpdateLocation = useCallback((updatedCard: LocationCard) => {
    setCardBundle((previous) => ({
      ...previous,
      locationCards: previous.locationCards.map((card) => (
        card.locationId === updatedCard.locationId ? updatedCard : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged]);

  const handleUpdateFaction = useCallback((updatedCard: FactionCard) => {
    setCardBundle((previous) => ({
      ...previous,
      factionCards: previous.factionCards.map((card) => (
        card.factionId === updatedCard.factionId ? updatedCard : card
      )),
    }));
    markCardsChanged();
  }, [markCardsChanged]);



  const handleCreateCharacterCardFromMention = useCallback((displayName: string) => {
    const cardId = uuidv7();
    const created = CharacterCardSchema.parse({
      id: cardId,
      version: 1,
      canonicalName: displayName,
      displayName,
      reading: '',
      aliasTable: [],
      identityLayer: { importance: 'supporting' },
      psychologyLayer: {},
      behaviorLayer: {},
      voiceSampleLibrary: { positiveSamples: [], negativeSamples: [] },
      relationLayer: [],
      freeNotes: {},
      addressDictionary: {},
    });
    setCardBundle((previous) => ({ ...previous, characterCards: [...previous.characterCards, created] }));
    setSelectedCharacterId(cardId);
    setSelectedHoverMention(null);
    markCardsChanged();
    setSlotStatusText(`已按疑似人名「${displayName}」新建角色卡草稿，需人工补全`);
  }, [markCardsChanged]);



  const handleUndoGlobalRename = useCallback(() => {
    if (lastRenameUndoPlan === null || project === null) {
      setSlotStatusText('没有可单事务撤销的全局改名');
      return;
    }
    flushPendingSaveRefCallback();
    const undoPlan = lastRenameUndoPlan;
    const commit = async (): Promise<void> => {
      const firstSceneId = undoPlan.fieldReverts.find((revert) => revert.targetKind === 'manuscript-scene')?.targetId
        ?? nodes.find((node) => node.levelKind === 'scene')?.nodeId;
      if (firstSceneId !== undefined) {
        await platformClient.createSnapshot({
          projectDirectory: project.projectDirectory,
          projectId: project.projectId,
          sceneId: firstSceneId,
          label: undoPlan.undoMarker.snapshotLabel,
          reason: 'before_restore',
        });
      }
      const restoredTexts: Record<string, string> = {};
      let restoredBundle: CardBundle = { ...cardBundleRef.current };
      for (const revert of undoPlan.fieldReverts) {
        if (revert.targetKind === 'manuscript-scene') {
          restoredTexts[revert.targetId] = revert.restoredText;
          continue;
        }
        if (revert.targetKind === 'outline-card') {
          const card = restoredBundle.sceneCards[revert.targetId];
          if (card !== undefined) {
            restoredBundle = {
              ...restoredBundle,
              sceneCards: {
                ...restoredBundle.sceneCards,
                [revert.targetId]: { ...card, summary: revert.restoredText },
              },
            };
          }
          continue;
        }
        if (revert.targetKind === 'character-card') {
          restoredBundle = {
            ...restoredBundle,
            characterCards: restoredBundle.characterCards.map((card) => {
              if (card.id !== revert.targetId) return card;
              if (revert.fieldPath === 'canonicalName') {
                return { ...card, canonicalName: revert.restoredText, version: undoPlan.restoredVersion };
              }
              if (revert.fieldPath === 'displayName') {
                return { ...card, displayName: revert.restoredText, version: undoPlan.restoredVersion };
              }
              const aliasMatch = /^aliasTable\[(\d+)\]\.text$/.exec(revert.fieldPath);
              if (aliasMatch !== null) {
                const aliasIndex = Number(aliasMatch[1]);
                const hasAlias = card.aliasTable.some((_alias, index) => index === aliasIndex);
                if (!hasAlias && undoPlan.retiredOldNameAliasId !== null) {
                  return {
                    ...card,
                    version: undoPlan.restoredVersion,
                    aliasTable: [
                      ...card.aliasTable,
                      {
                        id: undoPlan.retiredOldNameAliasId,
                        text: revert.restoredText,
                        type: 'nickname' as const,
                        usagePeriod: { startStoryTimeKeyId: null, endStoryTimeKeyId: null, description: '' },
                        userScope: { characterIds: [], includesNarrator: true, description: '' },
                        tone: '',
                      },
                    ],
                  };
                }
                return {
                  ...card,
                  version: undoPlan.restoredVersion,
                  aliasTable: card.aliasTable.map((alias, index) =>
                    index === aliasIndex ? { ...alias, text: revert.restoredText } : alias,
                  ),
                };
              }
              return card;
            }),
          };
          continue;
        }
        if (revert.targetKind === 'character-relation') {
          restoredBundle = {
            ...restoredBundle,
            characterCards: restoredBundle.characterCards.map((card) => ({
              ...card,
              relationLayer: card.relationLayer.map((relation) =>
                relation.id === revert.targetId
                  ? {
                      ...relation,
                      publicAttitude: revert.fieldPath === 'publicAttitude' ? revert.restoredText : relation.publicAttitude,
                      trueAttitude: revert.fieldPath === 'trueAttitude' ? revert.restoredText : relation.trueAttitude,
                    }
                  : relation,
              ),
            })),
          };
          continue;
        }
        if (revert.targetKind === 'tag') {
          restoredBundle = {
            ...restoredBundle,
            characterCards: restoredBundle.characterCards.map((card) => ({ ...card, version: undoPlan.restoredVersion })),
          };
        }
      }
      await persistCardBundle(restoredBundle, project.projectId);
      for (const [sceneId, textToSave] of Object.entries(restoredTexts)) {
        const node = nodes.find((candidate) => candidate.nodeId === sceneId) ?? null;
        await platformClient.saveSceneText({
          projectDirectory: project.projectDirectory,
          projectId: project.projectId,
          sceneId,
          sceneRelativePath: sceneRelativePathForNode(node, sceneId),
          text: textToSave,
        });
      }
      setCardBundle(restoredBundle);
      setSceneTextByNode((previous) => ({ ...previous, ...restoredTexts }));
    };
    void commit().then(() => {
      setLastRenameUndoPlan(null);
      setSnapshotStatusText(`全局改名撤销已留快照「${undoPlan.undoMarker.snapshotLabel}」，撤销组 ${undoPlan.undoMarker.eventLogUndoGroupId}`);
      setSlotStatusText(`全局改名 ${undoPlan.newName} → ${undoPlan.oldName} 已单事务撤销并落盘（${undoPlan.totalOccurrences} 处影响）`);
    }).catch((error: unknown) => {
      setSlotStatusText(`全局改名撤销失败：${String(error)}`);
    });
  }, [flushPendingSaveRefCallback, lastRenameUndoPlan, nodes, persistCardBundle, project]);



  const handleAddRelationEvent = useCallback((event: RelationshipChangeEvent) => {
    const nextBundle: CardBundle = { ...cardBundleRef.current, relationEvents: [...cardBundleRef.current.relationEvents, event] };
    setCardBundle(nextBundle);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleDeleteRelationEvent = useCallback((eventId: string) => {
    const nextBundle: CardBundle = {
      ...cardBundleRef.current,
      relationEvents: cardBundleRef.current.relationEvents.filter((entry) => entry.eventId !== eventId),
    };
    setCardBundle(nextBundle);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId, [], [eventId]);
  }, [markCardsChanged, persistCardBundle]);

  const handleCreateAnnotation = useCallback((annotation: InlineAnnotation) => {
    const normalized = annotation.anchorHash.length === 0
      ? { ...annotation, anchorHash: computeAnchorHash(activeSceneText.slice(annotation.startOffset, annotation.endOffset)) }
      : annotation;
    const parsed = InlineAnnotationSchema.safeParse(normalized);
    if (!parsed.success) return;
    const nextBundle: CardBundle = { ...cardBundleRef.current, annotations: [...cardBundleRef.current.annotations, parsed.data] };
    setCardBundle(nextBundle);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleUpdateAnnotation = useCallback((annotation: InlineAnnotation) => {
    const nextBundle: CardBundle = {
      ...cardBundleRef.current,
      annotations: cardBundleRef.current.annotations.map((entry) =>
        entry.annotationId === annotation.annotationId ? annotation : entry),
    };
    setCardBundle(nextBundle);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) void persistCardBundle(nextBundle, currentProject.projectId);
  }, [markCardsChanged, persistCardBundle]);

  const handleDeleteAnnotation = useCallback((annotationId: string) => {
    const nextBundle: CardBundle = {
      ...cardBundleRef.current,
      annotations: cardBundleRef.current.annotations.filter((entry) => entry.annotationId !== annotationId),
    };
    setCardBundle(nextBundle);
    markCardsChanged();
    const currentProject = projectRef.current;
    if (currentProject !== null) {
      void persistCardBundle(nextBundle, currentProject.projectId, [annotationId]);
    }
  }, [markCardsChanged, persistCardBundle]);



  return {
    markCardsChanged,
    captureScrapbookFromQuickInput,
    handleUpdateCard,
    handleAddStateEvent,
    handleDeleteStateEvent,
    handleSceneCardChange,
    handleUpdateItem,
    handleCreateItem,
    handleAddPossessionEvent,
    handleCreateLocation,
    handleUpdateLocation,
    handleUpdateFaction,
    handleCreateCharacterCardFromMention,
    handleUndoGlobalRename,
    handleAddRelationEvent,
    handleDeleteRelationEvent,
    handleCreateAnnotation,
    handleUpdateAnnotation,
    handleDeleteAnnotation,
  };
}
