import { describe, expect, it } from "vitest";
import {
  buildProjectWizardConfig,
  deriveProjectWizardDefaults,
  ProjectWizardInputSchema,
} from "./project-wizard";

const PROJECT_ID = "01900000-0000-7000-8000-000000000092";

describe("ProjectWizardInputSchema", () => {
  it("strictObject 拒绝未声明字段", () => {
    expect(
      ProjectWizardInputSchema.safeParse({
        title: "灯",
        creationMode: "novel",
        unexpectedField: true,
      }).success,
    ).toBe(false);
  });

  it("接受 2 字中文书名与中文标签", () => {
    const parsed = ProjectWizardInputSchema.parse({
      title: "灯",
      creationMode: "novel",
      templateId: "three-act",
      narrativePerson: "first",
      length: "short",
      language: "zh-CN",
      tags: ["悬疑", "唐代"],
    });
    expect(parsed.title).toBe("灯");
    expect(parsed.tags).toEqual(["悬疑", "唐代"]);
  });

  it("拒绝空白书名与非法创作模式", () => {
    expect(
      ProjectWizardInputSchema.safeParse({ title: "  ", creationMode: "novel" }).success,
    ).toBe(false);
    expect(
      ProjectWizardInputSchema.safeParse({ title: "长安夜雨", creationMode: "poetry" }).success,
    ).toBe(false);
  });
});

describe("buildProjectWizardConfig", () => {
  it("为 2 字中文书名推导默认目标字数、格式预设与扩展名", () => {
    const result = buildProjectWizardConfig(PROJECT_ID, {
      title: "灯",
      creationMode: "novel",
      templateId: "three-act",
      length: "serial",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.config.title).toBe("灯");
    expect(result.config.targetWordCount).toBe(600000);
    expect(result.config.defaultFormatPresetId).toBe("novel-default");
    expect(result.config.sceneFileExtension).toBe(".md");
    expect(result.config.narrativePerson).toBe("third_limited");
    expect(result.config.language).toBe("zh-CN");
  });

  it("电影剧本模板推导 .fountain 与 film-screenplay 预设，允许显式覆盖", () => {
    const screenplay = buildProjectWizardConfig(PROJECT_ID, {
      title: "雨夜",
      creationMode: "screenplay",
      templateId: "film-screenplay",
    });
    expect(screenplay.ok).toBe(true);
    if (screenplay.ok) {
      expect(screenplay.config.defaultFormatPresetId).toBe("film-screenplay");
      expect(screenplay.config.sceneFileExtension).toBe(".fountain");
    }

    const overridden = buildProjectWizardConfig(PROJECT_ID, {
      title: "雨夜",
      creationMode: "screenplay",
      templateId: "film-screenplay",
      targetWordCount: 42000,
      defaultFormatPresetId: "stage-play",
    });
    expect(overridden.ok).toBe(true);
    if (overridden.ok) {
      expect(overridden.config.targetWordCount).toBe(42000);
      expect(overridden.config.defaultFormatPresetId).toBe("stage-play");
    }
  });

  it("空白模板按创作模式推导默认格式预设", () => {
    expect(
      deriveProjectWizardDefaults({
        title: "雨夜",
        creationMode: "screenplay",
        templateId: "blank",
      }).defaultFormatPresetId,
    ).toBe("film-screenplay");
  });

  it("拒绝非 UUIDv7 作品 ID 与非法输入", () => {
    expect(buildProjectWizardConfig("invalid-id", { title: "灯", creationMode: "novel" }).ok).toBe(
      false,
    );
    expect(buildProjectWizardConfig(PROJECT_ID, { title: "", creationMode: "novel" }).ok).toBe(
      false,
    );
  });
});
