import { useCallback } from 'react';
import type { RefObject } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { evaluateAutomationTrigger, pruneAutomationTriggerState, type AutomationTriggerState } from '../core/automation/automation-runtime';
import type { AutomationRule } from '../core/ai/automation-rule';
import type { WorkspaceStore } from '../features/app-state/workspace-store';
import type { WorkspaceProject } from './shared';

export type AutomationEventType =
  | 'scene_saved'
  | 'chapter_completed'
  | 'suggestion_accepted'
  | 'card_updated'
  | 'consistency_issue_found'
  | 'schedule_tick';

export interface AutomationEventsDeps {
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly automationRules: readonly AutomationRule[];
  readonly automationStateRef: RefObject<AutomationTriggerState>;
  readonly workspaceStore: WorkspaceStore;
  readonly setAutomationQueueItems: React.Dispatch<React.SetStateAction<readonly import('../features/interaction/review-queue').ReviewQueueItem[]>>;
  readonly setSlotStatusText: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useAutomationEvents(deps: AutomationEventsDeps) {
  const {
    projectRef, automationRules, automationStateRef, workspaceStore,
    setAutomationQueueItems, setSlotStatusText,
  } = deps;

  return useCallback((eventType: AutomationEventType) => {
    const currentProject = projectRef.current;
    if (currentProject === null || automationRules.length === 0) return;
    const nowMs = Date.now();
    const outcome = evaluateAutomationTrigger({
      eventId: uuidv7(),
      projectId: currentProject.projectId,
      eventType,
      occurredAtMs: nowMs,
      nowMs,
      autonomyLevel: workspaceStore.autonomyLevel,
      rules: [],
      state: automationStateRef.current,
    }, automationRules);
    automationStateRef.current = pruneAutomationTriggerState(outcome.state, nowMs, 24 * 60 * 60 * 1000);
    if (outcome.candidates.length > 0) {
      setAutomationQueueItems((previous) => [
        ...previous,
        ...outcome.candidates.map((candidate) => ({
          itemId: candidate.idempotencyKey,
          riskLevel: 'low' as const,
          reviewNote: `自动化候选（${candidate.kind}）：须人工确认，不写真源`,
        })),
      ]);
    }
    if (outcome.writeGates.length > 0) {
      setSlotStatusText(`自动化有 ${outcome.writeGates.length} 项写真源动作被拦截，须人工裁决`);
    }
  }, [automationRules, automationStateRef, projectRef, setAutomationQueueItems, setSlotStatusText, workspaceStore.autonomyLevel]);
}
