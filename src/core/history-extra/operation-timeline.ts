import { z } from "zod";
import { EventLogEntrySchema, type AdoptionStatus, type EventSource } from "../model";
import { AutonomyLevelSchema, type AutonomyLevel } from "../automation/autonomy-policy";

export const TimelineCategorySchema = z.enum([
  "structure",
  "card",
  "rename",
  "status_flow",
  "ai_adoption",
  "other",
]);
export type TimelineCategory = z.infer<typeof TimelineCategorySchema>;

export const TimelineEntityTypeSchema = z.enum([
  "structure_node",
  "character_card",
  "world_card",
  "scene_card",
  "global_rename",
  "status_transition",
  "ai_suggestion",
  "ai_operation",
]);
export type TimelineEntityType = z.infer<typeof TimelineEntityTypeSchema>;

export const TimelineRowSchema = z.strictObject({
  rowId: z.string().min(1),
  occurredAt: z.iso.datetime(),
  entityId: z.string().min(1),
  entityType: TimelineEntityTypeSchema,
  category: TimelineCategorySchema,
  version: z.number().int().positive().nullable(),
  source: EventLogEntrySchema.shape.source,
  autonomyLevel: AutonomyLevelSchema,
  adoptionStatus: EventLogEntrySchema.shape.adoptionStatus,
  summary: z.string(),
  sourceOperationId: z.string().min(1).nullable(),
});
export type TimelineRow = z.infer<typeof TimelineRowSchema>;

export const TimelineFilterSchema = z.strictObject({
  categories: z.array(TimelineCategorySchema).default([]),
  entityTypes: z.array(TimelineEntityTypeSchema).default([]),
  sources: z.array(EventLogEntrySchema.shape.source).default([]),
  adoptionStatuses: z.array(EventLogEntrySchema.shape.adoptionStatus).default([]),
  autonomyLevels: z.array(AutonomyLevelSchema).default([]),
  entityId: z.string().min(1).nullable().default(null),
  since: z.iso.datetime().nullable().default(null),
  until: z.iso.datetime().nullable().default(null),
  keyword: z.string().default(""),
  limit: z.number().int().min(1).max(500).default(100),
});
export type TimelineFilter = z.infer<typeof TimelineFilterSchema>;

export const EMPTY_TIMELINE_FILTER: TimelineFilter = {
  categories: [],
  entityTypes: [],
  sources: [],
  adoptionStatuses: [],
  autonomyLevels: [],
  entityId: null,
  since: null,
  until: null,
  keyword: "",
  limit: 100,
};

const SENSITIVE_PATTERN = /(?:api[_-]?key|authorization|bearer|secret|token|password|cookie|x-api-key)\s*[:=]\s*(?:bearer\s+)?\S+/gi;

/** 事件摘要来自外部输入，展示前统一脱敏，避免日志误带凭据。 */
export function sanitizeTimelineSummary(summary: string): string {
  return summary.replace(SENSITIVE_PATTERN, "[已脱敏]");
}

const ENTITY_TYPE_TO_CATEGORY: Readonly<Record<TimelineEntityType, TimelineCategory>> = {
  structure_node: "structure",
  character_card: "card",
  world_card: "card",
  scene_card: "card",
  global_rename: "rename",
  status_transition: "status_flow",
  ai_suggestion: "ai_adoption",
  ai_operation: "ai_adoption",
};

function categoryForEntityType(
  entityType: string,
  adoptionStatus: AdoptionStatus,
  source: EventSource,
): { readonly entityType: TimelineEntityType; readonly category: TimelineCategory } {
  if (entityType === "structure_node" || entityType === "structure") {
    return { entityType: "structure_node", category: "structure" };
  }
  if (entityType === "character_card" || entityType === "world_card" || entityType === "card") {
    return { entityType: "character_card", category: "card" };
  }
  if (entityType === "scene_card") {
    return { entityType: "scene_card", category: "card" };
  }
  if (entityType === "global_rename") {
    return { entityType: "global_rename", category: "rename" };
  }
  if (entityType === "status_transition") {
    return { entityType: "status_transition", category: "status_flow" };
  }
  if (entityType === "ai_suggestion" || entityType === "suggestion") {
    return { entityType: "ai_suggestion", category: "ai_adoption" };
  }
  if (source === "ai" && (adoptionStatus === "pending" || adoptionStatus === "accepted" || adoptionStatus === "edited" || adoptionStatus === "rejected")) {
    return { entityType: "ai_suggestion", category: "ai_adoption" };
  }
  return { entityType: "structure_node", category: "other" };
}

export interface AiOperationTimelineInput {
  readonly operationId: string;
  readonly startedAt: string;
  readonly slotId: string;
  readonly status: string;
  readonly autonomyLevel: AutonomyLevel;
  readonly projectId: string;
}

/** 事件日志追加写只读投影；排序按时间倒序、版本升序、rowId 升序，保证同一时刻稳定。 */
export function buildUnifiedTimeline(
  eventLogEntries: readonly unknown[],
  aiOperations: readonly AiOperationTimelineInput[] = [],
): readonly TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const candidate of eventLogEntries) {
    const parsed = EventLogEntrySchema.safeParse(candidate);
    if (!parsed.success) continue;
    const entry = parsed.data;
    const mapped = categoryForEntityType(entry.entityType, entry.adoptionStatus, entry.source);
    rows.push(TimelineRowSchema.parse({
      rowId: `event:${entry.id}`,
      occurredAt: entry.occurredAt,
      entityId: entry.entityId,
      entityType: mapped.entityType,
      category: mapped.category,
      version: entry.version,
      source: entry.source,
      autonomyLevel: entry.autonomyLevel,
      adoptionStatus: entry.adoptionStatus,
      summary: sanitizeTimelineSummary(entry.summary),
      sourceOperationId: entry.sourceOperationId,
    }));
  }
  for (const operation of aiOperations) {
    rows.push(TimelineRowSchema.parse({
      rowId: `operation:${operation.operationId}`,
      occurredAt: operation.startedAt,
      entityId: operation.projectId,
      entityType: "ai_operation",
      category: ENTITY_TYPE_TO_CATEGORY.ai_operation,
      version: null,
      source: "ai",
      autonomyLevel: operation.autonomyLevel,
      adoptionStatus: "not_applicable",
      summary: sanitizeTimelineSummary(`${operation.slotId} · ${operation.status}`),
      sourceOperationId: operation.operationId,
    }));
  }
  return sortTimelineRows(rows);
}

export function sortTimelineRows(rows: readonly TimelineRow[]): readonly TimelineRow[] {
  return [...rows].sort((left, right) =>
    right.occurredAt.localeCompare(left.occurredAt) ||
    (left.version ?? 0) - (right.version ?? 0) ||
    left.rowId.localeCompare(right.rowId),
  );
}

export function filterTimelineRows(
  rows: readonly TimelineRow[],
  filter: TimelineFilter = EMPTY_TIMELINE_FILTER,
): readonly TimelineRow[] {
  const validated = TimelineFilterSchema.parse(filter);
  const categories = new Set(validated.categories);
  const entityTypes = new Set(validated.entityTypes);
  const sources = new Set(validated.sources);
  const adoptionStatuses = new Set(validated.adoptionStatuses);
  const autonomyLevels = new Set(validated.autonomyLevels);
  const keyword = validated.keyword.trim().toLowerCase();
  const matched = rows.filter((row) => {
    if (categories.size > 0 && !categories.has(row.category)) return false;
    if (entityTypes.size > 0 && !entityTypes.has(row.entityType)) return false;
    if (sources.size > 0 && !sources.has(row.source)) return false;
    if (adoptionStatuses.size > 0 && !adoptionStatuses.has(row.adoptionStatus)) return false;
    if (autonomyLevels.size > 0 && !autonomyLevels.has(row.autonomyLevel)) return false;
    if (validated.entityId !== null && row.entityId !== validated.entityId) return false;
    if (validated.since !== null && row.occurredAt < validated.since) return false;
    if (validated.until !== null && row.occurredAt > validated.until) return false;
    if (keyword.length > 0 && !row.summary.toLowerCase().includes(keyword)) return false;
    return true;
  });
  return sortTimelineRows(matched).slice(0, validated.limit);
}

export function summarizeTimelineByCategory(
  rows: readonly TimelineRow[],
): Readonly<Record<TimelineCategory, number>> {
  const counts: Record<TimelineCategory, number> = {
    structure: 0,
    card: 0,
    rename: 0,
    status_flow: 0,
    ai_adoption: 0,
    other: 0,
  };
  for (const row of rows) {
    counts[row.category] += 1;
  }
  return counts;
}
