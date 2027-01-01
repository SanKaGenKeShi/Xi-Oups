import { describe, expect, it } from "vitest";
import { describeBookScanMode } from "./ReviewPanel";
import { scanBookConsistency } from "../../core/consistency/book-scan";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";
const DEATH_EVENT = "01900000-0000-7000-8000-000000000501";

describe("F7.6 审稿面板全书扫描入口", () => {
  it("为 light/full 两种模式提供稳定中文文案", () => {
    expect(describeBookScanMode("light")).toBe("实时轻量扫描");
    expect(describeBookScanMode("full")).toBe("全书批量扫描");
  });

  it("两种模式共享同一份中文 2 字人名与跨场景状态汇总输入", () => {
    const bundle = {
      nodes: [
        { sceneId: SCENE_ONE, levelKind: "scene" as const, displayTitle: "第一场·茶馆", narrativeOrder: 1, sceneFileRelativePath: "scenes/0001-茶馆.md" },
        { sceneId: SCENE_TWO, levelKind: "scene" as const, displayTitle: "第二场·旧宅", narrativeOrder: 2, sceneFileRelativePath: "scenes/0002-旧宅.md" },
      ],
      scenes: [
        { sceneId: SCENE_ONE, narrativeOrder: 1, viewpointCharacterId: SHEN_YAN, text: "沈砚端起茶杯。" },
        { sceneId: SCENE_TWO, narrativeOrder: 2, viewpointCharacterId: SHEN_YAN, text: "沈砚推门走进旧宅。" },
      ],
      cards: {
        characters: [{ characterId: SHEN_YAN, canonicalName: "沈砚", aliases: [] }],
        stateEvents: [
          { eventId: DEATH_EVENT, characterId: SHEN_YAN, narrativeOrder: 1, kind: "death" as const, summary: "沈砚身故", learnedSubjects: [] },
        ],
        possessionEvents: [],
        viewpointMentions: [],
        knowledgeMentions: [],
        foreshadows: [],
      },
      currentNarrativeOrder: 2,
      maxUnresolvedNarrativePositions: 5,
    };

    const light = scanBookConsistency(bundle, { mode: "light" });
    const full = scanBookConsistency(bundle, { mode: "full" });
    expect(light.progress.mode).toBe("light");
    expect(full.progress.mode).toBe("full");
    expect(light.issues.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(true);
    expect(full.issues.some((issue) => issue.ruleId === "f7.1.deceased-appearance")).toBe(true);
  });
});
