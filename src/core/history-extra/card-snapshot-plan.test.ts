import { describe, expect, it } from "vitest";
import {
  CARD_SNAPSHOT_ARCHIVE_ROOT,
  computeCardManifestHash,
  hashUtf8Text,
  planCardSnapshotArchive,
  planCardSnapshotRestore,
  validateCardSnapshotRelativePath,
  type CardSnapshotEntry,
} from "./card-snapshot-plan";

function fakeHasher(_relativePath: string, content: string): string {
  return hashUtf8Text(content);
}

function makeEntry(relativePath: string, contentHash: string): CardSnapshotEntry {
  return {
    relativePath,
    contentHash,
    category: relativePath.split("/")[0] as CardSnapshotEntry["category"],
  };
}

describe("卡片与大纲快照归档计划", () => {
  it("只接受白名单目录内的 JSON 路径", () => {
    expect(validateCardSnapshotRelativePath("characters/hero.json")).toBe(true);
    expect(validateCardSnapshotRelativePath("outline/acts/act-1.json")).toBe(true);
    expect(validateCardSnapshotRelativePath("annotations/notes.json")).toBe(true);
    expect(validateCardSnapshotRelativePath("relation_events/events.json")).toBe(true);
    expect(validateCardSnapshotRelativePath("settings/world-rules.json")).toBe(true);
    expect(validateCardSnapshotRelativePath("scenes/chapter-1.md")).toBe(false);
    expect(validateCardSnapshotRelativePath("characters/../scenes/secret.json")).toBe(false);
    expect(validateCardSnapshotRelativePath("characters\\hero.json")).toBe(false);
    expect(validateCardSnapshotRelativePath("characters/hero.txt")).toBe(false);
  });

  it("相同卡片内容得到相同清单哈希与归档路径，并按归档列表标记去重", () => {
    const cardFiles = {
      "characters/hero.json": '{"name":"林岚"}',
      "outline/act-1.json": '{"title":"第一幕"}',
    };
    const first = planCardSnapshotArchive(cardFiles, fakeHasher);
    const second = planCardSnapshotArchive(cardFiles, fakeHasher, [first]);
    expect(first.entries).toHaveLength(2);
    expect(first.fileCount).toBe(2);
    expect(first.archiveRelativePath).toBe(`${CARD_SNAPSHOT_ARCHIVE_ROOT}/${first.manifestHash}.zst`);
    expect(second.manifestHash).toBe(first.manifestHash);
    expect(second.deduplicated).toBe(true);
    expect(first.deduplicated).toBe(false);
  });

  it("内容变化产生不同清单哈希，条目顺序不影响哈希", () => {
    const first = planCardSnapshotArchive({
      "characters/hero.json": '{"name":"林岚"}',
      "outline/act-1.json": '{"title":"第一幕"}',
    }, fakeHasher);
    const changed = planCardSnapshotArchive({
      "characters/hero.json": '{"name":"沈舟"}',
      "outline/act-1.json": '{"title":"第一幕"}',
    }, fakeHasher);
    expect(changed.manifestHash).not.toBe(first.manifestHash);
    expect(computeCardManifestHash([...first.entries].reverse())).toBe(first.manifestHash);
  });

  it("拒绝正文路径与非法内容哈希", () => {
    expect(() => planCardSnapshotArchive({ "scenes/chapter-1.md": "正文" }, fakeHasher))
      .toThrow("卡片快照路径不在归档白名单内");
    expect(() => planCardSnapshotArchive(
      { "characters/hero.json": "{}" },
      () => "BAD_HASH",
    )).toThrow("卡片内容哈希须为小写十六进制摘要");
  });

  it("恢复计划始终包含回退前留档，并统计覆盖与新增条目", () => {
    const archive = planCardSnapshotArchive({
      "characters/hero.json": '{"name":"林岚"}',
      "outline/act-1.json": '{"title":"第一幕"}',
    }, fakeHasher);
    const currentEntries = [makeEntry("characters/hero.json", fakeHasher("characters/hero.json", '{"name":"沈舟"}'))];
    const plan = planCardSnapshotRestore({
      archives: [archive],
      targetManifestHash: archive.manifestHash.toUpperCase(),
      currentCardPaths: currentEntries.map((entry) => entry.relativePath),
      currentCardEntries: currentEntries,
    });
    expect(plan.targetManifestHash).toBe(archive.manifestHash);
    expect(plan.backup.requiresBackup).toBe(true);
    expect(plan.backup.backupRelativePath).toContain(CARD_SNAPSHOT_ARCHIVE_ROOT);
    expect(plan.backup.sourceManifestHash).toBe(archive.manifestHash);
    expect(plan.overwriteCount).toBe(1);
    expect(plan.missingEntryPaths).toEqual(["outline/act-1.json"]);
    expect(plan.entries).toEqual(archive.entries);
  });

  it("未知清单哈希拒绝生成恢复计划", () => {
    const archive = planCardSnapshotArchive({ "characters/hero.json": "{}" }, fakeHasher);
    expect(() => planCardSnapshotRestore({
      archives: [archive],
      targetManifestHash: "0".repeat(64),
      currentCardPaths: [],
      currentCardEntries: [],
    })).toThrow("未找到卡片快照归档清单");
  });
});
