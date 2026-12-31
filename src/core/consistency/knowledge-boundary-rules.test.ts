import { describe, expect, it } from "vitest";
import { knowledgeBoundaryRule } from "./knowledge-boundary-rules";
import { ConsistencyCheckInputSchema, runConsistencyRules } from "./rule-engine";

describe("F7.2 知识边界检查", () => {
  it("视点人物提及尚不知情的 2 字中文人名、事件与地点时报错", () => {
    const input = ConsistencyCheckInputSchema.parse({
      characters: [
        { characterId: "char-shen-yan", canonicalName: "沈砚", aliases: [] },
        { characterId: "char-lin-wan", canonicalName: "林晚", aliases: [] },
      ],
      stateEvents: [
        {
          eventId: "evt-learn-gate",
          characterId: "char-shen-yan",
          narrativeOrder: 3,
          kind: "knowledge",
          learnedSubjects: [{ subjectKind: "location", subjectId: "loc-secret-vault" }],
        },
      ],
      viewpointMentions: [
        {
          mentionId: "m-01",
          sceneId: "scene-01",
          narrativeOrder: 1,
          viewpointCharacterId: "char-shen-yan",
          subjectKind: "character",
          subjectId: "char-lin-wan",
          surfaceForm: "林晚",
        },
        {
          mentionId: "m-02",
          sceneId: "scene-02",
          narrativeOrder: 2,
          viewpointCharacterId: "char-shen-yan",
          subjectKind: "location",
          subjectId: "loc-secret-vault",
          surfaceForm: "密库",
        },
        {
          mentionId: "m-03",
          sceneId: "scene-03",
          narrativeOrder: 3,
          viewpointCharacterId: "char-shen-yan",
          subjectKind: "location",
          subjectId: "loc-secret-vault",
          surfaceForm: "密库",
        },
        {
          mentionId: "m-04",
          sceneId: "scene-02",
          narrativeOrder: 2,
          viewpointCharacterId: "char-lin-wan",
          subjectKind: "character",
          subjectId: "char-lin-wan",
          surfaceForm: "林晚",
        },
      ],
    });

    const issues = runConsistencyRules([knowledgeBoundaryRule], input);
    expect(issues).toHaveLength(2);
    expect(issues.map((entry) => [entry.characterId, entry.evidence.subjectKind])).toEqual([
      ["char-shen-yan", "character"],
      ["char-shen-yan", "location"],
    ]);
    expect(issues[0].message).toContain("沈砚");
    expect(issues[0].message).toContain("林晚");
  });

  it("按抑制键过滤「有意如此」且严重级别覆盖生效", () => {
    const input = ConsistencyCheckInputSchema.parse({
      viewpointMentions: [
        {
          mentionId: "m-01",
          sceneId: "scene-01",
          narrativeOrder: 1,
          viewpointCharacterId: "char-shen-yan",
          subjectKind: "event",
          subjectId: "evt-murder",
          surfaceForm: "灭门案",
        },
      ],
    });
    const [issue] = runConsistencyRules([knowledgeBoundaryRule], input);
    expect(issue.severity).toBe("error");

    const suppressed = runConsistencyRules([knowledgeBoundaryRule], input, {
      enabled: {},
      severityOverrides: {},
      suppressedKeys: [issue.suppressionKey],
    });
    expect(suppressed).toEqual([]);

    const downgraded = runConsistencyRules([knowledgeBoundaryRule], input, {
      enabled: { [knowledgeBoundaryRule.id]: true },
      severityOverrides: { [knowledgeBoundaryRule.id]: "info" },
      suppressedKeys: [],
    });
    expect(downgraded[0].severity).toBe("info");
  });
});
