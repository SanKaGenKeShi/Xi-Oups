import { describe, expect, it } from "vitest";
import { diagnoseViewpointViolations } from "./viewpoint-diagnostics";

const SHEN_YAN = "01934f2a-7c10-7000-8000-000000000001";

describe("F5.5 viewpoint violation diagnosis", () => {
  it("returns no violations when viewpoint is absent or text is clean", () => {
    expect(diagnoseViewpointViolations("沈砚推门而入", null, undefined)).toEqual([]);
    expect(diagnoseViewpointViolations("沈砚推门而入", SHEN_YAN, undefined)).toEqual([]);
  });

  it("flags first-person narration mixed into a third-person scene with 2-character names", () => {
    const sceneText = "沈砚走进茶馆。\n我听见林晚在里屋说话。";
    const violations = diagnoseViewpointViolations(sceneText, SHEN_YAN, undefined, {
      expectedMode: "third_person",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      code: "first_person_in_third_person_scene",
      lineNumber: 2,
      matchedText: "我",
      severity: "warning",
    });
    expect(sceneText.slice(violations[0].from, violations[0].to)).toBe("我");
  });

  it("flags third-person narration mixed into a first-person scene", () => {
    const sceneText = "我推开茶馆的门。\n沈砚看见林晚坐在窗边，他眉头微皱。";
    const violations = diagnoseViewpointViolations(sceneText, SHEN_YAN, undefined, {
      expectedMode: "first_person",
    });
    expect(violations.map((item) => item.code)).toEqual([
      "third_person_in_first_person_scene",
    ]);
    expect(violations[0].matchedText).toBe("他");
    expect(sceneText.slice(violations[0].from, violations[0].to)).toBe("他");
  });

  it("ignores first-person inside dialogue and quoted speech", () => {
    const sceneText = "沈砚放下茶杯。\n林晚：“我知道密库的事。”\n沈砚：我明天再来。";
    const violations = diagnoseViewpointViolations(sceneText, SHEN_YAN, undefined, {
      expectedMode: "third_person",
    });
    expect(violations).toEqual([]);
  });

  it("flags forbidden knowledge and mistaken beliefs using UTF-16 offsets", () => {
    const sceneText = "沈砚走进茶馆，他想起密库早已被烧毁。";
    const violations = diagnoseViewpointViolations(
      sceneText,
      SHEN_YAN,
      {
        knows: ["茶馆在城南"],
        doesNotKnow: ["密库早已被烧毁"],
        mistakenlyBelieves: ["陆青已死"],
      },
      { expectedMode: "third_person" },
    );
    expect(violations.map((item) => item.code)).toEqual(["forbidden_knowledge"]);
    expect(violations[0].matchedText).toBe("密库早已被烧毁");
    expect(sceneText.slice(violations[0].from, violations[0].to)).toBe("密库早已被烧毁");
    expect(violations[0].lineNumber).toBe(1);
  });

  it("suppresses forbidden knowledge that is explicitly whitelisted as known", () => {
    const sceneText = "沈砚知道陆青已死。";
    const violations = diagnoseViewpointViolations(
      sceneText,
      SHEN_YAN,
      { doesNotKnow: [], mistakenlyBelieves: ["陆青已死"] },
      { expectedMode: "third_person", knownFacts: ["陆青已死"] },
    );
    expect(violations).toEqual([]);
  });

  it("detects third-person inner thoughts of the viewpoint character in first-person mode", () => {
    const sceneText = "我坐在窗边。沈砚心想此事不妥。";
    const violations = diagnoseViewpointViolations(sceneText, SHEN_YAN, undefined, {
      expectedMode: "first_person",
      viewpointCharacterName: "沈砚",
    });
    expect(violations.some((item) => item.matchedText === "沈砚")).toBe(true);
  });

  it("detects mixed pronouns automatically when expectedMode is omitted", () => {
    const sceneText = "沈砚走进雨里。\n他回头看了一眼。\n她也跟了出来。\n我忽然觉得不妙。";
    const violations = diagnoseViewpointViolations(sceneText, SHEN_YAN, undefined);
    expect(violations.map((item) => [item.code, item.matchedText])).toEqual([
      ["first_person_in_third_person_scene", "我"],
    ]);
  });
});
