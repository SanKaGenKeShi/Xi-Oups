import { describe, expect, it } from "vitest";
import { deriveKnowledgeMentions } from "./knowledge-mentions";
import { buildReviewIssueSummary } from "./review-inputs";

const SHEN_YAN = "01900000-0000-7000-8000-000000000101";
const LIN_WAN = "01900000-0000-7000-8000-000000000102";
const SCENE_ONE = "01900000-0000-7000-8000-000000000201";
const SCENE_TWO = "01900000-0000-7000-8000-000000000202";
const LEARN_EVENT = "01900000-0000-7000-8000-000000000501";

describe("F7.2 知识边界真实输入推导", () => {
  it("按角色知识事件推导 2 字中文人名「沈砚」与「密库」在得知前后的知情状态", () => {
    const report = deriveKnowledgeMentions({
      characters: [
        { characterId: SHEN_YAN, canonicalName: "沈砚", aliases: ["沈先生"] },
        { characterId: LIN_WAN, canonicalName: "林晚", aliases: [] },
      ],
      catalog: [
        { subjectId: "密库", subjectKind: "location", surfaceForms: ["密库"] },
        { subjectId: "evt-vault", subjectKind: "event", surfaceForms: ["灭门案"] },
      ],
      scenes: [
        {
          sceneId: SCENE_ONE,
          narrativeOrder: 1,
          viewpointCharacterId: SHEN_YAN,
          text: "沈砚想起密库与林晚，尚未听闻灭门案。",
        },
        {
          sceneId: SCENE_TWO,
          narrativeOrder: 2,
          viewpointCharacterId: SHEN_YAN,
          text: "沈砚终于得知密库与灭门案。",
        },
      ],
      stateEvents: [
        {
          eventId: LEARN_EVENT,
          characterId: SHEN_YAN,
          narrativeOrder: 2,
          kind: "knowledge",
          summary: "沈砚得知密库位置",
          learnedSubjects: [{ subjectKind: "location", subjectId: "密库" }],
        },
      ],
    });

    const earlyUnknown = report.knowledgeMentions.filter(
      (mention) => mention.sceneId === SCENE_ONE,
    );
    expect(earlyUnknown.some((mention) => mention.subjectId === "密库" && mention.subjectKind === "location")).toBe(true);
    expect(earlyUnknown.some((mention) => mention.subjectId === "evt-vault")).toBe(true);
    expect(earlyUnknown.some((mention) => mention.subjectId === "char-lin-wan" || mention.surfaceForm === "林晚")).toBe(true);
    expect(earlyUnknown.some((mention) => mention.subjectId === SHEN_YAN)).toBe(false);

    const lateUnknown = report.knowledgeMentions.filter(
      (mention) => mention.sceneId === SCENE_TWO,
    );
    expect(lateUnknown.some((mention) => mention.subjectId === "密库")).toBe(false);
    expect(lateUnknown.some((mention) => mention.subjectId === "evt-vault")).toBe(true);
    expect(report.acquisitionTimeline).toHaveLength(1);
    expect(report.observations.some((entry) => entry.isKnown && entry.subjectId === "密库")).toBe(true);
  });

  it("推导结果可直接作为 review-inputs.ts 的 knowledgeMentions 消费并触发 F7.2 问题", () => {
    const derived = deriveKnowledgeMentions({
      characters: [{ characterId: SHEN_YAN, canonicalName: "沈砚", aliases: [] }],
      catalog: [{ subjectId: "密库", subjectKind: "location", surfaceForms: ["密库"] }],
      scenes: [
        {
          sceneId: SCENE_ONE,
          narrativeOrder: 1,
          viewpointCharacterId: SHEN_YAN,
          text: "沈砚推开了密库的门。",
        },
      ],
      stateEvents: [],
    });

    const summary = buildReviewIssueSummary({
      nodes: [
        { sceneId: SCENE_ONE, levelKind: "scene", displayTitle: "第一场", narrativeOrder: 1, sceneFileRelativePath: "scenes/0001-第一场.md" },
      ],
      scenes: [
        { sceneId: SCENE_ONE, narrativeOrder: 1, viewpointCharacterId: SHEN_YAN, text: "沈砚推开了密库的门。" },
      ],
      cards: {
        characters: [{ characterId: SHEN_YAN, canonicalName: "沈砚", aliases: [] }],
        stateEvents: [],
        possessionEvents: [],
        viewpointMentions: [],
        knowledgeMentions: derived.knowledgeMentions,
        foreshadows: [],
      },
      currentNarrativeOrder: 1,
      maxUnresolvedNarrativePositions: 3,
    });
    expect(
      summary.issues.some(
        (issue) =>
          issue.ruleId === "f7.2.knowledge-boundary" &&
          issue.evidence.subjectId === "密库",
      ),
    ).toBe(true);
  });
});
