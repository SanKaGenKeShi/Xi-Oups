import { useState } from "react";
import {
  computeAnchorHash,
  validateAnnotationOffsets,
  type AnnotationStatus,
  type InlineAnnotation,
} from "../../core/manuscript/annotation-model";
import {
  ANNOTATION_STATUS_LABELS,
  appendAnnotationReply,
  buildAnnotationFromSelection,
  buildAnnotationJumpTarget,
  changeAnnotationStatus,
  listAnnotationsByStatus,
  summarizeAnnotations,
  type AnnotationDraft,
  type AnnotationFilterStatus,
  type AnnotationJumpTarget,
} from "./annotation-ui";

export interface AnnotationEditorCallbacks {
  readonly onCreateAnnotation?: (annotation: InlineAnnotation) => void;
  readonly onUpdateAnnotation?: (annotation: InlineAnnotation) => void;
  readonly onDeleteAnnotation?: (annotationId: string) => void;
  readonly onJumpToAnnotation?: (target: AnnotationJumpTarget) => void;
}

export interface AnnotationSelection {
  readonly startOffset: number;
  readonly endOffset: number;
}

export interface AnnotationEditorProps extends AnnotationEditorCallbacks {
  readonly sceneId: string;
  readonly sceneText: string;
  readonly annotations: readonly InlineAnnotation[];
  readonly selection?: AnnotationSelection;
  readonly currentAuthor?: string;
}

const STATUS_OPTIONS: readonly AnnotationStatus[] = ["pending", "resolved", "intentional"];
const FILTER_OPTIONS: readonly AnnotationFilterStatus[] = ["all", "pending", "resolved", "intentional"];

function nowIsoString(): string {
  return new Date().toISOString();
}

export function AnnotationEditorPane({
  sceneId,
  sceneText,
  annotations,
  selection,
  currentAuthor = "作者",
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onJumpToAnnotation,
}: AnnotationEditorProps) {
  const [body, setBody] = useState("");
  const [filter, setFilter] = useState<AnnotationFilterStatus>("all");
  const [expandedAnnotationId, setExpandedAnnotationId] = useState<string | null>(null);
  const [replyBodies, setReplyBodies] = useState<Readonly<Record<string, string>>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const sceneAnnotations = annotations.filter((annotation) => annotation.sceneId === sceneId);
  const summary = summarizeAnnotations(sceneAnnotations, sceneText);
  const visibleAnnotations = listAnnotationsByStatus(sceneAnnotations, filter);
  const selectedAnchorText =
    selection === undefined
      ? ""
      : sceneText.slice(selection.startOffset, selection.endOffset);
  const selectionValidation =
    selection === undefined
      ? null
      : validateAnnotationOffsets(sceneText, selection.startOffset, selection.endOffset);

  const handleCreate = () => {
    if (selection === undefined) {
      setFeedback("请先在场景中选中要批注的文本");
      return;
    }
    const result = buildAnnotationFromSelection({
      sceneId,
      sceneText,
      startOffset: selection.startOffset,
      endOffset: selection.endOffset,
      existingAnnotations: annotations,
      draft: { body, author: currentAuthor, createdAt: nowIsoString() },
    });
    if (!result.ok) {
      setFeedback(result.message);
      return;
    }
    onCreateAnnotation?.(result.annotation);
    setBody("");
    setFeedback("批注已提交待确认，正文真源未改动");
    setShowCreateForm(false);
  };

  const handleStatusChange = (annotation: InlineAnnotation, nextStatus: AnnotationStatus) => {
    const result = changeAnnotationStatus(annotation, nextStatus);
    if (!result.ok) {
      setFeedback(result.message);
      return;
    }
    onUpdateAnnotation?.(result.annotation);
    setFeedback(null);
  };

  const handleReply = (annotation: InlineAnnotation) => {
    const draft: AnnotationDraft = {
      body: replyBodies[annotation.annotationId] ?? "",
      author: currentAuthor,
      createdAt: nowIsoString(),
    };
    const result = appendAnnotationReply(annotation, draft);
    if (!result.ok) {
      setFeedback(result.message);
      return;
    }
    onUpdateAnnotation?.(result.annotation);
    setReplyBodies((previous) => ({ ...previous, [annotation.annotationId]: "" }));
    setFeedback(null);
  };

  const statusLabel = (status: AnnotationStatus): string => ANNOTATION_STATUS_LABELS[status];

  return (
    <section className="interaction-pane" aria-label="行内批注">
      <header className="interaction-pane__header">
        <h3>行内批注</h3>
        <span className="interaction-pane__hint">
          批注用 UTF-16 偏移锚定场景正文，绝不改动正文真源
        </span>
      </header>

      <div className="interaction-pane__section">
        <h4>汇总（<span className="xi-numeric">{summary.total}</span>）</h4>
        <p className="interaction-pane__hint">
          待处理 <span className="xi-numeric">{summary.byStatus.pending}</span> · 已解决{" "}
          <span className="xi-numeric">{summary.byStatus.resolved}</span> · 有意保留{" "}
          <span className="xi-numeric">{summary.byStatus.intentional}</span> · 锚点失配{" "}
          <span className="xi-numeric">{summary.staleAnchorIds.length}</span> · 区间冲突{" "}
          <span className="xi-numeric">{summary.conflictIds.length}</span>
        </p>
        <label>
          筛选
          <select value={filter} onChange={(event) => setFilter(event.target.value as AnnotationFilterStatus)}>
            {FILTER_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option === "all" ? "全部" : statusLabel(option)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="interaction-pane__section">
        <button type="button" onClick={() => setShowCreateForm((previous) => !previous)}>
          {showCreateForm ? "收起新建批注" : "为选中文本建批注"}
        </button>
        {showCreateForm && (
          <div>
            {selection === undefined ? (
              <p className="interaction-pane__hint">尚未选择文本</p>
            ) : (
              <>
                <p className="interaction-pane__hint">
                  锚点「{selectedAnchorText}」· UTF-16 偏移{" "}
                  <span className="xi-numeric">{selection.startOffset}</span>–
                  <span className="xi-numeric">{selection.endOffset}</span> · 哈希{" "}
                  <span className="xi-numeric">{computeAnchorHash(selectedAnchorText)}</span>
                </p>
                {selectionValidation !== null && !selectionValidation.valid && (
                  <p className="interaction-pane__hint">选区无效：{selectionValidation.issues.map((issue) => issue.message).join("；")}</p>
                )}
                <textarea
                  aria-label="批注正文"
                  rows={3}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
                <div className="interaction-pane__actions">
                  <button type="button" onClick={handleCreate}>
                    提交批注
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {feedback !== null && <p className="interaction-pane__hint">{feedback}</p>}

      <ul className="review-queue-pane__list">
        {visibleAnnotations.map((annotation) => {
          const isExpanded = expandedAnnotationId === annotation.annotationId;
          const anchorValidation = validateAnnotationOffsets(
            sceneText,
            annotation.startOffset,
            annotation.endOffset,
            annotation.anchorHash,
          );
          const isStale = !anchorValidation.valid;
          return (
            <li key={annotation.annotationId}>
              <p>
                <strong>
                  {statusLabel(annotation.status)} · <span className="xi-numeric">{annotation.startOffset}</span>–
                  <span className="xi-numeric">{annotation.endOffset}</span>
                </strong>
                ：{sceneText.slice(annotation.startOffset, annotation.endOffset)}
                {isStale && <span className="interaction-pane__hint">（锚点文本已变化）</span>}
              </p>
              <p>{annotation.body}</p>
              <div className="interaction-pane__actions">
                <button
                  type="button"
                  onClick={() => onJumpToAnnotation?.(buildAnnotationJumpTarget(annotation))}
                >
                  定位跳转
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedAnnotationId((previous) =>
                      previous === annotation.annotationId ? null : annotation.annotationId,
                    )
                  }
                >
                  {isExpanded ? "收起详情" : `回复（${annotation.replies.length}）`}
                </button>
                <button type="button" onClick={() => onDeleteAnnotation?.(annotation.annotationId)}>
                  删除批注
                </button>
              </div>
              {isExpanded && (
                <div>
                  <div className="interaction-pane__actions">
                    {STATUS_OPTIONS.map((status) => (
                      <button
                        key={status}
                        type="button"
                        disabled={annotation.status === status}
                        onClick={() => handleStatusChange(annotation, status)}
                      >
                        标为{statusLabel(status)}
                      </button>
                    ))}
                  </div>
                  <ul className="review-queue-pane__list">
                    {annotation.replies.map((reply) => (
                      <li key={reply.replyId}>
                        {reply.author}：{reply.body}
                      </li>
                    ))}
                  </ul>
                  <textarea
                    aria-label="回复正文"
                    rows={2}
                    value={replyBodies[annotation.annotationId] ?? ""}
                    onChange={(event) =>
                      setReplyBodies((previous) => ({
                        ...previous,
                        [annotation.annotationId]: event.target.value,
                      }))
                    }
                  />
                  <div className="interaction-pane__actions">
                    <button type="button" onClick={() => handleReply(annotation)}>
                      添加回复
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
