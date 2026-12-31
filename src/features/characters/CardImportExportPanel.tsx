import { useState } from "react";
import {
  CARD_KIND_LABELS,
  CARD_KIND_ORDER,
  detectCardImportConflicts,
  parseCardImportText,
  resolveCardImport,
  serializeCardsToJson,
  serializeCardsToMarkdown,
  type AnyCard,
  type CardConflictResolution,
  type CardImportPreview,
  type CardKind,
} from "./card-import-export";

export interface CardImportExportPanelProps {
  readonly existingCards?: readonly { readonly kind: CardKind; readonly card: AnyCard }[];
  readonly disabled?: boolean;
  readonly onImportCards?: (
    cards: readonly { readonly kind: CardKind; readonly card: AnyCard }[],
  ) => void;
  readonly onExportCards?: (
    documents: readonly { readonly format: "json" | "markdown"; readonly text: string }[],
  ) => void;
}

export function CardImportExportPanel({
  existingCards = [],
  disabled = false,
  onImportCards,
  onExportCards,
}: CardImportExportPanelProps) {
  const [importText, setImportText] = useState("");
  const [preview, setPreview] = useState<CardImportPreview | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, CardConflictResolution>>({});
  const [exportFormat, setExportFormat] = useState<"json" | "markdown">("json");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const updatePreview = (text: string) => {
    setImportText(text);
    if (text.trim().length === 0) {
      setPreview(null);
      setResolutions({});
      setStatusMessage(null);
      return;
    }
    const parsed = parseCardImportText(text, existingCards);
    setPreview(parsed);
    setResolutions({});
    setStatusMessage(null);
  };

  const commitImport = () => {
    if (preview === null || onImportCards === undefined) {
      return;
    }
    const { accepted, skippedCardIds } = resolveCardImport(preview, existingCards, resolutions);
    if (accepted.length === 0) {
      setStatusMessage("没有可导入的卡片，现有卡未被覆盖");
      return;
    }
    onImportCards(accepted);
    setStatusMessage(
      `已上报 ${accepted.length} 张卡片待落盘，跳过 ${skippedCardIds.length} 张；卡片改动需父层事务提交并先留快照`,
    );
    setImportText("");
    setPreview(null);
    setResolutions({});
  };

  const conflicts = preview === null ? [] : detectCardImportConflicts(preview.cards, existingCards);
  const conflictByCardId = new Map(conflicts.map((conflict) => [conflict.cardId, conflict]));

  const exportCards = () => {
    if (onExportCards === undefined) {
      return;
    }
    const text =
      exportFormat === "json"
        ? serializeCardsToJson(existingCards)
        : serializeCardsToMarkdown(existingCards);
    onExportCards([{ format: exportFormat, text }]);
  };

  return (
    <section className="feature-panel xi-character-section" aria-label="卡片导入导出">
      <header className="feature-panel__header">
        <h2 className="feature-panel__title">F2.13 卡片导入导出</h2>
        <p className="feature-panel__scope">JSON / Markdown 双向 · 导入前预览与逐条冲突处理</p>
      </header>

      <div className="xi-character-form-row">
        <label>
          导出格式
          <select
            value={exportFormat}
            disabled={disabled}
            onChange={(event) => setExportFormat(event.target.value as "json" | "markdown")}
          >
            <option value="json">JSON 卡片包</option>
            <option value="markdown">Markdown 卡面</option>
          </select>
        </label>
        <button
          type="button"
          disabled={disabled || onExportCards === undefined || existingCards.length === 0}
          onClick={exportCards}
        >
          导出所选 <span className="xi-numeric">{existingCards.length}</span> 张卡片
        </button>
      </div>

      <label>
        导入文本（JSON 卡片包或 Markdown 卡面）
        <textarea
          rows={6}
          value={importText}
          disabled={disabled}
          placeholder="粘贴卡片 JSON 或 Markdown 内容"
          onChange={(event) => updatePreview(event.target.value)}
        />
      </label>

      {preview !== null && (
        <div aria-label="导入预览">
          <p className="xi-character-hint">
            来源 <span className="xi-character-badge">{preview.sourceFormat}</span> · 解析{" "}
            <span className="xi-numeric">{preview.cards.length}</span> 张 · 冲突{" "}
            <span className="xi-numeric">{conflicts.length}</span> 处 · 校验问题{" "}
            <span className="xi-numeric">{preview.issues.length}</span> 处
          </p>
          {preview.hasBom && (
            <p className="xi-character-hint">已自动剥离 UTF-8 BOM 与零宽空格后校验</p>
          )}
          {preview.issues.length > 0 && (
            <ul className="xi-character-warning-list" role="alert">
              {preview.issues.map((issue, index) => (
                <li key={`${issue.index}-${index}`}>
                  第 <span className="xi-numeric">{issue.index + 1}</span> 段（
                  {issue.kind === "unknown" ? "未知" : CARD_KIND_LABELS[issue.kind]}）：{issue.message}
                </li>
              ))}
            </ul>
          )}
          {preview.cards.length > 0 && (
            <ul className="xi-character-tag-list">
              {preview.cards.map((entry, index) => {
                const identityKey = `${entry.kind}:${index}`;
                const conflict = conflictByCardId.get(
                  "id" in entry.card
                    ? String(entry.card.id)
                    : "cardId" in entry.card
                      ? String(entry.card.cardId)
                      : "locationId" in entry.card
                        ? String(entry.card.locationId)
                        : "factionId" in entry.card
                          ? String(entry.card.factionId)
                          : "ruleId" in entry.card
                            ? String(entry.card.ruleId)
                            : "",
                );
                return (
                  <li key={identityKey}>
                    <span className="xi-character-badge">{CARD_KIND_LABELS[entry.kind]}</span>
                    <span className="xi-numeric">第 {index + 1} 张</span>
                    {conflict !== undefined && (
                      <>
                        <span className="xi-character-warning">
                          {conflict.reason}：现有「{conflict.existingName}」，导入「{conflict.incomingName}」
                        </span>
                        <select
                          aria-label={`冲突处理：${conflict.incomingName}`}
                          value={resolutions[conflict.cardId] ?? "skip"}
                          disabled={disabled}
                          onChange={(event) =>
                            setResolutions((previous) => ({
                              ...previous,
                              [conflict.cardId]: event.target.value as CardConflictResolution,
                            }))
                          }
                        >
                          <option value="skip">跳过（默认）</option>
                          <option value="overwrite">覆盖现有卡</option>
                          {conflict.reason === "名称与现有卡相同但稳定 ID 不同" && (
                            <option value="keepBoth">另派稳定 ID 并存</option>
                          )}
                        </select>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="xi-character-actions">
            <button
              type="button"
              disabled={disabled || onImportCards === undefined || preview.cards.length === 0}
              onClick={commitImport}
            >
              确认导入（逐条冲突按所选处理）
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setImportText("");
                setPreview(null);
                setResolutions({});
                setStatusMessage(null);
              }}
            >
              清空
            </button>
          </div>
        </div>
      )}

      {statusMessage !== null && (
        <p className="xi-character-hint" role="status">
          {statusMessage}
        </p>
      )}
      <p className="xi-character-hint">
        支持卡种：{CARD_KIND_ORDER.map((kind) => CARD_KIND_LABELS[kind]).join("、")}。导出前不写盘；导入不静默覆盖现有卡。
      </p>
    </section>
  );
}
