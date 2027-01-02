import { useCallback } from 'react';
import type { RefObject } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { buildAutomationReviewQueueItems } from '../core/automation/batch-review-queue';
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
  | 'schedule_tick'
  | 'status_changed'
  | 'ai_accepted'
  | 'snapshot_created'
  | 'review_issue_raised';

export interface AutomationEventsDeps {
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly automationRules: readonly AutomationRule[];
  readonly automationStateRef: RefObject<AutomationTriggerState>;
  readonly workspaceStore: WorkspaceStore;
  readonly setAutomationQueueItems: React.Dispatch<React.SetStateAction<readonly import('../features/interaction/review-queue').ReviewQueueItem[]>>;
  readonly setSlotStatusText: React.Dispatch<React.SetStateAction<string | null>>;
}

export function evaluateAutomationEvent(
  deps: AutomationEventsDeps,
  eventType: AutomationEventType,
  nowMs: number,
  eventId: string,
): AutomationTriggerState {
  const {
    projectRef, automationRules, automationStateRef, workspaceStore,
    setAutomationQueueItems, setSlotStatusText,
  } = deps;
  const currentProject = projectRef.current;
  if (currentProject === null || automationRules.length === 0) return automationStateRef.current;
  const outcome = evaluateAutomationTrigger({
    eventId,
    projectId: currentProject.projectId,
    eventType,
    occurredAtMs: nowMs,
    nowMs,
    autonomyLevel: workspaceStore.autonomyLevel,
    state: automationStateRef.current,
  }, automationRules);
  const nextState = pruneAutomationTriggerState(outcome.state, nowMs, 24 * 60 * 60 * 1000);
  automationStateRef.current = nextState;
  const reviewItems = buildAutomationReviewQueueItems({
    eventType,
    eventId,
    candidates: outcome.candidates,
    writeGates: outcome.writeGates,
  });
  if (reviewItems.length > 0) {
    setAutomationQueueItems((previous) => [
      ...previous,
      ...reviewItems.map((item) => ({
        itemId: item.itemId,
        riskLevel: item.severity === 'high' ? 'high' as const : 'low' as const,
        reviewNote: `${item.reviewNote}（${item.severityReason}）`,
      })),
    ]);
  }
  if (outcome.writeGates.length > 0) {
    setSlotStatusText(`自动化有 ${outcome.writeGates.length} 项写真源动作被拦截，须人工裁决`);
  }
  return nextState;
}

export function useAutomationEvents(deps: AutomationEventsDeps) {
  return useCallback((eventType: AutomationEventType) => {
    evaluateAutomationEvent(deps, eventType, Date.now(), uuidv7());
  }, [deps]);
}
