import { useState } from "react";
import type { StateEvent, StateEventStream } from "../../core/character/state-event-stream";
import {
  collectEventContradictions,
  describeStateEvent,
  groupStateEventsByNarrativeOrder,
  STATE_EVENT_TYPE_LABELS,
} from "./character-card-view";
import {
  buildStateEventDraft,
  EMPTY_STATE_EVENT_DRAFT,
  STATE_EVENT_FORM_FIELDS,
  STATE_EVENT_TYPE_OPTIONS,
  type StateEventDraft,
} from "./state-event-draft";

export interface StateEventTimelineProps {
  readonly events: StateEventStream;
  readonly targetCharacterId: string;
  readonly currentNarrativeOrder: number;
  readonly disabled?: boolean;
  readonly onAddEvent: (event: StateEvent) => void;
  readonly onDeleteEvent: (eventId: string) => void;
}

export function StateEventTimeline({
  events,
  targetCharacterId,
  currentNarrativeOrder,
  disabled = false,
  onAddEvent,
  onDeleteEvent,
}: StateEventTimelineProps) {
  const [draft, setDraft] = useState<StateEventDraft>({
    ...EMPTY_STATE_EVENT_DRAFT,
    narrativeOrderText: String(currentNarrativeOrder),
  });
  const [showForm, setShowForm] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const groupedEvents = groupStateEventsByNarrativeOrder(events);
  const contradictionsByEventId = collectEventContradictions(events);
  const fields = STATE_EVENT_FORM_FIELDS[draft.eventType];

  const submitDraft = () => {
    if (targetCharacterId.trim().length === 0) {
      setValidationError("请先选择角色再新增状态事件");
      return;
    }
    const builtEvent = buildStateEventDraft(targetCharacterId, draft);
    if (builtEvent === null) {
      setValidationError("叙事顺序或事件字段不合法，请检查填写内容");
      return;
    }
    setValidationError(null);
    onAddEvent(builtEvent);
    setDraft({ ...EMPTY_STATE_EVENT_DRAFT, narrativeOrderText: draft.narrativeOrderText });
    setShowForm(false);
  };

  return (
    <section className="xi-character-section" aria-label="状态事件流">
      <div className="xi-character-section__heading">
        <h4>状态事件流</h4>
        <button type="button" disabled={disabled} onClick={() => setShowForm(!showForm)}>
          {showForm ? "收起新增表单" : "新增状态事件"}
        </button>
      </div>
      <p className="xi-character-hint">
        事件按叙事位置锚定；当前即时状态在第 {currentNarrativeOrder} 个叙事位置求值。
      </p>

      {showForm && (
        <form
          className="xi-character-inline-form"
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();
            submitDraft();
          }}
        >
          <div className="xi-character-form-row">
            <label>
              叙事顺序
              <input
                type="number"
                min={0}
                step={1}
                value={draft.narrativeOrderText}
                disabled={disabled}
                onChange={(event) =>
                  setDraft({ ...draft, narrativeOrderText: event.target.value })
                }
              />
            </label>
            <label>
              事件类型
              <select
                value={draft.eventType}
                disabled={disabled}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    eventType: event.target.value as StateEventDraft["eventType"],
                  })
                }
              >
                {STATE_EVENT_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {fields.map((field) => (
            <label key={field.key}>
              {field.label}
              <input
                type="text"
                value={draft[field.key]}
                disabled={disabled}
                placeholder={field.placeholder}
                onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
              />
            </label>
          ))}
          {validationError !== null && (
            <p className="xi-character-warning" role="alert">
              {validationError}
            </p>
          )}
          <div className="xi-character-actions">
            <button type="submit" disabled={disabled}>
              确认新增状态事件
            </button>
            <button type="button" disabled={disabled} onClick={() => setShowForm(false)}>
              取消
            </button>
          </div>
        </form>
      )}

      {groupedEvents.length === 0 ? (
        <p className="xi-character-hint">暂无状态事件</p>
      ) : (
        <ol className="xi-character-timeline">
          {groupedEvents.map((group) => (
            <li key={group.narrativeOrder} className="xi-character-timeline__group">
              <h5>叙事位置 {group.narrativeOrder}</h5>
              <ul>
                {group.events.map((stateEvent) => {
                  const eventContradictions = contradictionsByEventId.get(stateEvent.id) ?? [];
                  const isAlreadyApplied = stateEvent.narrativeOrder <= currentNarrativeOrder;
                  return (
                    <li key={stateEvent.id} className="xi-character-timeline__event">
                      <div className="xi-character-actions">
                        <span className="xi-character-badge">
                          {STATE_EVENT_TYPE_LABELS[stateEvent.type]}
                        </span>
                        <span>{describeStateEvent(stateEvent)}</span>
                        <span className="xi-character-hint">
                          {isAlreadyApplied ? "已计入即时状态" : "尚未发生"}
                        </span>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onDeleteEvent(stateEvent.id)}
                        >
                          删除
                        </button>
                      </div>
                      {eventContradictions.length > 0 && (
                        <ul className="xi-character-warning-list" role="alert">
                          {eventContradictions.map((contradiction, index) => (
                            <li key={`${contradiction.eventId}-${index}`}>
                              冲突告警：{contradiction.reason}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
