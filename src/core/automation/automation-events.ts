import { z } from "zod";
import {
  AutomationEventTypeSchema,
  type AutomationEventType,
} from "../ai/automation-rule";

export const BatchAutomationEventTypeSchema = z.enum([
  "scene_saved",
  "card_updated",
  "status_changed",
  "ai_accepted",
  "snapshot_created",
  "review_issue_raised",
  "chapter_completed",
  "suggestion_accepted",
  "consistency_issue_found",
  "schedule_tick",
]);
export type BatchAutomationEventType = z.infer<typeof BatchAutomationEventTypeSchema>;
export type EventTriggerEventType = BatchAutomationEventType;

export const BATCH_TO_STORED_EVENT: Readonly<Record<string, AutomationEventType>> = {
  status_changed: "chapter_completed",
  ai_accepted: "suggestion_accepted",
  snapshot_created: "schedule_tick",
  review_issue_raised: "consistency_issue_found",
};

export const STORED_TO_BATCH_EVENT: Readonly<Record<string, BatchAutomationEventType>> = {
  chapter_completed: "status_changed",
  suggestion_accepted: "ai_accepted",
  schedule_tick: "snapshot_created",
  consistency_issue_found: "review_issue_raised",
};

export function resolveStoredTriggerEventType(
  triggerEventType: BatchAutomationEventType | AutomationEventType,
): AutomationEventType {
  const parsed = AutomationEventTypeSchema.safeParse(triggerEventType);
  if (parsed.success) return parsed.data;
  return BATCH_TO_STORED_EVENT[triggerEventType] ?? STORED_TO_BATCH_EVENT[triggerEventType] ?? "scene_saved";
}

export function isBatchAutomationEventType(value: string): value is BatchAutomationEventType {
  return BatchAutomationEventTypeSchema.safeParse(value).success;
}
