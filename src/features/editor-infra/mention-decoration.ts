import type { Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  hoverTooltip,
  type Tooltip,
} from "@codemirror/view";
import type { CharacterCard } from "../../core/character/character-card";
import { evaluateEffectiveState, type StateEventStream } from "../../core/character/state-event-stream";
import type { WorldRule } from "../../core/world/world-rules";
import {
  imeCompositionField,
  imeCompositionHandlers,
  readImeCompositionState,
  setImeComposing,
} from "./ime-composition";


export interface MentionEntry {
  displayName: string;
  aliases?: readonly string[];
  summary?: string;
  kind?: "character" | "term";
  /** 悬停联动的目标实体稳定 ID；角色取 characterId，术语取 ruleId。 */
  targetEntityId?: string;
  /** 按叙事位置求值的即时状态摘要，仅用于展示，绝不写回正文。 */
  effectiveStateSummary?: string;
}

export interface ResolvedMention {
  displayName: string;
  kind: "character" | "term";
  summary?: string;
  targetEntityId?: string;
  effectiveStateSummary?: string;
}

/** 与 App.tsx 的 CardBundle 同形，但只声明本模块需要的字段，避免循环依赖 UI 层。 */
export interface MentionCardBundle {
  readonly characterCards: readonly CharacterCard[];
  readonly stateEvents?: StateEventStream;
  readonly worldRules?: readonly WorldRule[];
}

export interface MentionCardBundleOptions {
  narrativeOrder?: number;
  includeTerms?: boolean;
}

export interface MentionRange {
  from: number;
  to: number;
  text: string;
  mention: ResolvedMention;
}

export interface MentionDecorationOptions {
  entries: readonly MentionEntry[];
  decorationClass?: string;
  hoverTime?: number;
}

export interface VisibleTextRange {
  from: number;
  to: number;
}

const DEFAULT_DECORATION_CLASS = "xiopus-mention";
const DEFAULT_HOVER_TIME_MS = 300;

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildMentionLookup(entries: readonly MentionEntry[]): Map<string, ResolvedMention> {
  const lookup = new Map<string, ResolvedMention>();
  for (const entry of entries) {
    const resolved: ResolvedMention = {
      displayName: entry.displayName,
      kind: entry.kind ?? "character",
      summary: entry.summary,
      targetEntityId: entry.targetEntityId,
      effectiveStateSummary: entry.effectiveStateSummary,
    };
    for (const candidate of [entry.displayName, ...(entry.aliases ?? [])]) {
      const key = candidate.trim();
      if (key.length === 0) {
        continue;
      }
      const existing = lookup.get(key);
      if (existing === undefined || (existing.displayName !== key && resolved.displayName === key)) {
        lookup.set(key, resolved);
      }
    }
  }
  return lookup;
}

export function createMentionRegex(names: Iterable<string>): RegExp | null {
  const sortedNames = [...names].sort((left, right) => right.length - left.length);
  if (sortedNames.length === 0) {
    return null;
  }
  const alternation = sortedNames.map(escapeRegExp).join("|");
  // 中文人名常紧邻汉字，不能按 \p{L} 切词；只拦拉丁字母与数字，避免误伤英文名子串。
  return new RegExp(`(?<![A-Za-z0-9])(?:${alternation})(?![A-Za-z0-9])`, "gu");
}

function summarizeEffectiveState(effectiveState: ReturnType<typeof evaluateEffectiveState>): string | undefined {
  const fragments: string[] = [];
  if (effectiveState.injurySeverity !== "unharmed") {
    fragments.push(`伤情：${effectiveState.injurySeverity}`);
  }
  if (effectiveState.location !== null) {
    fragments.push(`位置：${effectiveState.location.locationName}`);
  }
  if (effectiveState.faction !== null) {
    fragments.push(`归属：${effectiveState.faction.factionName}`);
  }
  return fragments.length === 0 ? undefined : fragments.join("；");
}

export function createMentionEntriesFromCardBundle(
  bundle: MentionCardBundle,
  options: MentionCardBundleOptions = {},
): MentionEntry[] {
  const entries: MentionEntry[] = [];
  const narrativeOrder = options.narrativeOrder ?? 0;

  for (const card of bundle.characterCards) {
    const characterEvents = (bundle.stateEvents ?? []).filter(
      (event) => event.targetCharacterId === card.id,
    );
    const effectiveState = evaluateEffectiveState(
      characterEvents,
      narrativeOrder,
      null,
      undefined,
      card.id,
    );
    entries.push({
      displayName: card.displayName || card.canonicalName,
      aliases: [
        ...(card.canonicalName !== card.displayName ? [card.canonicalName] : []),
        ...card.aliasTable.map((alias) => alias.text),
      ],
      summary: card.identityLayer.occupation || undefined,
      kind: "character",
      targetEntityId: card.id,
      effectiveStateSummary: summarizeEffectiveState(effectiveState),
    });
  }

  if (options.includeTerms !== false) {
    for (const rule of bundle.worldRules ?? []) {
      entries.push({
        displayName: rule.title,
        summary: rule.ruleText,
        kind: "term",
        targetEntityId: rule.ruleId,
      });
    }
  }
  return entries;
}

/**
 * 按 UTF-16 偏移区间生成检索高亮装饰，跳过越界或空区间；不改动源文本。
 */
export function createSearchRangeDecorations(
  ranges: readonly VisibleTextRange[],
  documentText: string,
  decorationClass = "xiopus-search-hit",
): DecorationSet {
  const validRanges = ranges
    .map((range) => ({
      from: Math.max(0, Math.min(range.from, documentText.length)),
      to: Math.max(0, Math.min(range.to, documentText.length)),
    }))
    .filter((range) => range.from < range.to)
    .sort((left, right) => left.from - right.from || left.to - right.to);
  if (validRanges.length === 0) {
    return Decoration.none;
  }
  const markDecoration = Decoration.mark({ class: decorationClass });
  return Decoration.set(
    validRanges.map((range) => markDecoration.range(range.from, range.to)),
    true,
  );
}

export function findMentionsInRanges(
  documentText: string,
  ranges: readonly VisibleTextRange[],
  lookup: Map<string, ResolvedMention>,
  regex: RegExp,
): MentionRange[] {
  const mentions: MentionRange[] = [];
  for (const range of ranges) {
    const from = Math.max(0, range.from);
    const to = Math.min(documentText.length, range.to);
    if (from >= to) {
      continue;
    }
    regex.lastIndex = from;
    let match = regex.exec(documentText);
    while (match !== null && match.index + match[0].length <= to) {
      const resolved = lookup.get(match[0]);
      if (resolved !== undefined) {
        mentions.push({
          from: match.index,
          to: match.index + match[0].length,
          text: match[0],
          mention: resolved,
        });
      }
      if (match[0].length === 0) {
        regex.lastIndex += 1;
      }
      match = regex.exec(documentText);
    }
  }
  return mentions;
}

export function findMentionsInVisibleRanges(
  editorView: EditorView,
  lookup: Map<string, ResolvedMention>,
  regex: RegExp,
): MentionRange[] {
  return findMentionsInRanges(
    editorView.state.doc.toString(),
    editorView.visibleRanges,
    lookup,
    regex,
  );
}

export function createMentionDecorations(
  mentions: readonly MentionRange[],
  decorationClass: string,
): DecorationSet {
  if (mentions.length === 0) {
    return Decoration.none;
  }
  const markDecoration = Decoration.mark({ class: decorationClass });
  return Decoration.set(
    mentions.map((mention) => markDecoration.range(mention.from, mention.to)),
    true,
  );
}

export function resolveMentionAtPosition(
  mentions: readonly MentionRange[],
  position: number,
): MentionRange | undefined {
  return mentions.find((mention) => mention.from <= position && position < mention.to);
}

function createTooltipDom(mention: ResolvedMention): HTMLElement {
  const container = document.createElement("div");
  container.className = "xiopus-mention-tooltip";
  const title = document.createElement("div");
  title.className = "xiopus-mention-tooltip-title";
  title.textContent = mention.displayName;
  container.appendChild(title);
  if (mention.summary !== undefined && mention.summary.length > 0) {
    const summary = document.createElement("div");
    summary.className = "xiopus-mention-tooltip-summary";
    summary.textContent = mention.summary;
    container.appendChild(summary);
  }
  return container;
}

function createMentionPlugin(
  lookup: Map<string, ResolvedMention>,
  regex: RegExp | null,
  decorationClass: string,
) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      visibleMentions: readonly MentionRange[];

      constructor(editorView: EditorView) {
        this.visibleMentions = this.scan(editorView);
        this.decorations = createMentionDecorations(this.visibleMentions, decorationClass);
      }

      scan(editorView: EditorView): readonly MentionRange[] {
        if (regex === null || readImeCompositionState(editorView.state)) {
          return [];
        }
        return findMentionsInVisibleRanges(editorView, lookup, regex);
      }

      // composition 期间清空动态装饰，避免候选词边界插入标记引发 IME 乱码。
      update(editorUpdate: ViewUpdate): void {
        if (readImeCompositionState(editorUpdate.state)) {
          this.visibleMentions = [];
          this.decorations = Decoration.none;
          return;
        }
        if (
          editorUpdate.docChanged ||
          editorUpdate.viewportChanged ||
          editorUpdate.transactions.some((transaction) =>
            transaction.effects.some((effect) => effect.is(setImeComposing)),
          )
        ) {
          this.visibleMentions = this.scan(editorUpdate.view);
          this.decorations = createMentionDecorations(this.visibleMentions, decorationClass);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

function createMentionHoverSource(getMentions: (editorView: EditorView) => readonly MentionRange[]) {
  // composition 期间不弹悬停，避免与候选框争抢焦点。
  return (editorView: EditorView, position: number): Tooltip | null => {
    if (readImeCompositionState(editorView.state)) {
      return null;
    }
    const hit = resolveMentionAtPosition(getMentions(editorView), position);
    if (hit === undefined) {
      return null;
    }
    return {
      pos: hit.from,
      end: hit.to,
      create: () => ({ dom: createTooltipDom(hit.mention) }),
    };
  };
}

export function createMentionExtension(options: MentionDecorationOptions): Extension {
  const lookup = buildMentionLookup(options.entries);
  const regex = createMentionRegex(lookup.keys());
  const decorationClass = options.decorationClass ?? DEFAULT_DECORATION_CLASS;
  const hoverTime = options.hoverTime ?? DEFAULT_HOVER_TIME_MS;
  const mentionPlugin = createMentionPlugin(lookup, regex, decorationClass);

  return [
    imeCompositionHandlers(),
    imeCompositionField,
    mentionPlugin,
    hoverTooltip(
      createMentionHoverSource((editorView) => editorView.plugin(mentionPlugin)?.visibleMentions ?? []),
      { hoverTime, hideOnChange: true },
    ),
    EditorView.baseTheme({
      ".xiopus-mention-tooltip": {
        padding: "6px 10px",
        maxWidth: "320px",
        whiteSpace: "normal",
      },
      ".xiopus-mention-tooltip-title": {
        fontWeight: "600",
      },
      ".xiopus-mention-tooltip-summary": {
        opacity: "0.85",
        marginTop: "2px",
      },
    }),
  ];
}
