import { z } from "zod";
import { NarrativeOrderSchema, StoryTimeKeySchema } from "../storytime/story-time-key";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);

export const HOLDER_KIND_LABELS = {
  character: "角色",
  location: "地点",
  unknown: "未知",
} as const;

export const POSSESSION_ACTION_LABELS = {
  acquired: "获得",
  transferred: "转交",
  lost: "遗失",
  destroyed: "销毁",
} as const;

export const HolderKindSchema = z.enum(["character", "location", "unknown"]);
export type HolderKind = z.infer<typeof HolderKindSchema>;

export const PossessionActionSchema = z.enum([
  "acquired",
  "transferred",
  "lost",
  "destroyed",
]);
export type PossessionAction = z.infer<typeof PossessionActionSchema>;

export const PossessionEventSchema = z.object({
  eventId: StableIdSchema,
  itemId: StableIdSchema,
  holderKind: HolderKindSchema,
  holderId: StableIdSchema.nullable(),
  narrativeOrder: NarrativeOrderSchema,
  storyTimeKey: StoryTimeKeySchema.nullable().optional(),
  action: PossessionActionSchema,
  sourceSceneId: StableIdSchema.nullable().prefault(null),
  note: z.string().prefault(""),
});
export type PossessionEvent = z.infer<typeof PossessionEventSchema>;

export type PossessionStream = readonly PossessionEvent[];

export interface EffectivePossession {
  itemId: string;
  holderKind: HolderKind;
  holderId: string | null;
  narrativeOrder: number;
  eventId: string;
  action: PossessionAction;
  isDestroyed: boolean;
}

export function sortPossessionEventsByNarrativeOrder(
  events: PossessionStream,
): PossessionEvent[] {
  return [...events].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.eventId.localeCompare(right.eventId)
      : left.narrativeOrder - right.narrativeOrder,
  );
}

export function evaluateItemPossession(
  events: PossessionStream,
  narrativeOrder: number,
  itemId?: string,
): EffectivePossession | null {
  const relevant = events.filter(
    (event) =>
      event.narrativeOrder <= narrativeOrder &&
      (itemId === undefined || event.itemId === itemId),
  );
  if (relevant.length === 0) {
    return null;
  }
  const ordered = sortPossessionEventsByNarrativeOrder(relevant);
  const latest = ordered[ordered.length - 1];
  let holderKind: HolderKind = latest.holderKind;
  let holderId: string | null = latest.holderId;
  if (latest.action === "lost" || latest.action === "destroyed") {
    holderKind = "unknown";
    holderId = null;
  }
  return {
    itemId: latest.itemId,
    holderKind,
    holderId,
    narrativeOrder: latest.narrativeOrder,
    eventId: latest.eventId,
    action: latest.action,
    isDestroyed: latest.action === "destroyed",
  };
}

export function listPossessionTimeline(
  events: PossessionStream,
  itemId: string,
): PossessionEvent[] {
  return sortPossessionEventsByNarrativeOrder(
    events.filter((event) => event.itemId === itemId),
  );
}

export type PossessionConflictKind =
  | "multiple_holders_at_same_order"
  | "broken_transfer_chain"
  | "possession_after_destruction";

export interface PossessionConflict {
  kind: PossessionConflictKind;
  itemId: string;
  narrativeOrder: number;
  eventId: string;
  conflictingEventId: string | null;
  reason: string;
  suppressionKey: string;
}

function describeHolder(event: PossessionEvent): string {
  if (event.holderKind === "unknown" || event.holderId === null) {
    return HOLDER_KIND_LABELS.unknown;
  }
  return `${HOLDER_KIND_LABELS[event.holderKind]} ${event.holderId}`;
}

export function describePossessionEvent(event: PossessionEvent): string {
  if (event.holderKind === "unknown" || event.holderId === null) {
    return `${POSSESSION_ACTION_LABELS[event.action]}（未知持有者）`;
  }
  return `${POSSESSION_ACTION_LABELS[event.action]} → ${describeHolder(event)}`;
}

export function describePossessionConflict(
  conflict: PossessionConflict,
): string {
  const eventSuffix = `（叙事顺序 ${conflict.narrativeOrder}，事件 ${conflict.eventId}）`;
  switch (conflict.kind) {
    case "multiple_holders_at_same_order":
      return `同一叙事位置存在多个持有者，须人工裁决${eventSuffix}`;
    case "broken_transfer_chain":
      return `转移链断裂：转交事件与上一个持有者不一致${eventSuffix}`;
    case "possession_after_destruction":
      return `物品已销毁，仍在后续叙事位置持有或使用${eventSuffix}`;
  }
}

interface PossessionOrderGroup {
  narrativeOrder: number;
  events: PossessionEvent[];
  holderAfter: PossessionEvent | null;
  destroyedEvent: PossessionEvent | null;
}

function holderKeyOf(event: PossessionEvent): string {
  return `${event.holderKind}:${event.holderId ?? ""}`;
}

function groupPossessionEventsByOrder(
  ordered: PossessionEvent[],
): PossessionOrderGroup[] {
  const groups: PossessionOrderGroup[] = [];
  for (const event of ordered) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup !== undefined && lastGroup.narrativeOrder === event.narrativeOrder) {
      lastGroup.events.push(event);
      continue;
    }
    groups.push({
      narrativeOrder: event.narrativeOrder,
      events: [event],
      holderAfter: null,
      destroyedEvent: null,
    });
  }

  for (const group of groups) {
    const holderEvents = group.events.filter(
      (event) => event.action === "acquired" || event.action === "transferred",
    );
    const distinctHolders = new Set(holderEvents.map(holderKeyOf));
    group.holderAfter = distinctHolders.size === 1 ? holderEvents[0] : null;
    group.destroyedEvent = group.events.find((event) => event.action === "destroyed") ?? null;
  }
  return groups;
}

function makeConflict(
  kind: PossessionConflictKind,
  itemId: string,
  group: PossessionOrderGroup,
  causeEvent: PossessionEvent,
  conflictingEventId: string | null,
  reason: string,
): PossessionConflict {
  return {
    kind,
    itemId,
    narrativeOrder: group.narrativeOrder,
    eventId: causeEvent.eventId,
    conflictingEventId,
    reason,
    suppressionKey: `possession-conflict:${kind}:${itemId}:${causeEvent.eventId}${
      conflictingEventId === null ? "" : `:${conflictingEventId}`
    }`,
  };
}

export function detectPossessionConflicts(
  events: PossessionStream,
): PossessionConflict[] {
  const conflicts: PossessionConflict[] = [];
  const eventsByItem = new Map<string, PossessionEvent[]>();
  for (const event of events) {
    const itemEvents = eventsByItem.get(event.itemId) ?? [];
    itemEvents.push(event);
    eventsByItem.set(event.itemId, itemEvents);
  }

  for (const [itemId, itemEvents] of eventsByItem) {
    const groups = groupPossessionEventsByOrder(
      sortPossessionEventsByNarrativeOrder(itemEvents),
    );

    let previousHolder: PossessionEvent | null = null;
    let destroyedEvent: PossessionEvent | null = null;
    for (const group of groups) {
      if (destroyedEvent !== null) {
        for (const event of group.events) {
          conflicts.push(
            makeConflict(
              "possession_after_destruction",
              itemId,
              group,
              event,
              destroyedEvent.eventId,
              `叙事顺序 ${destroyedEvent.narrativeOrder} 已销毁（事件 ${destroyedEvent.eventId}），叙事顺序 ${group.narrativeOrder} 仍记录 ${POSSESSION_ACTION_LABELS[event.action]}（事件 ${event.eventId}）`,
            ),
          );
        }
        continue;
      }

      const holderEvents = group.events.filter(
        (event) => event.action === "acquired" || event.action === "transferred",
      );
      if (new Set(holderEvents.map(holderKeyOf)).size > 1) {
        const firstEvent = holderEvents[0];
        const conflictingEvent = holderEvents.find(
          (event) => event.eventId !== firstEvent.eventId,
        );
        conflicts.push(
          makeConflict(
            "multiple_holders_at_same_order",
            itemId,
            group,
            firstEvent,
            conflictingEvent?.eventId ?? null,
            `叙事顺序 ${group.narrativeOrder} 同时由 ${holderEvents
              .map(describeHolder)
              .join("、")} 持有`,
          ),
        );
      }

      if (group.events.some((event) => event.action === "transferred") && previousHolder === null) {
        for (const event of group.events.filter(
          (candidate) => candidate.action === "transferred",
        )) {
          conflicts.push(
            makeConflict(
              "broken_transfer_chain",
              itemId,
              group,
              event,
              null,
              `叙事顺序 ${group.narrativeOrder} 的转交没有前置持有者，转移链断裂`,
            ),
          );
        }
      }

      if (group.destroyedEvent !== null) {
        destroyedEvent = group.destroyedEvent;
        previousHolder = null;
      } else if (group.holderAfter !== null) {
        previousHolder = group.holderAfter;
      } else if (group.events.some((event) => event.action === "lost")) {
        previousHolder = null;
      }
    }
  }

  return conflicts;
}

export function renameHolderInEvents(
  events: PossessionStream,
  oldHolderId: string,
  newHolderId: string,
): PossessionEvent[] {
  return events.map((event) =>
    event.holderId === oldHolderId
      ? { ...event, holderId: newHolderId }
      : event,
  );
}

export function buildPossessionDraft(
  itemId: string,
  fields: {
    eventId: string;
    narrativeOrderText: string;
    action: PossessionAction;
    holderKind: HolderKind;
    holderIdText: string;
    note?: string;
    sourceSceneId?: string | null;
  },
): PossessionEvent | null {
  const narrativeOrder = Number(fields.narrativeOrderText.trim());
  if (!Number.isInteger(narrativeOrder) || narrativeOrder < 0) {
    return null;
  }
  const trimmedHolderId = fields.holderIdText.trim();
  if (fields.holderKind !== "unknown" && !NonEmptyTextSchema.safeParse(trimmedHolderId).success) {
    return null;
  }
  const draft = PossessionEventSchema.safeParse({
    eventId: fields.eventId,
    itemId,
    narrativeOrder,
    action: fields.action,
    holderKind: fields.holderKind,
    holderId: fields.holderKind === "unknown" ? null : trimmedHolderId,
    sourceSceneId: fields.sourceSceneId ?? null,
    note: fields.note ?? "",
  });
  return draft.success ? draft.data : null;
}
