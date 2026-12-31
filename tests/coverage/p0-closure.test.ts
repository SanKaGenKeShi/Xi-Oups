import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CharacterCardSchema } from "../../src/core/character/character-card";
import type { StateEvent } from "../../src/core/character/state-event-stream";
import {
  buildReviewIssueSummary,
  reviewIssueCounts,
  type ReviewBundleInput,
} from "../../src/core/consistency/review-inputs";
import { exportStoryboardCsv, exportToFountain } from "../../src/core/export";
import { assertValidFormatPreset } from "../../src/core/manuscript/format-preset";
import { planFinalizationSnapshot, type ExistingSnapshot } from "../../src/core/workspace/finalization-policy";
import {
  buildNonCollidingRestorePath,
  evaluateRestoreConflict,
  type TrashEntry,
} from "../../src/core/workspace/trash-model";
import {
  buildMentionLookup,
  createMentionEntriesFromCardBundle,
  createMentionRegex,
  findMentionsInRanges,
} from "../../src/features/editor-infra/mention-decoration";
import { TWO_CHAR_PERSON_NAMES } from "../fixtures/chinese-manuscript";

const SHEN_YAN_ID = "01a2cd6d-c34b-713a-9c99-91d9b280666b";
const LIN_QING_ID = "01a2cd6d-c350-73ac-a7c6-bf54c1590317";
const SCENE_ONE_ID = "01a2cd6d-c350-73ac-a7c6-c0c64e182d05";
const SCENE_TWO_ID = "01a2cd6d-c350-73ac-a7c6-c70d7f7e6313";
const SCENE_THREE_ID = "01a2cd6d-c350-73ac-a7c6-ca5ed15000a2";
const SNAPSHOT_ID = "01a2cd6d-c350-73ac-a7c6-cfd4f961573d";
const TRASH_ENTRY_ID = "01a2cd6d-c350-73ac-a7c6-d16f846b4304";
const TRASH_ENTITY_ID = "01a2cd6d-c350-73ac-a7c6-d71da28ed1d2";
const FORESHADOW_ID = "01a2cd6d-c350-73ac-a7c6-d848e2c6a2cf";
const STATE_EVENT_ID = "01a2cd6d-c350-73ac-a7c6-ddb4c0687572";

const projectRoot = resolve(import.meta.dirname, "../..");

function loadPreset(presetId: string) {
  const presetPath = resolve(projectRoot, "presets", "formats", `${presetId}.json`);
  return assertValidFormatPreset(JSON.parse(readFileSync(presetPath, "utf8")));
}

function makeShenYanCard() {
  return CharacterCardSchema.parse({
    id: SHEN_YAN_ID,
    version: 1,
    canonicalName: TWO_CHAR_PERSON_NAMES[0],
    displayName: "沈砚",
    identityLayer: { importance: "protagonist", occupation: "夜巡司主事" },
    aliasTable: [
      {
        id: STATE_EVENT_ID,
        text: "沈大人",
        type: "title",
        usagePeriod: {},
        userScope: {},
        tone: "敬称",
      },
    ],
    voiceSampleLibrary: {
      positiveSamples: [
        { id: STATE_EVENT_ID, text: "灯还亮着", isPositiveExample: true },
        { id: STATE_EVENT_ID, text: "把门带上", isPositiveExample: true },
        { id: STATE_EVENT_ID, text: "看清碑文", isPositiveExample: true },
      ],
      negativeSamples: [],
    },
  });
}

function makeShenYanStateEvents(): StateEvent[] {
  return [
    {
      id: STATE_EVENT_ID,
      type: "injury",
      targetCharacterId: SHEN_YAN_ID,
      narrativeOrder: 3,
      payload: {
        kind: "injury",
        state: { severity: "minor", description: "右腕划伤", bodyParts: ["右手"] },
      },
    },
    {
      id: TRASH_ENTITY_ID,
      type: "location",
      targetCharacterId: SHEN_YAN_ID,
      narrativeOrder: 4,
      payload: { kind: "location", locationId: null, locationName: "第一卷/第三章·夜雨" },
    },
  ];
}

describe("P0 闭环 1：角色卡别名与即时状态摘要贯通正文提及", () => {
  it("2 字人名「沈砚」、别名与即时状态摘要在同一段正文中解析到同一稳定 ID", () => {
    const entries = createMentionEntriesFromCardBundle(
      {
        characterCards: [makeShenYanCard()],
        stateEvents: makeShenYanStateEvents(),
      },
      { narrativeOrder: 4 },
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].displayName).toBe("沈砚");
    expect(entries[0].aliases).toEqual(["沈大人"]);
    expect(entries[0].effectiveStateSummary).toBe("伤情：minor；位置：第一卷/第三章·夜雨");

    const lookup = buildMentionLookup(entries);
    const regex = createMentionRegex(lookup.keys());
    expect(regex).not.toBeNull();
    if (regex === null) return;

    const documentText = "沈砚抬手，沈大人把灯放在桌上，沈研站在门边。";
    const mentions = findMentionsInRanges(
      documentText,
      [{ from: 0, to: documentText.length }],
      lookup,
      regex,
    );
    expect(mentions.map((mention) => mention.text)).toEqual(["沈砚", "沈大人"]);
    expect(mentions.every((mention) => mention.mention.targetEntityId === SHEN_YAN_ID)).toBe(true);
    expect(mentions[0].mention.effectiveStateSummary).toContain("伤情：minor");
    expect(documentText).toContain("沈研");
  });
});

describe("P0 闭环 2：审稿汇总覆盖死亡出场、知识边界、伏笔超期与形近误写", () => {
  function makeReviewBundle(): ReviewBundleInput {
    return {
      nodes: [
        {
          sceneId: SCENE_ONE_ID,
          levelKind: "scene",
          displayTitle: "第三章·夜雨",
          narrativeOrder: 1,
          sceneFileRelativePath: "第一卷/第三章·夜雨.md",
        },
        {
          sceneId: SCENE_TWO_ID,
          levelKind: "scene",
          displayTitle: "第四章·碑文",
          narrativeOrder: 2,
          sceneFileRelativePath: "第一卷/第四章·碑文.md",
        },
        {
          sceneId: SCENE_THREE_ID,
          levelKind: "scene",
          displayTitle: "第五章·余烬",
          narrativeOrder: 3,
          sceneFileRelativePath: "第一卷/第五章·余烬.md",
        },
      ],
      scenes: [
        {
          sceneId: SCENE_ONE_ID,
          narrativeOrder: 1,
          viewpointCharacterId: SHEN_YAN_ID,
          text: "沈砚把茶杯推到桌沿。林清在门边站了片刻。",
        },
        {
          sceneId: SCENE_TWO_ID,
          narrativeOrder: 2,
          viewpointCharacterId: LIN_QING_ID,
          text: "沈研翻开密函，林清望着窗外的雨。",
        },
        {
          sceneId: SCENE_THREE_ID,
          narrativeOrder: 3,
          viewpointCharacterId: LIN_QING_ID,
          text: "沈砚在灯下抬眼，林清听见夜雨声。",
        },
      ],
      cards: {
        characters: [
          { characterId: SHEN_YAN_ID, canonicalName: "沈砚", aliases: ["沈大人"] },
          { characterId: LIN_QING_ID, canonicalName: "林清", aliases: [] },
        ],
        stateEvents: [
          {
            eventId: STATE_EVENT_ID,
            characterId: SHEN_YAN_ID,
            narrativeOrder: 2,
            kind: "death",
            summary: "沈砚身故",
            learnedSubjects: [],
          },
        ],
        possessionEvents: [],
        viewpointMentions: [],
        knowledgeMentions: [
          {
            mentionId: "knowledge-1",
            sceneId: SCENE_TWO_ID,
            narrativeOrder: 2,
            viewpointCharacterId: LIN_QING_ID,
            subjectKind: "location",
            subjectId: "密库",
            surfaceForm: "密库",
          },
        ],
        foreshadows: [
          {
            foreshadowId: FORESHADOW_ID,
            description: "青瓷杯的裂纹",
            plantedAt: {
              sceneId: SCENE_ONE_ID,
              nodeId: null,
              narrativeOrder: 1,
              description: "茶杯",
            },
            expectedRecoveryAt: null,
            actualRecoveryAt: null,
            recoveryDescription: "",
            recoverySubjectIds: [],
            contradictionSubjectIds: [],
            status: "planted",
          },
        ],
      },
      currentNarrativeOrder: 8,
      maxUnresolvedNarrativePositions: 3,
    };
  }

  it("四类问题同时进入按严重级别分组的汇总与计数", () => {
    const summary = buildReviewIssueSummary(makeReviewBundle());
    const counts = reviewIssueCounts(summary);
    const ruleIds = new Set(summary.issues.map((issue) => issue.ruleId));

    expect(ruleIds.has("f7.1.deceased-appearance")).toBe(true);
    expect(ruleIds.has("f7.2.knowledge-boundary")).toBe(true);
    expect(ruleIds.has("f7.3.overdue-foreshadow")).toBe(true);
    expect(ruleIds.has("f7.1.name-alias-spelling")).toBe(true);

    const spellingIssue = summary.issues.find((issue) => issue.ruleId === "f7.1.name-alias-spelling");
    expect(spellingIssue?.evidence).toMatchObject({ surfaceForm: "沈研", knownName: "沈砚" });
    expect(counts.error).toBe(summary.issuesBySeverity.error.length);
    expect(counts.warning).toBe(summary.issuesBySeverity.warning.length);
    expect(counts.info).toBe(summary.issuesBySeverity.info.length);
    expect(counts.error).toBeGreaterThan(0);
    expect(counts.warning).toBeGreaterThan(0);
  });

  it("「有意如此」抑制键只放过对应问题实例，保留其余问题与可追溯键", () => {
    const baseline = buildReviewIssueSummary(makeReviewBundle());
    const spellingIssue = baseline.issues.find((issue) => issue.ruleId === "f7.1.name-alias-spelling");
    expect(spellingIssue).toBeDefined();
    if (spellingIssue === undefined) return;

    const suppressed = buildReviewIssueSummary(makeReviewBundle(), {
      enabled: {},
      severityOverrides: {},
      suppressedKeys: [spellingIssue.suppressionKey],
    });
    expect(suppressed.issues.some((issue) => issue.suppressionKey === spellingIssue.suppressionKey)).toBe(false);
    expect(suppressed.issues.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(true);
    expect(suppressed.suppressionKeys).toContain(spellingIssue.suppressionKey);
    expect(reviewIssueCounts(suppressed).warning).toBe(reviewIssueCounts(baseline).warning - 1);
  });
});

describe("P0 闭环 3：定稿快照幂等与中文路径同名冲突", () => {
  const transition = {
    nodeId: SCENE_ONE_ID,
    previousStatus: "revising" as const,
    nextStatus: "finalized" as const,
    contentHash: "sha256-night-rain-v1",
  };
  const existingSnapshots: ExistingSnapshot[] = [
    {
      snapshotId: SNAPSHOT_ID,
      nodeId: SCENE_ONE_ID,
      contentHash: transition.contentHash,
      label: "定稿前快照：第三章·夜雨",
      createdAt: "2026-12-31T10:00:00Z",
    },
  ];

  it("同一节点与内容哈希的定稿复用已有快照，不重复生成", () => {
    const first = planFinalizationSnapshot(transition, [], "第三章·夜雨");
    expect(first.decision).toEqual({ shouldCreateSnapshot: true, reason: "finalized", duplicateSnapshotId: null });
    expect(first.label).toBe("定稿前快照：第三章·夜雨");
    expect(first.contentHash).toBe(transition.contentHash);

    const repeated = planFinalizationSnapshot(transition, existingSnapshots, "第三章·夜雨");
    expect(repeated.decision).toEqual({
      shouldCreateSnapshot: false,
      reason: "already_snapped",
      duplicateSnapshotId: SNAPSHOT_ID,
    });

    const notFinalization = planFinalizationSnapshot(
      { ...transition, nextStatus: "revising" },
      [],
      "第三章·夜雨",
    );
    expect(notFinalization.decision.reason).toBe("not_finalization");
  });

  it("中文路径被其他实体占用时拒绝原位还原并生成带后缀的唯一路径", () => {
    const chinesePath = "第一卷/第三章·夜雨.md";
    const entry: TrashEntry = {
      entryId: TRASH_ENTRY_ID,
      entityId: TRASH_ENTITY_ID,
      entityType: "scene-file",
      originalRelativePath: chinesePath,
      deletedAt: "2026-12-31T10:00:00Z",
      retentionDays: 7,
      displayName: "第三章·夜雨",
      impactItems: [],
    };

    const free = evaluateRestoreConflict(entry, []);
    expect(free.canRestore).toBe(true);
    expect(free.targetPath).toBe(chinesePath);

    const occupied = evaluateRestoreConflict(entry, [
      { relativePath: chinesePath, entityId: LIN_QING_ID },
    ]);
    expect(occupied.canRestore).toBe(false);
    expect(occupied.conflicts.map((conflict) => conflict.kind)).toEqual(["path_occupied"]);

    const candidate = buildNonCollidingRestorePath(chinesePath, [chinesePath]);
    expect(candidate).toBe("第一卷/第三章·夜雨 (还原 1).md");
    const secondCandidate = buildNonCollidingRestorePath(chinesePath, [chinesePath, candidate]);
    expect(secondCandidate).toBe("第一卷/第三章·夜雨 (还原 2).md");

    const entityOccupied = evaluateRestoreConflict(entry, [
      { relativePath: "第一卷/第四章·碑文.md", entityId: TRASH_ENTITY_ID },
    ]);
    expect(entityOccupied.conflicts.map((conflict) => conflict.kind)).toEqual([
      "entity_id_occupied",
    ]);
    expect(
      evaluateRestoreConflict(
        { ...entry, originalRelativePath: candidate },
        [chinesePath],
      ).canRestore,
    ).toBe(true);

    // buildNonCollidingRestorePath 生成的避让名与原基名不同，按当前契约不触发同目录同名冲突。
    const restoredEntry: TrashEntry = { ...entry, originalRelativePath: candidate };
    expect(
      evaluateRestoreConflict(restoredEntry, [chinesePath]).conflicts.map(
        (conflict) => conflict.kind,
      ),
    ).toEqual([]);
  });
});

describe("P0 闭环 4：三套格式预设驱动差异化导出", () => {
  const filmPreset = loadPreset("film-screenplay");
  const stagePreset = loadPreset("stage-play");
  const storyboardPreset = loadPreset("storyboard");

  const manuscript = {
    volumes: [
      {
        volumeId: SCENE_ONE_ID,
        title: "第一卷",
        chapters: [
          {
            chapterId: SCENE_TWO_ID,
            title: "第三章·夜雨",
            scenes: [
              {
                sceneId: SCENE_ONE_ID,
                title: "夜雨",
                relativePath: "第一卷/第三章·夜雨.md",
                text: [
                  "内景 雨夜茶馆",
                  "",
                  "沈砚把茶杯推到桌沿。",
                  "",
                  "@沈砚",
                  "灯还亮着。",
                  "",
                  "切至：黑",
                ].join("\n"),
                characters: [TWO_CHAR_PERSON_NAMES[0]],
              },
            ],
          },
        ],
      },
    ],
  };

  it("10 份预设均可解析，film-screenplay / stage-play / storyboard 的模式与行元素不同", () => {
    const presetNames = [
      "commercial",
      "custom-template",
      "documentary",
      "film-screenplay",
      "interactive-narrative",
      "radio-drama",
      "short-drama",
      "stage-play",
      "storyboard",
      "tv-series",
    ];
    for (const presetName of presetNames) {
      expect(loadPreset(presetName).presetId).toBe(presetName);
    }
    expect(filmPreset.mode).toBe("screenplay");
    expect(stagePreset.mode).toBe("stage");
    expect(storyboardPreset.mode).toBe("storyboard");
    expect(filmPreset.lineElements.map((element) => element.elementId)).toContain("transition");
    expect(stagePreset.lineElements.map((element) => element.elementId)).toContain("stageDirection");
    expect(storyboardPreset.lineElements.map((element) => element.elementId)).toContain("shotNumber");
  });

  it("同一场景经 Fountain 与分镜 CSV 导出呈现预设各自的行分类与列结构", () => {
    const fountain = exportToFountain(manuscript, filmPreset, {
      title: "长夜录",
      includeToc: false,
      includeAppendix: false,
    });
    expect(fountain).toContain("Title: 长夜录");
    expect(fountain).toContain("内景 雨夜茶馆");
    expect(fountain).toContain("@沈砚");
    expect(fountain).toContain("切至：黑");

    const csv = exportStoryboardCsv(manuscript, storyboardPreset, {
      title: "长夜录",
      includeToc: false,
      includeAppendix: false,
    });
    expect(csv.split("\r\n")[0]).toContain("镜号");
    expect(csv.split("\r\n")[0]).toContain("画面内容");
    expect(csv).not.toBe(fountain);
    expect(stagePreset.exportMapping.csvColumns.map((column) => column.columnName)).toContain("台词");
  });
});
