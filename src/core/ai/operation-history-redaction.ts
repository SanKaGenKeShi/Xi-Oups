import { z } from "zod";
import { assertNoCredentialFields } from "./ai-task-contract";
import {
  OperationHistoryEntrySchema,
  queryOperationHistory,
  type OperationHistoryEntry,
  type OperationHistoryQuery,
} from "./operation-history";

export const RedactedOperationHistoryEntrySchema = OperationHistoryEntrySchema.extend({
  errorMessage: z.string().nullable(),
});
export type RedactedOperationHistoryEntry = z.infer<typeof RedactedOperationHistoryEntrySchema>;

const SECRET_PATTERNS: readonly RegExp[] = [
  /(authorization\s*[:=]\s*)(bearer\s+)?[^\s,;"']+/giu,
  /(x-api-key\s*[:=]\s*)[^\s,;"']+/giu,
  /(api[-_]?key\s*[:=]\s*)[^\s,;"']+/giu,
  /(sk-[A-Za-z0-9_-]{8,})/gu,
  /(Bearer\s+)[A-Za-z0-9._~+/-]+=*/giu,
];

/** 日志与预览同时脱敏：任何凭据值、Authorization 头与 sk- 密钥都不得出现在历史中。 */
export function redactOperationHistoryText(text: string): string {
  let redacted = text;
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, (_match, prefix?: string) =>
      prefix === undefined ? "[REDACTED]" : `${prefix}[REDACTED]`,
    );
  }
  return redacted;
}

export function redactOperationHistoryEntry(
  entry: OperationHistoryEntry,
): RedactedOperationHistoryEntry {
  const validated = OperationHistoryEntrySchema.parse(entry);
  const redacted: RedactedOperationHistoryEntry = {
    ...validated,
    errorMessage: validated.errorMessage === null
      ? null
      : redactOperationHistoryText(validated.errorMessage),
  };
  assertNoCredentialFields(redacted);
  return RedactedOperationHistoryEntrySchema.parse(redacted);
}

export function reduceOperationHistory(
  history: readonly OperationHistoryEntry[],
  query: OperationHistoryQuery,
): RedactedOperationHistoryEntry[] {
  return queryOperationHistory(history, query).map(redactOperationHistoryEntry);
}

export function summarizeOperationHistory(
  history: readonly OperationHistoryEntry[],
  projectId: string,
): {
  readonly total: number;
  readonly byStatus: Readonly<Record<OperationHistoryEntry["status"], number>>;
  readonly bySlot: Readonly<Record<string, number>>;
  readonly entries: readonly RedactedOperationHistoryEntry[];
} {
  const entries = reduceOperationHistory(history, {
    projectId,
    rootOperationId: null,
    slotId: null,
    statuses: [],
    limit: 100,
  });
  const byStatus: Record<OperationHistoryEntry["status"], number> = {
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  const bySlot: Record<string, number> = {};
  for (const entry of entries) {
    byStatus[entry.status] += 1;
    bySlot[entry.slotId] = (bySlot[entry.slotId] ?? 0) + 1;
  }
  return { total: entries.length, byStatus, bySlot, entries };
}
