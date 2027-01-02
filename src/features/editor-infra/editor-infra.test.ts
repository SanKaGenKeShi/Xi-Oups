import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { assertValidFormatPreset, type FormatPreset } from "../../core/manuscript/format-preset";
import { AutosaveController, DEFAULT_AUTOSAVE_DEBOUNCE_MS } from "./autosave-controller";
import { createAppearanceExtensions, createEditorView } from "./create-editor-view";
import {
  createAutoBracketBindings,
  createFormatKeymap,
  createTransitionCommand,
  resolveTargetElementId,
} from "./format-keymap";
import {
  imeCompositionField,
  readImeCompositionState,
  setImeComposing,
} from "./ime-composition";
import {
  buildMentionLookup,
  createMentionDecorations,
  createMentionEntriesFromCardBundle,
  createMentionRegex,
  createSearchRangeDecorations,
  findMentionsInRanges,
  resolveMentionAtPosition,
  type MentionEntry,
} from "./mention-decoration";

const filmScreenplayPreset = assertValidFormatPreset({
  presetId: "test-screenplay",
  displayName: "测试剧本预设",
  mode: "screenplay",
  lineElements: [
    {
      elementId: "sceneHeading",
      displayName: "场景标题",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: {
        fontFamily: "monospace",
        fontSizePt: 12,
        bold: true,
        italic: false,
        underline: false,
        lineSpacing: 1,
        spaceBeforePt: 0,
        spaceAfterPt: 0,
      },
      recognitionRule: {
        prefix: ">",
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "test-scene-heading",
    },
    {
      elementId: "dialogue",
      displayName: "对白",
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: "none",
      fontStyle: {
        fontFamily: "monospace",
        fontSizePt: 12,
        bold: false,
        italic: false,
        underline: false,
        lineSpacing: 1,
        spaceBeforePt: 0,
        spaceAfterPt: 0,
      },
      recognitionRule: {
        matchesScenePathHint: false,
        requiresPreviousBlankLine: false,
        requiresFollowingNonBlankLine: false,
        rejectsAllUppercaseLatin: false,
        excludesTrailingColon: false,
        excludesCjkPunctuation: false,
      },
      cssClass: "test-dialogue",
    },
  ],
  transitions: {
    Enter: [{ fromElementId: "sceneHeading", toElementId: "dialogue" }],
    Tab: [{ fromElementId: "dialogue", toElementId: "sceneHeading" }],
    "Shift+Enter": [{ fromElementId: "dialogue", toElementId: "dialogue" }],
  },
  numbering: { autoNumber: false, formatTemplate: "", targetElementId: "sceneHeading", startAt: 1 },
  duration: {},
  levelLabels: { act: "幕", sequence: "场", scene: "景" },
  exportMapping: {
    fountainElementName: {},
    fdxParagraphType: {},
    csvColumns: [],
    cssClassPrefix: "test-",
  },
});

const mentionEntries: MentionEntry[] = [
  { displayName: "沈砚", aliases: ["沈大人"], summary: "刑部主事", kind: "character" },
  { displayName: "玄铁令", summary: "门派信物", kind: "term" },
];

function createStateWithImeExtension(documentText: string): EditorState {
  return EditorState.create({
    doc: documentText,
    extensions: [imeCompositionField],
  });
}

describe("IME composition gating", () => {
  it("toggles composition state via StateEffect only when the value changes", () => {
    const initialState = createStateWithImeExtension("沈砚走进屋内");
    expect(readImeCompositionState(initialState)).toBe(false);

    const composingState = initialState.update({ effects: setImeComposing.of(true) }).state;
    expect(readImeCompositionState(composingState)).toBe(true);

    const unchangedState = composingState.update({ effects: setImeComposing.of(true) }).state;
    expect(readImeCompositionState(unchangedState)).toBe(true);

    const finishedState = composingState.update({ effects: setImeComposing.of(false) }).state;
    expect(readImeCompositionState(finishedState)).toBe(false);
  });
});

describe("visible range mention scanning", () => {
  it("scans only visible ranges and keeps two-character Chinese names distinct", () => {
    const documentText = "沈砚见沈砚青，玄铁令在袖中";
    const lookup = buildMentionLookup(mentionEntries);
    const regex = createMentionRegex(lookup.keys());
    expect(regex).not.toBeNull();
    expect(regex!.source).toContain("A-Za-z0-9");
    expect(regex!.exec(documentText)?.[0]).toBe("沈砚");

    const visibleMentions = findMentionsInRanges(documentText, [{ from: 0, to: 6 }], lookup, regex!);
    expect(visibleMentions.map((mention) => [mention.from, mention.to, mention.text])).toEqual([
      [0, 2, "沈砚"],
      [3, 5, "沈砚"],
    ]);

    const secondViewport = findMentionsInRanges(documentText, [{ from: 6, to: documentText.length }], lookup, regex!);
    expect(secondViewport.map((mention) => mention.text)).toEqual(["玄铁令"]);
    expect(resolveMentionAtPosition(secondViewport, 7)?.mention.summary).toBe("门派信物");
  });

  it("resolves aliases and ignores empty names", () => {
    const lookup = buildMentionLookup([
      ...mentionEntries,
      { displayName: "   ", aliases: ["无效别名"] },
    ]);
    expect(lookup.get("沈大人")?.displayName).toBe("沈砚");
    expect(lookup.has("无效别名")).toBe(true);
    expect(lookup.has("   ")).toBe(false);
    expect(createMentionRegex([])).toBeNull();
  });

  it("builds mark decorations only for visible mentions", () => {
    const lookup = buildMentionLookup(mentionEntries);
    const regex = createMentionRegex(lookup.keys())!;
    const mentions = findMentionsInRanges("沈砚持有玄铁令", [{ from: 0, to: 4 }], lookup, regex);
    const decorationSet = createMentionDecorations(mentions, "xiopus-mention");
    const ranges: { from: number; to: number }[] = [];
    decorationSet.between(0, 10, (from, to) => {
      ranges.push({ from, to });
    });
    expect(ranges).toEqual([{ from: 0, to: 2 }]);
  });
});

describe("format-driven keymap", () => {
  it("resolves transitions and inserts target prefix from the preset", () => {
    expect(resolveTargetElementId(filmScreenplayPreset, "sceneHeading", "Enter")).toBe("dialogue");
    const command = createTransitionCommand(filmScreenplayPreset, "Enter");
    const dispatchSpy = vi.fn();
    const fakeView = {
      state: EditorState.create({ doc: ">内景 雨夜", extensions: [createFormatKeymap({ preset: filmScreenplayPreset })] }),
      dispatch: dispatchSpy,
    };
    expect(command(fakeView as never)).toBe(true);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    expect(dispatchSpy.mock.calls[0][0].changes.insert).toBe("\n");
  });

  it("inserts prefixed line when target element declares a prefix", () => {
    const prefixedPreset: FormatPreset = {
      ...filmScreenplayPreset,
      transitions: {
        ...filmScreenplayPreset.transitions,
        Enter: [{ fromElementId: "dialogue", toElementId: "sceneHeading" }],
      },
    };
    const command = createTransitionCommand(prefixedPreset, "Enter");
    const dispatchSpy = vi.fn();
    const fakeView = {
      state: EditorState.create({ doc: "沈砚开口", extensions: [createFormatKeymap({ preset: prefixedPreset })] }),
      dispatch: dispatchSpy,
    };
    expect(command(fakeView as never)).toBe(true);
    expect(dispatchSpy.mock.calls[0][0].changes.insert).toBe("\n>");
  });

  it("creates auto bracket bindings without hard-coded format rules", () => {
    const bindings = createAutoBracketBindings([{ open: "（", close: "）" }]);
    expect(bindings.map((binding) => binding.key)).toEqual(["（", "）"]);
    const fakeView = {
      state: EditorState.create({ doc: "" }),
      dispatch: vi.fn(),
    };
    expect(bindings[0].run?.(fakeView as never)).toBe(true);
    expect(fakeView.dispatch.mock.calls[0][0].changes.insert).toBe("（）");
  });
});

describe("autosave debounce", () => {
  it("defaults to 2500ms and only saves the latest text once", () => {
    const scheduledDelays: number[] = [];
    const pendingTasks: (() => void)[] = [];
    const cancelSpy = vi.fn();
    const saveText = vi.fn();

    const controller = new AutosaveController("初始文本", {
      saveText,
      schedule: (task, delayMs) => {
        scheduledDelays.push(delayMs);
        pendingTasks.push(task);
        return pendingTasks.length;
      },
      cancelScheduled: cancelSpy,
    });

    expect(controller.debounceMs).toBe(DEFAULT_AUTOSAVE_DEBOUNCE_MS);
    expect(DEFAULT_AUTOSAVE_DEBOUNCE_MS).toBe(2500);

    controller.notifyTextChanged("第一稿");
    controller.notifyTextChanged("第二稿");
    expect(scheduledDelays).toEqual([2500, 2500]);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(saveText).not.toHaveBeenCalled();

    pendingTasks[pendingTasks.length - 1]();
    expect(saveText).toHaveBeenCalledTimes(1);
    expect(saveText).toHaveBeenCalledWith("第二稿");
    expect(controller.isPending).toBe(false);
  });

  it("flushes pending text immediately and skips unchanged text", async () => {
    const saveText = vi.fn();
    const controller = new AutosaveController("初始文本", {
      debounceMs: 500,
      saveText,
      schedule: () => 1,
      cancelScheduled: () => {},
    });

    controller.notifyTextChanged("初始文本");
    expect(controller.isPending).toBe(true);
    await controller.flush();
    expect(saveText).not.toHaveBeenCalled();

    controller.notifyTextChanged("已修改");
    await controller.flush();
    expect(saveText).toHaveBeenCalledExactlyOnceWith("已修改");
  });

  it("serializes overlapping flushes so an older slow save cannot be overwritten or overwrite newer text", async () => {
    const resolvers: (() => void)[] = [];
    const savedTexts: string[] = [];
    const saveText = vi.fn((sceneText: string) => new Promise<void>((resolve) => {
      savedTexts.push(sceneText);
      resolvers.push(resolve);
    }));
    const controller = new AutosaveController("初始文本", {
      debounceMs: 500,
      saveText,
      schedule: () => 1,
      cancelScheduled: () => {},
    });

    controller.notifyTextChanged("第一稿");
    const firstFlush = controller.flush();
    controller.notifyTextChanged("第二稿");
    const secondFlush = controller.flush();
    expect(savedTexts).toEqual(["第一稿"]);

    resolvers[0]();
    await firstFlush;
    expect(savedTexts).toEqual(["第一稿", "第二稿"]);

    resolvers[1]();
    await secondFlush;
    expect(saveText).toHaveBeenCalledTimes(2);
  });

  it("resetBaseline drops pending text replaced by external decision", async () => {
    const saveText = vi.fn();
    const controller = new AutosaveController("初始文本", {
      debounceMs: 500,
      saveText,
      schedule: () => 1,
      cancelScheduled: () => {},
    });

    controller.notifyTextChanged("用户草稿");
    controller.resetBaseline("用户草稿", "外部裁决");
    await controller.flush();
    expect(saveText).not.toHaveBeenCalled();
  });
});

describe("scene-bound editor view lifecycle", () => {
  function createHeadlessEditorView(
    config: { readonly state: EditorState },
  ): EditorView {
    const classList = { add: vi.fn() };
    const dom = { classList } as unknown as HTMLElement;
    const view = Object.create(EditorView.prototype) as EditorView;
    let viewState = config.state;
    const editorStateListeners = config.state.facet(EditorView.updateListener);
    Object.defineProperty(view, "state", {
      get: () => viewState,
      set: (nextState: EditorState) => {
        viewState = nextState;
      },
      configurable: true,
    });
    Object.defineProperties(view, {
      dom: { value: dom },
      dispatch: {
        value: (spec: { changes?: { from: number; to: number; insert: string } }) => {
          if (spec.changes !== undefined) {
            viewState = EditorState.create({
              doc: spec.changes.insert,
              extensions: editorStateListeners.map((listener) => EditorView.updateListener.of(listener)),
            });
          }
        },
      },
      destroy: { value: vi.fn() },
    });
    return view;
  }

  function createHeadlessHandle(sceneText: string, autosaveText: (updatedText: string) => void) {
    return createEditorView({
      parent: {} as Element,
      sceneText,
      autosaveText,
      autosaveDebounceMs: 2500,
      formatPreset: filmScreenplayPreset,
      formatting: false,
      editorViewFactory: createHeadlessEditorView,
    });
  }

  // 以真实 EditorState 事务驱动 autosave 监听，不依赖 DOM 可写的浏览器环境。
  function applyDocumentChange(view: EditorView, from: number, to: number, insert: string): void {
    const transaction = view.state.update({ changes: { from, to, insert } });
    (view as { state: EditorState }).state = transaction.state;
    for (const listener of view.state.facet(EditorView.updateListener)) {
      listener({ docChanged: true, state: transaction.state } as never);
    }
  }

  it("returns pending scene text on destroy without firing an unbound autosave callback", async () => {
    const saveText = vi.fn();
    const handle = createHeadlessHandle("初始正文", saveText);

    expect(handle.getPlainText()).toBe("初始正文");
    applyDocumentChange(handle.editorView, 0, 4, "沈砚推门而入");
    expect(handle.getPlainText()).toBe("沈砚推门而入");
    expect(handle.autosaveController.isPending).toBe(true);
    expect(saveText).not.toHaveBeenCalled();
    const pending = handle.destroy();
    expect(pending).not.toBeNull();
    expect(pending?.sceneText).toBe("沈砚推门而入");
    expect(saveText).not.toHaveBeenCalled();

    await pending!.flush();
    expect(saveText.mock.calls).toEqual([["沈砚推门而入"]]);
  });

  it("applyExternalText resets autosave baseline and preserves UTF-16 offsets for astral characters", async () => {
    const saveText = vi.fn();
    const handle = createHeadlessHandle("𠮷沈砚", saveText);

    applyDocumentChange(handle.editorView, 2, 4, "沈砚青");
    expect(handle.getPlainText()).toBe("𠮷沈砚青");
    await handle.flushAutosave();
    expect(saveText).toHaveBeenCalledExactlyOnceWith("𠮷沈砚青");
    handle.applyExternalText("外部写回正文");
    expect(handle.getPlainText()).toBe("外部写回正文");
    await handle.flushAutosave();
    expect(saveText).toHaveBeenCalledTimes(1);
    handle.destroy();
  });
});

describe("CardBundle mention entries and longest match", () => {
  it("prefers the longest Chinese name when a two-character name prefixes a three-character name", () => {
    const lookup = buildMentionLookup([
      { displayName: "沈砚", kind: "character", targetEntityId: "char-shen-yan" },
      { displayName: "沈砚青", kind: "character", targetEntityId: "char-shen-yan-qing" },
      ...mentionEntries,
    ]);
    const regex = createMentionRegex(lookup.keys());
    expect(regex).not.toBeNull();
    const text = "沈砚与沈砚青同时进门，沈大人携玄铁令";
    const hits = findMentionsInRanges(text, [{ from: 0, to: text.length }], lookup, regex!);
    expect(hits.map((hit) => [hit.text, hit.mention.targetEntityId])).toEqual([
      ["沈砚", "char-shen-yan"],
      ["沈砚青", "char-shen-yan-qing"],
      ["沈大人", undefined],
      ["玄铁令", undefined],
    ]);
  });

  it("builds character and term mentions from CardBundle with effective state summary", () => {
    const characterCard = {
      id: "01934f2a-7c10-7000-8000-000000000001",
      version: 1,
      canonicalName: "沈砚",
      displayName: "沈砚",
      reading: "shen yan",
      aliasTable: [
        {
          id: "01934f2a-7c10-7000-8000-000000000002",
          text: "沈大人",
          type: "nickname",
          usagePeriod: {},
          userScope: {},
          tone: "",
        },
      ],
      identityLayer: {
        gender: "男",
        age: "三十",
        appearance: "",
        voice: "",
        occupation: "刑部主事",
        affiliation: "",
        firstAppearanceSceneId: null,
        importance: "protagonist",
      },
      psychologyLayer: {},
      behaviorLayer: {},
      voiceSampleLibrary: { positiveSamples: [], negativeSamples: [] },
      relationLayer: [],
      freeNotes: {},
      addressDictionary: {},
    };
    const stateEvent = {
      id: "01934f2a-7c10-7000-8000-000000000003",
      targetCharacterId: characterCard.id,
      narrativeOrder: 1,
      source: "manual",
      payload: {
        kind: "injury",
        state: { severity: "minor", description: "左肩擦伤", bodyParts: [] },
      },
    };
    const worldRule = {
      ruleId: "01934f2a-7c10-7000-8000-000000000004",
      version: 1,
      title: "玄铁令",
      category: "magic",
      ruleText: "号令暗门的信物",
      costAndLimits: "",
      visibility: "all_known",
      relatedLocationIds: [],
      relatedFactionIds: [],
    };

    const entries = createMentionEntriesFromCardBundle(
      {
        characterCards: [characterCard as never],
        stateEvents: [stateEvent as never],
        worldRules: [worldRule as never],
      },
      { narrativeOrder: 5 },
    );
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      displayName: "沈砚",
      aliases: ["沈大人"],
      kind: "character",
      targetEntityId: characterCard.id,
      effectiveStateSummary: "伤情：minor",
    });
    expect(entries[1]).toMatchObject({
      displayName: "玄铁令",
      summary: "号令暗门的信物",
      kind: "term",
      targetEntityId: worldRule.ruleId,
    });

    const lookup = buildMentionLookup(entries);
    const tooltipMention = resolveMentionAtPosition(
      findMentionsInRanges(
        "沈大人握紧玄铁令",
        [{ from: 0, to: 9 }],
        lookup,
        createMentionRegex(lookup.keys())!,
      ),
      1,
    );
    expect(tooltipMention?.mention.targetEntityId).toBe(characterCard.id);
    expect(tooltipMention?.mention.effectiveStateSummary).toBe("伤情：minor");
  });
});

describe("UTF-16 search range decorations", () => {
  it("marks only valid UTF-16 ranges without touching source text", () => {
    const documentText = "沈砚拿起茶杯，茶杯落下";
    const decorationSet = createSearchRangeDecorations(
      [
        { from: 0, to: 2 },
        { from: 6, to: 8 },
        { from: 9, to: 8 },
        { from: 100, to: 120 },
      ],
      documentText,
      "xiopus-search-hit",
    );
    const ranges: { from: number; to: number }[] = [];
    decorationSet.between(0, documentText.length, (from, to) => {
      ranges.push({ from, to });
    });
    expect(ranges).toEqual([
      { from: 0, to: 2 },
      { from: 6, to: 8 },
    ]);
    expect(documentText).toBe("沈砚拿起茶杯，茶杯落下");
  });

  it("keeps UTF-16 offsets correct after astral characters", () => {
    const documentText = "𠮷沈砚";
    const decorationSet = createSearchRangeDecorations([{ from: 2, to: 4 }], documentText);
    const ranges: { from: number; to: number }[] = [];
    decorationSet.between(0, documentText.length, (from, to) => {
      ranges.push({ from, to });
    });
    expect(ranges).toEqual([{ from: 2, to: 4 }]);
  });
});

describe("editor appearance compartment", () => {
  it("builds theme extension from fontSize, lineHeight, paperColor and pageWidth", () => {
    const extension = createAppearanceExtensions({
      fontSize: 18,
      lineHeight: 1.8,
      paperColor: "#faf8f2",
      pageWidth: 760,
    });
    expect(Array.isArray(extension)).toBe(true);
    expect(extension).toHaveLength(1);
  });
});
