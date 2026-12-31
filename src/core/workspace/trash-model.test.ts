import { describe, expect, it } from "vitest";
import {
  buildNonCollidingRestorePath,
  evaluateRestoreConflict,
  isTrashEntryExpired,
  listExpiredTrashEntries,
  normalizeRelativePath,
  TrashEntrySchema,
} from "./trash-model";
import type { OccupiedPathInfo, TrashEntry } from "./trash-model";

const ENTRY_ID = "01900000-0000-7000-8000-000000000071";
const ENTITY_ID = "01900000-0000-7000-8000-000000000072";
const OTHER_ENTITY_ID = "01900000-0000-7000-8000-000000000073";
const REFERENCE_ID = "01900000-0000-7000-8000-000000000074";

function createTrashEntry(overrides: Partial<TrashEntry> = {}): TrashEntry {
  return TrashEntrySchema.parse({
    entryId: ENTRY_ID,
    entityId: ENTITY_ID,
    entityType: "scene-file",
    originalRelativePath: "scenes/第一卷/沈砚叩门.md",
    deletedAt: "2027-01-01T08:00:00.000Z",
    retentionDays: 30,
    displayName: "沈砚叩门",
    impactItems: [
      {
        impactId: REFERENCE_ID,
        kind: "scene-card",
        referencingId: ENTITY_ID,
        displayName: "沈砚叩门场景卡",
        referencePath: "outline/cards/沈砚叩门.json",
        reason: "场景卡指向该正文文件",
      },
    ],
    ...overrides,
  });
}

describe("TrashEntrySchema", () => {
  it("接受中文路径、删除时间、保留期与引用影响清单", () => {
    const entry = createTrashEntry();
    expect(entry.originalRelativePath).toBe("scenes/第一卷/沈砚叩门.md");
    expect(entry.impactItems).toHaveLength(1);
    expect(entry.retentionDays).toBe(30);
  });

  it("拒绝非法保留期与空路径", () => {
    expect(TrashEntrySchema.safeParse({ ...createTrashEntry(), retentionDays: -1 }).success).toBe(
      false,
    );
    expect(
      TrashEntrySchema.safeParse({ ...createTrashEntry(), originalRelativePath: "" }).success,
    ).toBe(false);
  });
});

describe("evaluateRestoreConflict", () => {
  it("原位置空闲时允许还原", () => {
    const result = evaluateRestoreConflict(createTrashEntry(), [
      "scenes/第一卷/灯下对质.md",
    ]);
    expect(result.canRestore).toBe(true);
    expect(result.conflicts).toEqual([]);
    expect(result.targetPath).toBe("scenes/第一卷/沈砚叩门.md");
  });

  it("中文路径同名被占用时报告冲突并生成不冲突的还原路径", () => {
    const occupied = ["scenes/第一卷/沈砚叩门.md"];
    const evaluation = evaluateRestoreConflict(createTrashEntry(), occupied);
    expect(evaluation.canRestore).toBe(false);
    expect(evaluation.conflicts.map((conflict) => conflict.kind)).toEqual(["path_occupied"]);

    const candidate = buildNonCollidingRestorePath(evaluation.targetPath, occupied);
    expect(candidate).toBe("scenes/第一卷/沈砚叩门 (还原 1).md");
    expect(
      evaluateRestoreConflict(createTrashEntry({ originalRelativePath: candidate }), occupied)
        .canRestore,
    ).toBe(true);
  });

  it("同目录同名不同后缀与稳定 ID 占用均被识别", () => {
    const occupied: OccupiedPathInfo[] = [
      { relativePath: "scenes/第一卷/沈砚叩门.fountain", entityId: OTHER_ENTITY_ID },
      { relativePath: "scenes/第一卷/别处.md", entityId: ENTITY_ID },
    ];
    const evaluation = evaluateRestoreConflict(createTrashEntry(), occupied);
    expect(evaluation.conflicts.map((conflict) => conflict.kind)).toEqual([
      "entity_id_occupied",
    ]);

    const differentEntity: OccupiedPathInfo[] = [
      { relativePath: "scenes\\第一卷\\沈砚叩门.fountain", entityId: OTHER_ENTITY_ID },
    ];
    expect(evaluateRestoreConflict(createTrashEntry(), differentEntity).conflicts).toEqual([]);
  });

  it("Windows 反斜杠路径规范化后比较", () => {
    const entry = createTrashEntry({ originalRelativePath: "scenes\\第一卷\\沈砚叩门.md" });
    expect(normalizeRelativePath(entry.originalRelativePath)).toBe("scenes/第一卷/沈砚叩门.md");
    expect(
      evaluateRestoreConflict(entry, ["scenes/第一卷/沈砚叩门.md"]).conflicts[0].kind,
    ).toBe("path_occupied");
  });
});

describe("isTrashEntryExpired", () => {
  it("达到保留期后判定过期，未满则未过期", () => {
    const entry = createTrashEntry();
    expect(isTrashEntryExpired(entry, new Date("2027-01-31T08:00:00.000Z"))).toBe(true);
    expect(isTrashEntryExpired(entry, new Date("2027-01-31T07:59:59.000Z"))).toBe(false);

    const expiredEntries = listExpiredTrashEntries(
      [entry, createTrashEntry({ entryId: "01900000-0000-7000-8000-000000000075", retentionDays: 60 })],
      new Date("2027-01-31T08:00:00.000Z"),
    );
    expect(expiredEntries.map((item) => item.entryId)).toEqual([ENTRY_ID]);
  });
});
