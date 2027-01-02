import { z } from "zod";
import {
  OperationHistoryEntrySchema,
  type OperationHistoryEntry,
} from "./operation-history";
import { redactOperationHistoryEntry } from "./operation-history-redaction";

export const OperationHistoryStoreSchema = z.strictObject({
  version: z.literal(1),
  entries: z.array(OperationHistoryEntrySchema).prefault([]),
});
export type OperationHistoryStore = z.infer<typeof OperationHistoryStoreSchema>;

export type OperationHistoryPersistence = {
  readonly load: () => unknown;
  readonly save: (store: OperationHistoryStore) => void;
};

export function createEmptyOperationHistoryStore(): OperationHistoryStore {
  return OperationHistoryStoreSchema.parse({ version: 1, entries: [] });
}

/**
 * 调用历史按注入的 load/save 持久化，核心层不接触平台 API；
 * 读取时先脱敏再校验，坏数据回退空仓库，避免把密钥或非法记录带进预览。
 */
export function loadOperationHistoryStore(
  persistence: Pick<OperationHistoryPersistence, "load">,
): OperationHistoryStore {
  const parsed = OperationHistoryStoreSchema.safeParse(persistence.load());
  if (!parsed.success) {
    return createEmptyOperationHistoryStore();
  }
  try {
    return OperationHistoryStoreSchema.parse({
      version: 1,
      entries: parsed.data.entries.map(redactOperationHistoryEntry),
    });
  } catch {
    return createEmptyOperationHistoryStore();
  }
}

export function saveOperationHistoryEntries(
  persistence: Pick<OperationHistoryPersistence, "save">,
  entries: readonly OperationHistoryEntry[],
  maxEntries = 200,
): OperationHistoryStore {
  const validated = entries.map(redactOperationHistoryEntry);
  const store = OperationHistoryStoreSchema.parse({
    version: 1,
    entries: validated.slice(-maxEntries),
  });
  persistence.save(store);
  return store;
}
