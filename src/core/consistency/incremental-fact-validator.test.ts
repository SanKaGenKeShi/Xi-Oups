import { describe, expect, it } from "vitest";
import { validateIncrementalFact } from "./incremental-fact-validator";

describe("F2.12 增量事实校验闸门", () => {
  it("接受新增身份事实", () => {
    const decision = validateIncrementalFact({
      factId: "fact-01",
      kind: "identity-addition",
      characterId: "char-shen-yan",
      claim: "沈砚原籍江南，早年习过医术",
    });
    expect(decision).toEqual({ status: "accept", kind: "identity-addition" });
  });

  it("接受带叙事锚点的状态变更，拒绝无锚点状态变更", () => {
    const accepted = validateIncrementalFact({
      factId: "fact-02",
      kind: "anchored-state-change",
      characterId: "char-shen-yan",
      claim: "沈砚在第三章左肩中箭受伤",
      narrativeAnchor: { sceneId: "scene-03", narrativeOrder: 3 },
    });
    expect(accepted).toEqual({ status: "accept", kind: "anchored-state-change" });

    const rejected = validateIncrementalFact({
      factId: "fact-03",
      kind: "anchored-state-change",
      characterId: "char-shen-yan",
      claim: "沈砚左肩中箭受伤",
    });
    expect(rejected.status).toBe("reject");
    if (rejected.status === "reject") {
      expect(rejected.reasonCode).toBe("missing-narrative-anchor");
    }
  });

  it("接受与卡面矛盾", () => {
    const decision = validateIncrementalFact({
      factId: "fact-04",
      kind: "card-contradiction",
      characterId: "char-lin-wan",
      claim: "正文写林晚出身药铺，与卡面「出身将门」矛盾",
    });
    expect(decision).toEqual({ status: "accept", kind: "card-contradiction" });
  });

  it("拒绝「他压力下会摔杯」这类行为习惯归纳，即便 AI 错标为身份事实", () => {
    const decision = validateIncrementalFact({
      factId: "fact-05",
      kind: "identity-addition",
      characterId: "char-shen-yan",
      claim: "他压力下会摔杯",
    });
    expect(decision.status).toBe("reject");
    if (decision.status === "reject") {
      expect(decision.reasonCode).toBe("behavior-generalization");
    }
  });

  it("拒绝情绪反应归纳与口吻归纳", () => {
    const emotion = validateIncrementalFact({
      factId: "fact-06",
      kind: "anchored-state-change",
      characterId: "char-shen-yan",
      claim: "沈砚被质问时总是情绪化地发怒",
      narrativeAnchor: { sceneId: "scene-02", narrativeOrder: 2 },
    });
    expect(emotion.status).toBe("reject");
    if (emotion.status === "reject") {
      expect(emotion.reasonCode).toBe("behavior-generalization");
    }

    const voice = validateIncrementalFact({
      factId: "fact-07",
      kind: "card-contradiction",
      characterId: "char-shen-yan",
      claim: "沈砚说话方式简慢，常用反问口吻",
    });
    expect(voice.status).toBe("reject");
    if (voice.status === "reject") {
      expect(voice.reasonCode).toBe("voice-tone-generalization");
    }
  });

  it("拒绝三类之外的增量事实类别", () => {
    const decision = validateIncrementalFact({
      factId: "fact-08",
      kind: "personality-trait",
      characterId: "char-shen-yan",
      claim: "沈砚性格谨慎",
    });
    expect(decision.status).toBe("reject");
    if (decision.status === "reject") {
      expect(decision.reasonCode).toBe("disallowed-kind");
    }
  });
});
