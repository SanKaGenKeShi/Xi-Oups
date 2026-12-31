import { useState } from "react";
import type {
  RelationshipBaseline,
  RelationshipChangeEvent,
} from "../../core/character/relation-events";
import {
  buildRelationEventDraft,
  buildRelationEventEditorState,
  EMPTY_RELATION_EVENT_DRAFT,
  formatRelationDelta,
  type RelationEventDraft,
} from "./relation-event-ui";

export interface RelationEventEditorProps {
  readonly baseline: RelationshipBaseline;
  readonly events: readonly RelationshipChangeEvent[];
  readonly currentNarrativeOrder: number;
  readonly disabled?: boolean;
  readonly onAddRelationEvent?: (event: RelationshipChangeEvent) => void;
  readonly onDeleteRelationEvent?: (eventId: string) => void;
}

export function RelationEventEditor({
  baseline,
  events,
  currentNarrativeOrder,
  disabled = false,
  onAddRelationEvent,
  onDeleteRelationEvent,
}: RelationEventEditorProps) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [draft, setDraft] = useState<RelationEventDraft>({
    ...EMPTY_RELATION_EVENT_DRAFT,
    narrativeOrderText: String(currentNarrativeOrder),
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const editorState = buildRelationEventEditorState(baseline, events, currentNarrativeOrder);

  const submitDraft = () => {
    const builtEvent = buildRelationEventDraft(baseline, draft);
    if (builtEvent === null) {
      setValidationError("叙事顺序、增量或起始场景 ID 不合法，请检查填写内容");
      return;
    }
    setValidationError(null);
    onAddRelationEvent?.(builtEvent);
    setDraft({
      ...EMPTY_RELATION_EVENT_DRAFT,
      narrativeOrderText: draft.narrativeOrderText,
      startSceneId: draft.startSceneId,
    });
    setIsFormOpen(false);
  };

  const conflicts = editorState.conflicts;

  return (
    <section className="xi-character-section" aria-label="关系变化事件">
      <div className="xi-character-section__heading">
        <h4>关系变化事件</h4>
        <button
          type="button"
          disabled={disabled || onAddRelationEvent === undefined}
          onClick={() => setIsFormOpen(!isFormOpen)}
        >
          {isFormOpen ? "收起事件表单" : "新增关系变化事件"}
        </button>
      </div>
      <p className="xi-character-hint">
        当前即时关系：信任度{" "}
        <span className="xi-numeric">{editorState.effectiveState.trustLevel}</span> · 权力差{" "}
        <span className="xi-numeric">{editorState.effectiveState.powerDifference}</span> · 公开态度「
        {editorState.effectiveState.publicAttitude || "未填"}」· 真实态度「
        {editorState.effectiveState.trueAttitude || "未填"}」
      </p>

      {conflicts.length > 0 && (
        <ul className="xi-character-warning-list" role="alert" aria-label="关系冲突告警">
          {conflicts.map((conflict, index) => (
            <li key={`${conflict.eventId}-${index}`}>
              <span className="xi-character-badge">冲突</span> {conflict.reason}
            </li>
          ))}
        </ul>
      )}

      {isFormOpen && (
        <form
          className="xi-character-inline-form"
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();
            submitDraft();
          }}
        >
          <div className="xi-character-form-row">
            <label>
              叙事位置
              <input
                type="number"
                min={0}
                step={1}
                className="xi-numeric"
                value={draft.narrativeOrderText}
                disabled={disabled}
                onChange={(event) =>
                  setDraft({ ...draft, narrativeOrderText: event.target.value })
                }
              />
            </label>
            <label>
              起始场景 ID（UUIDv7）
              <input
                type="text"
                className="xi-numeric"
                value={draft.startSceneId}
                disabled={disabled}
                onChange={(event) => setDraft({ ...draft, startSceneId: event.target.value })}
              />
            </label>
          </div>
          <div className="xi-character-form-row">
            <label>
              公开态度
              <input
                type="text"
                value={draft.publicAttitude}
                disabled={disabled}
                onChange={(event) => setDraft({ ...draft, publicAttitude: event.target.value })}
              />
            </label>
            <label>
              真实态度
              <input
                type="text"
                value={draft.trueAttitude}
                disabled={disabled}
                onChange={(event) => setDraft({ ...draft, trueAttitude: event.target.value })}
              />
            </label>
          </div>
          <div className="xi-character-form-row">
            <label>
              信任度增量（-5 到 5）
              <input
                type="number"
                min={-5}
                max={5}
                step={1}
                className="xi-numeric"
                value={draft.trustDeltaText}
                disabled={disabled}
                onChange={(event) => setDraft({ ...draft, trustDeltaText: event.target.value })}
              />
            </label>
            <label>
              权力差变化（-5 到 5）
              <input
                type="number"
                min={-5}
                max={5}
                step={1}
                className="xi-numeric"
                value={draft.powerDifferenceDeltaText}
                disabled={disabled}
                onChange={(event) =>
                  setDraft({ ...draft, powerDifferenceDeltaText: event.target.value })
                }
              />
            </label>
          </div>
          {validationError !== null && (
            <p className="xi-character-warning" role="alert">
              {validationError}
            </p>
          )}
          <div className="xi-character-actions">
            <button type="submit" disabled={disabled || onAddRelationEvent === undefined}>
              确认新增关系变化事件
            </button>
            <button type="button" disabled={disabled} onClick={() => setIsFormOpen(false)}>
              取消
            </button>
          </div>
        </form>
      )}

      {editorState.items.length === 0 ? (
        <p className="xi-character-hint">暂无关系变化事件</p>
      ) : (
        <ol className="xi-character-timeline">
          {editorState.items.map((item) => (
            <li key={item.event.eventId} className="xi-character-timeline__event">
              <div className="xi-character-actions">
                <span className="xi-character-badge">叙事位置 <span className="xi-numeric">{item.event.narrativeOrder}</span></span>
                <span className="xi-numeric">
                  信任度 {formatRelationDelta(item.event.trustDelta)} · 权力差{" "}
                  {formatRelationDelta(item.event.powerDifferenceDelta)}
                </span>
                <span className="xi-character-hint">
                  求值后信任度 <span className="xi-numeric">{item.evaluatedState.trustLevel}</span>
                </span>
                <button
                  type="button"
                  disabled={disabled || onDeleteRelationEvent === undefined}
                  onClick={() => onDeleteRelationEvent?.(item.event.eventId)}
                >
                  删除
                </button>
              </div>
              {item.conflicts.length > 0 && (
                <ul className="xi-character-warning-list" role="alert">
                  {item.conflicts.map((conflict, index) => (
                    <li key={`${conflict.kind}-${index}`}>{conflict.reason}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="xi-character-hint">
        所有写入经回调交由父层事务提交；态度变化本身不构成矛盾，越界与重复叙事位置会报告冲突告警。
      </p>
    </section>
  );
}
