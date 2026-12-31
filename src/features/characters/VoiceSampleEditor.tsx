import { useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { VoiceSample, VoiceSampleLibrary } from "../../core/character/character-card";
import { VOICE_EMOTION_LABELS } from "./character-card-view";
import {
  EMPTY_VOICE_SAMPLE_DRAFT,
  getVoiceSampleHints,
  VOICE_SAMPLE_EMOTION_OPTIONS,
  type VoiceSampleDraft,
} from "./voice-sample-list";

export interface VoiceSampleEditorProps {
  readonly library: VoiceSampleLibrary;
  readonly disabled?: boolean;
  readonly onChange: (nextLibrary: VoiceSampleLibrary) => void;
}

interface SampleGroupProps {
  readonly title: string;
  readonly samples: readonly VoiceSample[];
  readonly isPositiveExample: boolean;
  readonly disabled: boolean;
  readonly onAdd: (draft: VoiceSampleDraft) => void;
  readonly onUpdate: (sampleId: string, draft: VoiceSampleDraft) => void;
  readonly onDelete: (sampleId: string) => void;
}

function VoiceSampleGroup({
  title,
  samples,
  isPositiveExample,
  disabled,
  onAdd,
  onUpdate,
  onDelete,
}: SampleGroupProps) {
  const [draft, setDraft] = useState<VoiceSampleDraft>({
    ...EMPTY_VOICE_SAMPLE_DRAFT,
    isPositiveExample,
  });
  const [editingSampleId, setEditingSampleId] = useState<string | null>(null);

  const submitDraft = () => {
    const trimmedText = draft.text.trim();
    if (trimmedText.length === 0) {
      return;
    }
    const normalizedDraft: VoiceSampleDraft = {
      ...draft,
      text: trimmedText,
      context: draft.context.trim(),
      group: draft.group.trim(),
    };
    if (editingSampleId !== null) {
      onUpdate(editingSampleId, normalizedDraft);
      setEditingSampleId(null);
    } else {
      onAdd(normalizedDraft);
    }
    setDraft({ ...EMPTY_VOICE_SAMPLE_DRAFT, isPositiveExample });
  };

  const startEditing = (sample: VoiceSample) => {
    setEditingSampleId(sample.id);
    setDraft({
      text: sample.text,
      context: sample.context,
      emotion: sample.emotion,
      group: sample.group,
      isPositiveExample: sample.isPositiveExample,
    });
  };

  const cancelEditing = () => {
    setEditingSampleId(null);
    setDraft({ ...EMPTY_VOICE_SAMPLE_DRAFT, isPositiveExample });
  };

  return (
    <div className="xi-character-section__block">
      <h5>
        {title}（{samples.length}）
      </h5>
      {samples.length === 0 ? (
        <p className="xi-character-hint">暂无{title}</p>
      ) : (
        <ul className="xi-character-sample-list">
          {samples.map((sample) => (
            <li key={sample.id} className="xi-character-sample">
              {editingSampleId === sample.id ? (
                <div className="xi-character-sample__editor">
                  <label>
                    台词
                    <textarea
                      rows={2}
                      value={draft.text}
                      disabled={disabled}
                      onChange={(event) => setDraft({ ...draft, text: event.target.value })}
                    />
                  </label>
                  <label>
                    语境
                    <input
                      type="text"
                      value={draft.context}
                      disabled={disabled}
                      onChange={(event) => setDraft({ ...draft, context: event.target.value })}
                    />
                  </label>
                  <label>
                    情绪
                    <select
                      value={draft.emotion}
                      disabled={disabled}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          emotion: event.target.value as VoiceSampleDraft["emotion"],
                        })
                      }
                    >
                      {VOICE_SAMPLE_EMOTION_OPTIONS.map(([emotion, label]) => (
                        <option key={emotion} value={emotion}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    分组
                    <input
                      type="text"
                      value={draft.group}
                      disabled={disabled}
                      onChange={(event) => setDraft({ ...draft, group: event.target.value })}
                    />
                  </label>
                  <div className="xi-character-actions">
                    <button type="button" disabled={disabled} onClick={submitDraft}>
                      保存样本
                    </button>
                    <button type="button" disabled={disabled} onClick={cancelEditing}>
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <blockquote>{sample.text}</blockquote>
                  <p className="xi-character-hint">
                    {sample.context || "未填语境"} · {VOICE_EMOTION_LABELS[sample.emotion]}
                    {sample.group ? ` · ${sample.group}` : ""}
                  </p>
                  <div className="xi-character-actions">
                    <button type="button" disabled={disabled} onClick={() => startEditing(sample)}>
                      编辑
                    </button>
                    <button type="button" disabled={disabled} onClick={() => onDelete(sample.id)}>
                      删除
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editingSampleId === null && (
        <div className="xi-character-inline-form">
          <label>
            台词
            <textarea
              rows={2}
              value={draft.text}
              disabled={disabled}
              placeholder="一句这就是他会说的话"
              onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            />
          </label>
          <div className="xi-character-form-row">
            <label>
              语境
              <input
                type="text"
                value={draft.context}
                disabled={disabled}
                onChange={(event) => setDraft({ ...draft, context: event.target.value })}
              />
            </label>
            <label>
              情绪
              <select
                value={draft.emotion}
                disabled={disabled}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    emotion: event.target.value as VoiceSampleDraft["emotion"],
                  })
                }
              >
                {VOICE_SAMPLE_EMOTION_OPTIONS.map(([emotion, label]) => (
                  <option key={emotion} value={emotion}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              分组
              <input
                type="text"
                value={draft.group}
                disabled={disabled}
                onChange={(event) => setDraft({ ...draft, group: event.target.value })}
              />
            </label>
          </div>
          <div className="xi-character-actions">
            <button
              type="button"
              disabled={disabled || draft.text.trim().length === 0}
              onClick={submitDraft}
            >
              新增{title}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function VoiceSampleEditor({ library, disabled = false, onChange }: VoiceSampleEditorProps) {
  const hints = getVoiceSampleHints(library);

  const addSample = (draft: VoiceSampleDraft) => {
    const newSample: VoiceSample = {
      id: uuidv7(),
      text: draft.text,
      isPositiveExample: draft.isPositiveExample,
      context: draft.context,
      addresseeIds: [],
      emotion: draft.emotion,
      group: draft.group,
    };
    onChange(
      draft.isPositiveExample
        ? {
            ...library,
            positiveSamples: [...library.positiveSamples, newSample],
          }
        : {
            ...library,
            negativeSamples: [...library.negativeSamples, newSample],
          },
    );
  };

  const updateSample = (sampleId: string, draft: VoiceSampleDraft) => {
    const patchSample = (sample: VoiceSample): VoiceSample =>
      sample.id === sampleId
        ? {
            ...sample,
            text: draft.text,
            context: draft.context,
            emotion: draft.emotion,
            group: draft.group,
          }
        : sample;
    onChange(
      draft.isPositiveExample
        ? {
            ...library,
            positiveSamples: library.positiveSamples.map(patchSample),
          }
        : {
            ...library,
            negativeSamples: library.negativeSamples.map(patchSample),
          },
    );
  };

  const deleteSample = (sampleId: string) => {
    onChange({
      ...library,
      positiveSamples: library.positiveSamples.filter((sample) => sample.id !== sampleId),
      negativeSamples: library.negativeSamples.filter((sample) => sample.id !== sampleId),
    });
  };

  return (
    <section className="xi-character-section" aria-label="台词样本库">
      <h4>台词样本库</h4>
      {hints.length > 0 && (
        <ul className="xi-character-warning-list" role="status" aria-label="台词样本提示">
          {hints.map((hint) => (
            <li key={hint.kind}>
              <span className="xi-character-badge">{hint.label}</span>
              <span className="xi-numeric">正例 {library.positiveSamples.length} · 反例 {library.negativeSamples.length}</span>
              <span>{hint.message}</span>
            </li>
          ))}
        </ul>
      )}
      <VoiceSampleGroup
        title="正例"
        samples={library.positiveSamples}
        isPositiveExample={true}
        disabled={disabled}
        onAdd={addSample}
        onUpdate={updateSample}
        onDelete={deleteSample}
      />
      <VoiceSampleGroup
        title="反例"
        samples={library.negativeSamples}
        isPositiveExample={false}
        disabled={disabled}
        onAdd={addSample}
        onUpdate={updateSample}
        onDelete={deleteSample}
      />
    </section>
  );
}
