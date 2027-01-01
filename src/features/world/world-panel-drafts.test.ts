import { describe, expect, it } from "vitest";
import { v7 as uuidv7 } from "uuid";
import { WorldPanel, type WorldPanelProps } from "./WorldPanel";
import { buildScrapbookCaptureFromForm, validateLocationDraftForm, locationDraftToFormFields } from "./world-draft-ui";
import { defaultLocationDraft } from "../../core/world/location-card-drafts";

describe("WorldPanel 草稿与素材捕获接线", () => {
  it("调用回调类型完整且纯函数与面板共用校验口径", () => {
    const locationId = uuidv7();
    const props: WorldPanelProps = {
      entries: [],
      onEntryTypeSelect: () => {},
      onQuickCapture: () => {},
      onCreateLocationFromDraft: () => {},
      locationDraftContext: { locationId },
      onCaptureScrapbookEntry: () => {},
      scrapbookCaptureContext: { sourceScenePath: "第一卷/茶寮.md" },
      onScrapbookDraftChange: () => {},
    };
    expect(typeof WorldPanel).toBe("function");
    expect(props.onCreateLocationFromDraft).toBeDefined();
    expect(props.onCaptureScrapbookEntry).toBeDefined();

    const base = defaultLocationDraft("茶寮", "commercial");
    const validation = validateLocationDraftForm(
      { ...locationDraftToFormFields(base), aliases: "旧茶寮" },
      base,
      [],
      { locationId },
    );
    expect(validation.issues).toEqual([]);

    const capture = buildScrapbookCaptureFromForm(
      { text: "沈砚在茶寮", tags: "灵感", sourceSceneId: null, sourceScenePath: "第一卷/茶寮.md" },
      { entryId: uuidv7(), createdAt: "2027-01-01T10:00:00.000Z" },
    );
    expect(capture.entry?.text).toBe("沈砚在茶寮");
    expect(capture.entry?.sourceScenePath).toBe("第一卷/茶寮.md");
  });
});
