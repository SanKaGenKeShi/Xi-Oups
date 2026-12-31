import { v7 as uuidv7 } from "uuid";
import { CharacterCardSchema, type CharacterCard } from "../../core/character/character-card";
import { SceneCardSchema, type SceneCard } from "../../core/outline/scene-card";
import { ItemCardSchema, type ItemCard } from "../../core/item/item-card";
import {
  LocationCardSchema,
  type LocationCard,
} from "../../core/world/location-card";
import {
  FactionCardSchema,
  type FactionCard,
} from "../../core/world/faction-card";
import { WorldRuleSchema, type WorldRule } from "../../core/world/world-rules";
import { stripUtf8Bom } from "../../core/world/term-card";

export type CardKind =
  | "character"
  | "scene"
  | "item"
  | "location"
  | "faction"
  | "worldRule";

export type AnyCard =
  | CharacterCard
  | SceneCard
  | ItemCard
  | LocationCard
  | FactionCard
  | WorldRule;

export const CARD_KIND_LABELS: Readonly<Record<CardKind, string>> = {
  character: "角色卡",
  scene: "场景卡",
  item: "物品卡",
  location: "地点卡",
  faction: "势力卡",
  worldRule: "世界观规则",
};

export const CARD_KIND_ORDER: readonly CardKind[] = [
  "character",
  "scene",
  "item",
  "location",
  "faction",
  "worldRule",
];

const SCHEMA_BY_KIND = {
  character: CharacterCardSchema,
  scene: SceneCardSchema,
  item: ItemCardSchema,
  location: LocationCardSchema,
  faction: FactionCardSchema,
  worldRule: WorldRuleSchema,
} as const;

export interface CardDocument {
  readonly format: "xiopus-card-bundle";
  readonly version: 1;
  readonly cards: readonly {
    readonly kind: CardKind;
    readonly card: AnyCard;
  }[];
}

export interface CardConflictEntry {
  readonly kind: CardKind;
  readonly cardId: string;
  readonly existingName: string;
  readonly incomingName: string;
  readonly reason: string;
}

export interface CardParseIssue {
  readonly index: number;
  readonly kind: CardKind | "unknown";
  readonly message: string;
}

export interface CardImportPreview {
  readonly cards: readonly { readonly kind: CardKind; readonly card: AnyCard }[];
  readonly conflicts: readonly CardConflictEntry[];
  readonly issues: readonly CardParseIssue[];
  readonly hasBom: boolean;
  readonly sourceFormat: "json" | "markdown" | "unknown";
}

export type CardConflictResolution = "skip" | "overwrite" | "keepBoth";

export interface CardImportExportProps {
  readonly existingCards?: readonly { readonly kind: CardKind; readonly card: AnyCard }[];
  readonly onImportCards?: (cards: readonly { readonly kind: CardKind; readonly card: AnyCard }[]) => void;
  readonly onExportCards?: (documents: readonly { readonly format: "json" | "markdown"; readonly text: string }[]) => void;
}

function getCardIdentity(kind: CardKind, card: AnyCard): { cardId: string; name: string } {
  switch (kind) {
    case "character": {
      const value = card as CharacterCard;
      return { cardId: value.id, name: value.canonicalName };
    }
    case "scene": {
      const value = card as SceneCard;
      return { cardId: value.cardId, name: value.summary || value.goal || value.cardId };
    }
    case "item": {
      const value = card as ItemCard;
      return { cardId: value.id, name: value.name };
    }
    case "location": {
      const value = card as LocationCard;
      return { cardId: value.locationId, name: value.canonicalName };
    }
    case "faction": {
      const value = card as FactionCard;
      return { cardId: value.factionId, name: value.fullName };
    }
    case "worldRule": {
      const value = card as WorldRule;
      return { cardId: value.ruleId, name: value.title };
    }
  }
}

/** BOM 与 UTF-16 零宽空格在 Windows 编辑器导出的 JSON 中常见，先剥离再交给 Zod 校验。 */
export function normalizeCardImportText(text: string): { text: string; hadBom: boolean } {
  const hadBom = text.startsWith("\uFEFF") || text.includes("\u200B");
  return { text: stripUtf8Bom(text).replaceAll("\u200B", ""), hadBom };
}

export function serializeCardsToJson(
  cards: readonly { readonly kind: CardKind; readonly card: AnyCard }[],
): string {
  const document: CardDocument = { format: "xiopus-card-bundle", version: 1, cards: [...cards] };
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** 逐行 key: value 与缩进列表是 Markdown 卡面的可逆映射；不把用户正文当模板编译。 */
export function serializeCardToMarkdown(
  kind: CardKind,
  card: AnyCard,
): string {
  const record = card as unknown as Record<string, unknown>;
  const { cardId, name } = getCardIdentity(kind, card);
  const lines: string[] = [`# ${CARD_KIND_LABELS[kind]}：${name}`, "", `- kind: ${kind}`, `- cardId: ${cardId}`];
  for (const [fieldName, fieldValue] of Object.entries(record)) {
    if (fieldName === "cardId" || fieldValue === null || fieldValue === undefined) {
      continue;
    }
    if (typeof fieldValue === "string") {
      lines.push(`- ${fieldName}: ${fieldValue.replaceAll("\n", " ")}`);
    } else if (typeof fieldValue === "number" || typeof fieldValue === "boolean") {
      lines.push(`- ${fieldName}: ${String(fieldValue)}`);
    } else if (Array.isArray(fieldValue) && fieldValue.every((item) => typeof item === "string")) {
      lines.push(`- ${fieldName}: [${JSON.stringify(fieldValue).slice(1, -1)}]`);
    } else {
      lines.push(`- ${fieldName}: ${JSON.stringify(fieldValue)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function serializeCardsToMarkdown(
  cards: readonly { readonly kind: CardKind; readonly card: AnyCard }[],
): string {
  return cards
    .map((entry) => serializeCardToMarkdown(entry.kind, entry.card))
    .join("\n---\n\n");
}

function parseScalar(rawValue: string): string | number | boolean {
  const trimmed = rawValue.trim();
  if (trimmed === "true") {
    return true;
  }
  if (trimmed === "false") {
    return false;
  }
  if (/^-?\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return trimmed;
}

export function parseMarkdownCards(text: string): {
  cards: { readonly kind: CardKind; readonly card: AnyCard }[];
  issues: CardParseIssue[];
} {
  const normalized = normalizeCardImportText(text).text;
  const sections = normalized.split(/^---\s*$/m);
  const cards: { kind: CardKind; card: AnyCard }[] = [];
  const issues: CardParseIssue[] = [];

  for (const [sectionIndex, section] of sections.entries()) {
    const lines = section.split(/\r?\n/);
    if (lines.every((line) => line.trim().length === 0)) {
      continue;
    }
    const record: Record<string, unknown> = {};
    let currentStringArrayKey: string | null = null;
    let kind: CardKind | "unknown" = "unknown";

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex]?.trimEnd() ?? "";
      if (line.trim().length === 0 || line.startsWith("#")) {
        continue;
      }
      const listMatch = /^  -\s+(.*)$/.exec(line);
      if (listMatch !== null && currentStringArrayKey !== null) {
        const arrayValue = record[currentStringArrayKey];
        if (Array.isArray(arrayValue)) {
          arrayValue.push(listMatch[1] ?? "");
        }
        continue;
      }
      const fieldMatch = /^-\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
      if (fieldMatch === null) {
        continue;
      }
      const fieldName = fieldMatch[1] as string;
      const rawValue = fieldMatch[2] ?? "";
      if (fieldName === "kind" && CARD_KIND_ORDER.includes(rawValue.trim() as CardKind)) {
        kind = rawValue.trim() as CardKind;
        currentStringArrayKey = null;
        continue;
      }
      if (rawValue.trim().startsWith("[") || rawValue.trim().startsWith("{")) {
        try {
          record[fieldName] = JSON.parse(rawValue.trim());
        } catch {
          issues.push({ index: sectionIndex, kind, message: `${fieldName} 的 JSON 值语法错误` });
        }
        currentStringArrayKey = null;
      } else if (rawValue.trim() === "") {
        const followingLines = lines.slice(lineIndex + 1);
        const firstNonEmpty = followingLines.find((candidate) => candidate.trim().length > 0) ?? "";
        if (/^  -\s+/.test(firstNonEmpty)) {
          record[fieldName] = [];
          currentStringArrayKey = fieldName;
        } else {
          record[fieldName] = "";
          currentStringArrayKey = null;
        }
      } else {
        record[fieldName] = parseScalar(rawValue);
        currentStringArrayKey = null;
      }
    }

    if (kind === "unknown") {
      issues.push({ index: sectionIndex, kind: "unknown", message: "缺少可识别的 kind 字段" });
      continue;
    }
    const parsed = SCHEMA_BY_KIND[kind].safeParse(record);
    if (!parsed.success) {
      issues.push({
        index: sectionIndex,
        kind,
        message: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("；"),
      });
      continue;
    }
    cards.push({ kind, card: parsed.data as AnyCard });
  }

  return { cards, issues };
}

export function parseCardImportText(
  text: string,
  existingCards: readonly { readonly kind: CardKind; readonly card: AnyCard }[] = [],
): CardImportPreview {
  const normalized = normalizeCardImportText(text);
  const trimmed = normalized.text.trim();
  let sourceFormat: CardImportPreview["sourceFormat"] = "unknown";
  let parsedCards: { kind: CardKind; card: AnyCard }[] = [];
  let issues: CardParseIssue[] = [];

  if (trimmed.startsWith("{")) {
    sourceFormat = "json";
    let candidate: unknown;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      issues.push({ index: 0, kind: "unknown", message: "JSON 语法错误" });
    }
    if (candidate !== null && typeof candidate === "object" && !Array.isArray(candidate)) {
      const document = candidate as Partial<CardDocument>;
      if (document.format === "xiopus-card-bundle" && Array.isArray(document.cards)) {
        for (const [index, entry] of document.cards.entries()) {
          const kind = (entry as { kind?: unknown })?.kind;
          if (typeof kind !== "string" || !CARD_KIND_ORDER.includes(kind as CardKind)) {
            issues.push({ index, kind: "unknown", message: "卡片 kind 不受支持" });
            continue;
          }
          const cardKind = kind as CardKind;
          const parsed = SCHEMA_BY_KIND[cardKind].safeParse((entry as { card?: unknown })?.card);
          if (!parsed.success) {
            issues.push({
              index,
              kind: cardKind,
              message: parsed.error.issues
                .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
                .join("；"),
            });
            continue;
          }
          parsedCards.push({ kind: cardKind, card: parsed.data as AnyCard });
        }
      } else {
        issues.push({ index: 0, kind: "unknown", message: "缺少 xiopus-card-bundle 文档头" });
      }
    }
  } else if (trimmed.startsWith("#")) {
    sourceFormat = "markdown";
    const markdownResult = parseMarkdownCards(trimmed);
    parsedCards = [...markdownResult.cards];
    issues = [...markdownResult.issues];
  } else {
    issues.push({ index: 0, kind: "unknown", message: "仅支持 JSON 卡片包或 Markdown 卡面" });
  }

  return {
    cards: parsedCards,
    conflicts: detectCardImportConflicts(parsedCards, existingCards),
    issues,
    hasBom: normalized.hadBom,
    sourceFormat,
  };
}

export function detectCardImportConflicts(
  incomingCards: readonly { readonly kind: CardKind; readonly card: AnyCard }[],
  existingCards: readonly { readonly kind: CardKind; readonly card: AnyCard }[],
): CardConflictEntry[] {
  const existingById = new Map<string, { kind: CardKind; card: AnyCard }>();
  for (const entry of existingCards) {
    existingById.set(`${entry.kind}:${getCardIdentity(entry.kind, entry.card).cardId}`, entry);
  }
  const existingByName = new Map<string, { kind: CardKind; card: AnyCard }>();
  for (const entry of existingCards) {
    existingByName.set(
      `${entry.kind}:${getCardIdentity(entry.kind, entry.card).name}`,
      entry,
    );
  }

  const conflicts: CardConflictEntry[] = [];
  for (const entry of incomingCards) {
    const incomingIdentity = getCardIdentity(entry.kind, entry.card);
    const byId = existingById.get(`${entry.kind}:${incomingIdentity.cardId}`);
    if (byId !== undefined) {
      const existingIdentity = getCardIdentity(byId.kind, byId.card);
      conflicts.push({
        kind: entry.kind,
        cardId: incomingIdentity.cardId,
        existingName: existingIdentity.name,
        incomingName: incomingIdentity.name,
        reason: "稳定 ID 与现有卡相同",
      });
      continue;
    }
    const byName = existingByName.get(`${entry.kind}:${incomingIdentity.name}`);
    if (byName !== undefined) {
      conflicts.push({
        kind: entry.kind,
        cardId: incomingIdentity.cardId,
        existingName: getCardIdentity(byName.kind, byName.card).name,
        incomingName: incomingIdentity.name,
        reason: "名称与现有卡相同但稳定 ID 不同",
      });
    }
  }
  return conflicts;
}

/** 冲突卡默认跳过；keepBoth 只在名称冲突时另派新 ID，ID 冲突必须显式选择覆盖。 */
export function resolveCardImport(
  preview: CardImportPreview,
  existingCards: readonly { readonly kind: CardKind; readonly card: AnyCard }[],
  resolutionByCardId: Readonly<Record<string, CardConflictResolution>>,
): { readonly accepted: { readonly kind: CardKind; readonly card: AnyCard }[]; readonly skippedCardIds: readonly string[] } {
  const conflictsByCardId = new Map(
    detectCardImportConflicts(preview.cards, existingCards).map((conflict) => [
      conflict.cardId,
      conflict,
    ]),
  );
  const existingIds = new Set(
    existingCards.map((entry) => `${entry.kind}:${getCardIdentity(entry.kind, entry.card).cardId}`),
  );
  const accepted: { kind: CardKind; card: AnyCard }[] = [];
  const skippedCardIds: string[] = [];

  for (const entry of preview.cards) {
    const identity = getCardIdentity(entry.kind, entry.card);
    const conflict = conflictsByCardId.get(identity.cardId);
    if (conflict === undefined) {
      if (existingIds.has(`${entry.kind}:${identity.cardId}`)) {
        skippedCardIds.push(identity.cardId);
        continue;
      }
      accepted.push(entry);
      existingIds.add(`${entry.kind}:${identity.cardId}`);
      continue;
    }
    const resolution = resolutionByCardId[identity.cardId] ?? "skip";
    if (resolution === "skip") {
      skippedCardIds.push(identity.cardId);
      continue;
    }
    if (resolution === "overwrite") {
      accepted.push(entry);
      continue;
    }
    if (conflict.reason === "稳定 ID 与现有卡相同") {
      skippedCardIds.push(identity.cardId);
      continue;
    }
    const renamedCard = renameCardIdentity(
      entry.kind,
      entry.card,
      `${identity.name}（派生）`,
      uuidv7(),
    );
    if (renamedCard !== null) {
      accepted.push({ kind: entry.kind, card: renamedCard });
    } else {
      skippedCardIds.push(identity.cardId);
    }
  }
  return { accepted, skippedCardIds };
}

function renameCardIdentity(
  kind: CardKind,
  card: AnyCard,
  displayName: string,
  freshStableId: string,
): AnyCard | null {
  const record = card as unknown as Record<string, unknown>;
  const idField: Record<CardKind, string> = {
    character: "id",
    scene: "cardId",
    item: "id",
    location: "locationId",
    faction: "factionId",
    worldRule: "ruleId",
  };
  const nameField: Record<CardKind, string> = {
    character: "canonicalName",
    scene: "summary",
    item: "name",
    location: "canonicalName",
    faction: "fullName",
    worldRule: "title",
  };
  if (typeof record[idField[kind]] !== "string") {
    return null;
  }
  const newId = freshStableId;
  const candidate = {
    ...record,
    [idField[kind]]: newId,
    [nameField[kind]]: displayName,
  };
  if (kind === "character") {
    candidate.displayName = displayName;
  }
  if (kind === "faction") {
    candidate.shortName = displayName;
  }
  const parsed = SCHEMA_BY_KIND[kind].safeParse(candidate);
  return parsed.success ? (parsed.data as AnyCard) : null;
}
