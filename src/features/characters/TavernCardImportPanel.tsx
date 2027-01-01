import { useMemo, useState, type ChangeEvent } from "react";
import {
  importTavernCard,
  parseTavernCardBytes,
  type TavernCardImportDraft,
  type TavernCardImportResult,
  type TavernCardParseOutcome,
} from "../../core/character/tavern-card-import";

export interface TavernCardImportPanelProps {
  readonly existingCanonicalNames?: readonly string[];
  readonly disabled?: boolean;
  /** 确认后只把待确认草稿交父层，由父层按单事务写角色卡并留快照。 */
  readonly onConfirmImport?: (draft: TavernCardImportDraft) => void;
  readonly onCancelImport?: () => void;
}

export interface TavernCardFileSelection {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

export interface TavernCardImportPreviewState {
  readonly outcome: TavernCardImportResult;
  readonly fileName: string;
}

export function readTavernCardFile(selection: TavernCardFileSelection): TavernCardImportResult {
  const lowerName = selection.fileName.toLowerCase();
  if (!lowerName.endsWith(".json") && !lowerName.endsWith(".png")) {
    return { ok: false, reason: "仅支持 .json 或 .png 酒馆角色卡文件" };
  }
  return importTavernCard({
    bytes: selection.bytes,
    fileName: selection.fileName,
    existingCanonicalNames: undefined,
  });
}

export function describeTavernCardDraft(draft: TavernCardImportDraft): string[] {
  const lines: string[] = [
    `规范名：${draft.card.canonicalName}`,
    `显示名：${draft.card.displayName}`,
    `来源：Chara Card ${draft.source.specVersion}（${draft.source.format}${draft.source.chunkKeyword ? ` / ${draft.source.chunkKeyword}` : ""}）`,
    `别名：${draft.card.aliasTable.length === 0 ? "无" : draft.card.aliasTable.map((alias) => `${alias.text}（${alias.type}）`).join("、")}`,
    `待审阅警告：${draft.warnings.length} 条`,
    `已中性化占位符/分隔符：${draft.promptSafety.neutralizedPlaceholderCount} 处`,
  ];
  return lines;
}

const WARNING_FIELD_LABELS: Readonly<Record<string, string>> = {
  system_prompt: "系统提示词 system_prompt",
  post_history_instructions: "历史后指令 post_history_instructions",
  character_book: "角色知识库 character_book",
  voiceSampleLibrary: "台词样本库",
};

export function formatTavernCardWarning(warning: TavernCardImportDraft["warnings"][number]): string {
  const fieldLabel = WARNING_FIELD_LABELS[warning.field] ?? warning.field;
  return `${fieldLabel}：${warning.message}`;
}

export function TavernCardImportPanel({
  existingCanonicalNames = [],
  disabled = false,
  onConfirmImport,
  onCancelImport,
}: TavernCardImportPanelProps) {
  const [preview, setPreview] = useState<TavernCardImportPreviewState | null>(null);

  const previewLines = useMemo(
    () => (preview?.outcome.ok ? describeTavernCardDraft(preview.outcome.draft) : []),
    [preview],
  );

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) {
      return;
    }
    const lowerName = selectedFile.name.toLowerCase();
    if (!lowerName.endsWith(".json") && !lowerName.endsWith(".png")) {
      setPreview({
        fileName: selectedFile.name,
        outcome: { ok: false, reason: "仅支持 .json 或 .png 酒馆角色卡文件" },
      });
      return;
    }
    try {
      const bytes = new Uint8Array(await selectedFile.arrayBuffer());
      const outcome = importTavernCard({
        bytes,
        fileName: selectedFile.name,
        existingCanonicalNames,
      });
      setPreview({ fileName: selectedFile.name, outcome });
    } catch (error) {
      setPreview({
        fileName: selectedFile.name,
        outcome: { ok: false, reason: error instanceof Error ? error.message : "文件读取失败" },
      });
    }
  };

  return (
    <section className="xi-tavern-import" aria-label="酒馆角色卡导入">
      <h3>导入酒馆角色卡</h3>
      <p>仅生成待确认草稿；确认后由父层按单事务写角色卡并留快照，绝不自动修改正文真源。</p>
      <input
        type="file"
        accept=".json,.png"
        disabled={disabled}
        aria-label="选择酒馆角色卡文件"
        onChange={(event) => void handleFileChange(event)}
      />
      {preview === null ? (
        <p>尚未选择文件。支持 Chara Card V1 / V2 / V3 的 JSON 与 PNG 元数据。</p>
      ) : !preview.outcome.ok || !("draft" in preview.outcome) ? (
        <p role="alert" data-import-status="rejected">
          导入被拒绝：{"reason" in preview.outcome ? preview.outcome.reason : "草稿不可用"}
        </p>
      ) : (
        <div data-import-status="draft" data-spec-version={preview.outcome.draft.source.specVersion}>
          <h4>待确认草稿：{preview.outcome.draft.card.canonicalName}</h4>
          <ul>
            {previewLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>
            称呼约束与占位符仅作预览文本，不投入提示词（autoInjectedPromptFields：
            {preview.outcome.draft.promptSafety.autoInjectedPromptFields.length}）。
          </p>
          <h5>待审阅警告</h5>
          {preview.outcome.draft.warnings.length === 0 ? (
            <p>无警告</p>
          ) : (
            <ul>
              {preview.outcome.draft.warnings.map((warning, index) => (
                <li key={`${warning.code}-${warning.field}-${index}`} data-warning-code={warning.code}>
                  {formatTavernCardWarning(warning)}
                  {warning.previewText ? <pre>{warning.previewText}</pre> : null}
                </li>
              ))}
            </ul>
          )}
          <h5>字段映射预览（仅存入自由笔记）</h5>
          <pre>{preview.outcome.draft.card.freeNotes.text}</pre>
          <div className="xi-tavern-import__actions">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if ("draft" in preview.outcome) {
                  onConfirmImport?.(preview.outcome.draft);
                }
              }}
            >
              确认导入
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setPreview(null);
                onCancelImport?.();
              }}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function parseTavernCardSelectionForPreview(
  selection: TavernCardFileSelection,
): TavernCardParseOutcome {
  return parseTavernCardBytes({ bytes: selection.bytes, fileName: selection.fileName });
}
