import { z } from "zod";

const CARD_SNAPSHOT_FOLDERS = [
  "characters",
  "settings",
  "outline",
  "annotations",
  "relation_events",
] as const;

export const CONTENT_HASH_PATTERN = /^[0-9a-f]{32,64}$/;

export const CardSnapshotEntrySchema = z.strictObject({
  relativePath: z.string().min(1),
  contentHash: z.string().regex(CONTENT_HASH_PATTERN),
  category: z.enum(CARD_SNAPSHOT_FOLDERS),
});
export type CardSnapshotEntry = z.infer<typeof CardSnapshotEntrySchema>;

export const CardSnapshotArchivePlanSchema = z.strictObject({
  manifestHash: z.string().regex(CONTENT_HASH_PATTERN),
  archiveRelativePath: z.string().min(1),
  fileCount: z.number().int().nonnegative(),
  entries: z.array(CardSnapshotEntrySchema),
  deduplicated: z.boolean(),
});
export type CardSnapshotArchivePlan = z.infer<typeof CardSnapshotArchivePlanSchema>;

export const CardSnapshotRestoreBackupPlanSchema = z.strictObject({
  backupRelativePath: z.string().min(1),
  sourceManifestHash: z.string().regex(CONTENT_HASH_PATTERN),
  requiresBackup: z.literal(true),
});
export type CardSnapshotRestoreBackupPlan = z.infer<typeof CardSnapshotRestoreBackupPlanSchema>;

export const CardSnapshotRestorePlanSchema = z.strictObject({
  targetManifestHash: z.string().regex(CONTENT_HASH_PATTERN),
  entries: z.array(CardSnapshotEntrySchema),
  backup: CardSnapshotRestoreBackupPlanSchema,
  overwriteCount: z.number().int().nonnegative(),
  missingEntryPaths: z.array(z.string().min(1)),
});
export type CardSnapshotRestorePlan = z.infer<typeof CardSnapshotRestorePlanSchema>;

export const CARD_SNAPSHOT_ARCHIVE_ROOT = "snapshots/cards";

export interface CardSnapshotHasher {
  (relativePath: string, content: string): string;
}

export function validateCardSnapshotRelativePath(relativePath: string): boolean {
  if (relativePath.includes("\\") || relativePath.includes("\0")) {
    return false;
  }
  const segments = relativePath.split("/");
  if (segments.length < 2 || segments.some((segment) =>
    segment.length === 0 || segment === "." || segment === "..")) {
    return false;
  }
  const category = segments[0];
  if (!(CARD_SNAPSHOT_FOLDERS as readonly string[]).includes(category)) {
    return false;
  }
  return relativePath.endsWith(".json") && /^[A-Za-z0-9_.\-/]+$/.test(relativePath);
}

/** 卡片归档哈希只由相对路径与 UTF-8 内容决定，不含时间戳，保证内容相同的归档可去重。 */
export function computeCardManifestHash(
  entries: readonly CardSnapshotEntry[],
): string {
  const canonical = entries
    .map((entry) => `${entry.relativePath}\0${entry.contentHash}`)
    .sort()
    .join("\n");
  return hashUtf8Text(canonical);
}

export function planCardSnapshotArchive(
  cardFiles: Readonly<Record<string, string>>,
  hasher: CardSnapshotHasher,
  archives: readonly Pick<CardSnapshotArchivePlan, "manifestHash">[] = [],
): CardSnapshotArchivePlan {
  const entries: CardSnapshotEntry[] = [];
  for (const relativePath of Object.keys(cardFiles).sort()) {
    if (!validateCardSnapshotRelativePath(relativePath)) {
      throw new Error(`卡片快照路径不在归档白名单内：${relativePath}`);
    }
    const content = cardFiles[relativePath];
    const contentHash = hasher(relativePath, content);
    if (!CONTENT_HASH_PATTERN.test(contentHash)) {
      throw new Error(`卡片内容哈希须为小写十六进制摘要：${relativePath}`);
    }
    entries.push({
      relativePath,
      contentHash,
      category: relativePath.split("/")[0] as CardSnapshotEntry["category"],
    });
  }
  const manifestHash = computeCardManifestHash(entries);
  return CardSnapshotArchivePlanSchema.parse({
    manifestHash,
    archiveRelativePath: `${CARD_SNAPSHOT_ARCHIVE_ROOT}/${manifestHash}.zst`,
    fileCount: entries.length,
    entries,
    deduplicated: archives.some((archive) => archive.manifestHash === manifestHash),
  });
}

export interface CardSnapshotRestoreInput {
  readonly archives: readonly CardSnapshotArchivePlan[];
  readonly targetManifestHash: string;
  readonly currentCardPaths: readonly string[];
  readonly currentCardEntries: readonly CardSnapshotEntry[];
}

/** 恢复计划只描述将发生的归档与覆盖，绝不自动写盘；回退前留档始终强制存在。 */
export function planCardSnapshotRestore(
  input: CardSnapshotRestoreInput,
): CardSnapshotRestorePlan {
  const normalizedHash = input.targetManifestHash.trim().toLowerCase();
  const target = input.archives.find((archive) => archive.manifestHash === normalizedHash);
  if (target === undefined) {
    throw new Error(`未找到卡片快照归档清单：${normalizedHash}`);
  }
  const backupHash = computeCardManifestHash(input.currentCardEntries);
  const currentSet = new Set(input.currentCardPaths);
  const missingEntryPaths = target.entries
    .filter((entry) => currentSet.has(entry.relativePath) === false)
    .map((entry) => entry.relativePath);
  return CardSnapshotRestorePlanSchema.parse({
    targetManifestHash: target.manifestHash,
    entries: [...target.entries],
    backup: {
      backupRelativePath: `${CARD_SNAPSHOT_ARCHIVE_ROOT}/${backupHash}.zst`,
      sourceManifestHash: target.manifestHash,
      requiresBackup: true,
    },
    overwriteCount: target.entries.filter((entry) => currentSet.has(entry.relativePath)).length,
    missingEntryPaths,
  });
}

/** 纯 UTF-8 FNV-1a 64 位摘要；纯领域层不引入 node:crypto，真实落盘哈希由主进程计算。 */
export function hashUtf8Text(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let high = 0xcbf29ce4;
  let low = 0x84222325;
  for (const byte of bytes) {
    const mixedLow = (low ^ byte) >>> 0;
    const productLow = Math.imul(mixedLow, 0x0193d941) >>> 0;
    const carry = Math.floor((mixedLow * 0x0193d941) / 0x100000000);
    const productHigh = (Math.imul(high, 0x0193d941) + carry) >>> 0;
    high = productHigh;
    low = productLow;
  }
  return `${high.toString(16).padStart(8, "0")}${low.toString(16).padStart(8, "0")}${hashLengthTag(bytes.length)}`;
}

function hashLengthTag(length: number): string {
  const lengthHigh = Math.floor(length / 0x100000000) >>> 0;
  const lengthLow = length >>> 0;
  return `${lengthHigh.toString(16).padStart(8, "0")}${lengthLow.toString(16).padStart(8, "0")}`;
}
