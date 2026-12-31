import { describe, expect, it } from "vitest";
import {
  AutonomyLevelSchema,
  canRunAutonomousTask,
  isAutonomyLevelEnabled,
} from "./autonomy-policy";

describe("自主度档位与任务授权", () => {
  it("解析 L0-L4 五档并仅对 L2 及以上开放自动化规则", () => {
    expect(AutonomyLevelSchema.parse("L0")).toBe("L0");
    expect(() => AutonomyLevelSchema.parse("L5")).toThrow();
    expect(isAutonomyLevelEnabled("L0")).toBe(false);
    expect(isAutonomyLevelEnabled("L1")).toBe(false);
    expect(isAutonomyLevelEnabled("L2")).toBe(true);
    expect(isAutonomyLevelEnabled("L4")).toBe(true);
  });

  it("L0 不主动触发，仅点按时执行非写入任务", () => {
    expect(
      canRunAutonomousTask(
        "L0",
        { kind: "consistency_check", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(false);
    expect(
      canRunAutonomousTask(
        "L0",
        { kind: "consistency_check", triggeredBy: "user", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(true);
  });

  it("L1 按指令产出建议块，不主动触发", () => {
    expect(
      canRunAutonomousTask(
        "L1",
        { kind: "suggestion_draft", triggeredBy: "user", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(true);
    expect(
      canRunAutonomousTask(
        "L1",
        { kind: "suggestion_draft", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(false);
  });

  it("L2 仅主动体检与卡片增量事实，不自动跑流水线", () => {
    expect(
      canRunAutonomousTask(
        "L2",
        { kind: "consistency_check", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(true);
    expect(
      canRunAutonomousTask(
        "L2",
        { kind: "card_fact_enrichment", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(true);
    expect(
      canRunAutonomousTask(
        "L2",
        { kind: "chapter_summary", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(false);
  });

  it("L3/L4 可跑自动流水线，但写入真源或卡片仍需用户确认", () => {
    expect(
      canRunAutonomousTask(
        "L3",
        { kind: "chapter_summary", triggeredBy: "event", writesSourceOfTruth: false },
        false,
      ).allowed,
    ).toBe(true);
    expect(
      canRunAutonomousTask(
        "L4",
        { kind: "manuscript_write", triggeredBy: "event", writesSourceOfTruth: true },
        false,
      ),
    ).toMatchObject({ allowed: false, requiresUserConfirmation: true });
    expect(
      canRunAutonomousTask(
        "L4",
        { kind: "card_write", triggeredBy: "schedule", writesSourceOfTruth: false },
        true,
      ),
    ).toMatchObject({ allowed: false, requiresUserConfirmation: true });
    expect(
      canRunAutonomousTask(
        "L4",
        { kind: "manuscript_write", triggeredBy: "user", writesSourceOfTruth: true },
        true,
      ).allowed,
    ).toBe(true);
    expect(
      canRunAutonomousTask(
        "L3",
        { kind: "chapter_summary", triggeredBy: "event", writesSourceOfTruth: true },
        false,
      ).allowed,
    ).toBe(false);
  });
});
