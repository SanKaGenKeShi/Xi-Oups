import { z } from "zod";

const StableIdSchema = z.uuidv7();
const NonEmptyTextSchema = z.string().trim().min(1);
const IsoDateTimeSchema = z.iso.datetime();

export const TrashEntityTypeSchema = z.enum([
  "scene-file",
  "structure-node",
  "scene-card",
  "character-card",
  "setting-card",
  "outline-document",
]);
export type TrashEntityType = z.infer<typeof TrashEntityTypeSchema>;

export const ReferenceImpactKindSchema = z.enum([
  "structure-node",
  "scene-card",
  "character-card",
  "foreshadow-entry",
  "plot-line",
  "manuscript-file",
]);
export type ReferenceImpactKind = z.infer<typeof ReferenceImpactKindSchema>;

export const ReferenceImpactItemSchema = z.object({
  impactId: StableIdSchema,
  kind: ReferenceImpactKindSchema,
  referencingId: StableIdSchema,
  displayName: NonEmptyTextSchema,
  referencePath: z.string().nullable().prefault(null),
  reason: z.string().prefault(""),
});
export type ReferenceImpactItem = z.infer<typeof ReferenceImpactItemSchema>;

/** retentionDays 为软删除后的保留天数，0 表示立即到期。 */
export const TrashEntrySchema = z.object({
  entryId: StableIdSchema,
  entityId: StableIdSchema,
  entityType: TrashEntityTypeSchema,
  originalRelativePath: z.string().min(1),
  deletedAt: IsoDateTimeSchema,
  retentionDays: z.number().int().nonnegative(),
  displayName: NonEmptyTextSchema,
  impactItems: z.array(ReferenceImpactItemSchema).prefault([]),
});
export type TrashEntry = z.infer<typeof TrashEntrySchema>;

export type RestoreConflictKind =
  | "path_occupied"
  | "entity_id_occupied"
  | "sibling_name_collision";

export interface RestoreConflict {
  kind: RestoreConflictKind;
  conflictingPath: string;
  reason: string;
}

export interface OccupiedPathInfo {
  relativePath: string;
  entityId?: string;
}

export interface RestoreEvaluation {
  canRestore: boolean;
  targetPath: string;
  conflicts: RestoreConflict[];
}

export function normalizeRelativePath(relativePath: string): string {
  return relativePath.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
}

export function parentDirectoryOf(relativePath: string): string {
  const normalized = normalizeRelativePath(relativePath);
  const lastSeparator = normalized.lastIndexOf("/");
  return lastSeparator < 0 ? "" : normalized.slice(0, lastSeparator);
}

export function baseNameOf(relativePath: string): string {
  const normalized = normalizeRelativePath(relativePath);
  const lastSeparator = normalized.lastIndexOf("/");
  return lastSeparator < 0 ? normalized : normalized.slice(lastSeparator + 1);
}

export function joinRelativePath(directory: string, baseName: string): string {
  const normalizedDirectory = normalizeRelativePath(directory);
  const normalizedBaseName = normalizeRelativePath(baseName);
  return normalizedDirectory === ""
    ? normalizedBaseName
    : `${normalizedDirectory}/${normalizedBaseName}`;
}

/** 同名冲突时保留扩展名，在基名后追加「 (还原 N)」以生成可落盘的唯一路径。 */
export function buildNonCollidingRestorePath(
  targetPath: string,
  occupiedPaths: readonly string[],
): string {
  const occupiedSet = new Set(occupiedPaths.map(normalizeRelativePath));
  const normalizedTarget = normalizeRelativePath(targetPath);
  if (!occupiedSet.has(normalizedTarget)) {
    return normalizedTarget;
  }

  const directory = parentDirectoryOf(normalizedTarget);
  const baseName = baseNameOf(normalizedTarget);
  const lastDot = baseName.lastIndexOf(".");
  const stem = lastDot > 0 ? baseName.slice(0, lastDot) : baseName;
  const extension = lastDot > 0 ? baseName.slice(lastDot) : "";

  for (let suffix = 1; ; suffix += 1) {
    const candidate = joinRelativePath(directory, `${stem} (还原 ${suffix})${extension}`);
    if (!occupiedSet.has(candidate)) {
      return candidate;
    }
  }
}

export function evaluateRestoreConflict(
  entry: TrashEntry,
  occupiedPaths: readonly string[] | readonly OccupiedPathInfo[],
): RestoreEvaluation {
  const normalizedTarget = normalizeRelativePath(entry.originalRelativePath);
  const conflicts: RestoreConflict[] = [];

  for (const item of occupiedPaths) {
    const occupiedPath = normalizeRelativePath(
      typeof item === "string" ? item : item.relativePath,
    );
    if (occupiedPath !== normalizedTarget) {
      continue;
    }
    const sameEntity =
      typeof item !== "string" &&
      item.entityId !== undefined &&
      item.entityId === entry.entityId;
    if (!sameEntity) {
      conflicts.push({
        kind: "path_occupied",
        conflictingPath: occupiedPath,
        reason: "原路径已被其他条目占用",
      });
    }
  }

  for (const item of occupiedPaths) {
    if (typeof item === "string" || item.entityId !== entry.entityId) {
      continue;
    }
    conflicts.push({
      kind: "entity_id_occupied",
      conflictingPath: normalizeRelativePath(item.relativePath),
      reason: "同一稳定 ID 仍存在于项目目录中",
    });
  }

  // 同一目录内基名相同、后缀不同的条目仍会造成用户可见的命名混淆。
  const targetBaseName = baseNameOf(normalizedTarget);
  const targetDirectory = parentDirectoryOf(normalizedTarget);
  for (const item of occupiedPaths) {
    const occupiedPath = normalizeRelativePath(
      typeof item === "string" ? item : item.relativePath,
    );
    if (occupiedPath === normalizedTarget) {
      continue;
    }
    if (
      parentDirectoryOf(occupiedPath) === targetDirectory &&
      baseNameOf(occupiedPath) === targetBaseName
    ) {
      conflicts.push({
        kind: "sibling_name_collision",
        conflictingPath: occupiedPath,
        reason: "同目录下存在同名条目",
      });
    }
  }

  return {
    canRestore: conflicts.length === 0,
    targetPath: normalizedTarget,
    conflicts,
  };
}

/** 以完整 24 小时为一个保留日，避免时区与夏令时造成判定漂移。 */
export function isTrashEntryExpired(
  entry: TrashEntry,
  evaluatedAt: Date,
): boolean {
  const deletedAtMs = Date.parse(entry.deletedAt);
  const elapsedDays = Math.floor(
    (evaluatedAt.getTime() - deletedAtMs) / (24 * 60 * 60 * 1000),
  );
  return elapsedDays >= entry.retentionDays;
}

export function listExpiredTrashEntries(
  entries: readonly TrashEntry[],
  evaluatedAt: Date,
): TrashEntry[] {
  return entries.filter((entry) => isTrashEntryExpired(entry, evaluatedAt));
}
