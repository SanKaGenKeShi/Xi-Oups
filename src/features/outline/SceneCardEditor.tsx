import { useEffect, useState } from 'react';
import type { SceneCard, TensionLevel } from '../../core/outline/scene-card';
import type { StructureNode } from '../../core/workspace/project-model';
import { formatStoryTimeLabel } from './outline-helpers';
import './outline-ui.css';

export interface CharacterOption {
  readonly characterId: string;
  readonly canonicalName: string;
}

export interface SceneCardEditorProps {
  readonly card: SceneCard | null;
  readonly sceneNode: StructureNode | null;
  readonly characterOptions: readonly CharacterOption[];
  readonly onChange: (updatedCard: SceneCard) => void;
  readonly onExpandToManuscript: (card: SceneCard) => void;
  readonly disabled?: boolean;
}

const TENSION_OPTIONS: readonly TensionLevel[] = [1, 2, 3, 4, 5];

function storyTimeToInputValue(card: SceneCard | null): string {
  if (card === null || card.storyTime === null) {
    return '';
  }
  return typeof card.storyTime === 'string' ? card.storyTime : formatStoryTimeLabel(card.storyTime);
}

function updateCardField<FieldName extends keyof SceneCard>(
  card: SceneCard,
  fieldName: FieldName,
  fieldValue: SceneCard[FieldName],
  onChange: (updatedCard: SceneCard) => void,
): void {
  onChange({ ...card, [fieldName]: fieldValue });
}

export function SceneCardEditor({
  card,
  sceneNode,
  characterOptions,
  onChange,
  onExpandToManuscript,
  disabled = false,
}: SceneCardEditorProps) {
  const [storyTimeText, setStoryTimeText] = useState(() => storyTimeToInputValue(card));
  useEffect(() => {
    setStoryTimeText(storyTimeToInputValue(card));
  }, [card]);

  if (card === null) {
    return (
      <section className="outline-pane scene-card-editor" aria-label="场景卡">
        <header className="outline-pane__header">
          <h3>场景卡</h3>
        </header>
        <p className="outline-pane__hint">请在结构树中选中一个场景单元</p>
      </section>
    );
  }

  const presentCharacterIds = new Set(card.presentCharacterIds);

  const togglePresentCharacter = (characterId: string) => {
    const nextPresentIds = presentCharacterIds.has(characterId)
      ? card.presentCharacterIds.filter((candidate) => candidate !== characterId)
      : [...card.presentCharacterIds, characterId];
    const nextViewpointId =
      card.viewpointCharacterId !== null && !nextPresentIds.includes(card.viewpointCharacterId)
        ? null
        : card.viewpointCharacterId;
    onChange({ ...card, presentCharacterIds: nextPresentIds, viewpointCharacterId: nextViewpointId });
  };

  const updateViewpoint = (characterId: string) => {
    const nextViewpointId = characterId === '' ? null : characterId;
    const nextPresentIds =
      nextViewpointId !== null && !presentCharacterIds.has(nextViewpointId)
        ? [...card.presentCharacterIds, nextViewpointId]
        : card.presentCharacterIds;
    onChange({ ...card, viewpointCharacterId: nextViewpointId, presentCharacterIds: nextPresentIds });
  };

  const renderTextField = (
    fieldName: 'location' | 'goal' | 'conflict' | 'turningPoint' | 'emotionalTone' | 'transition' | 'hook',
    label: string,
    multiline = false,
  ) => (
    <div className="scene-card-editor__field" key={fieldName}>
      <label htmlFor={`scene-card-${fieldName}`}>{label}</label>
      {multiline ? (
        <textarea
          id={`scene-card-${fieldName}`}
          value={card[fieldName]}
          disabled={disabled}
          onChange={(changeEvent) =>
            updateCardField(card, fieldName, changeEvent.target.value, onChange)
          }
        />
      ) : (
        <input
          id={`scene-card-${fieldName}`}
          type="text"
          value={card[fieldName]}
          disabled={disabled}
          onChange={(changeEvent) =>
            updateCardField(card, fieldName, changeEvent.target.value, onChange)
          }
        />
      )}
    </div>
  );

  return (
    <section className="outline-pane scene-card-editor" aria-label="场景卡">
      <div>
        <header className="outline-pane__header">
          <h3>场景卡{sceneNode !== null ? ` · ${sceneNode.displayTitle}` : ''}</h3>
          <span className="outline-pane__hint">按叙事顺序锚定，正文真源由此展开</span>
        </header>

        <div className="scene-card-editor__fields">
          <div className="scene-card-editor__field">
            <label htmlFor="scene-card-viewpoint">视点人物</label>
            <select
              id="scene-card-viewpoint"
              value={card.viewpointCharacterId ?? ''}
              disabled={disabled}
              onChange={(changeEvent) => updateViewpoint(changeEvent.target.value)}
            >
              <option value="">未指定</option>
              {characterOptions.map((option) => (
                <option key={option.characterId} value={option.characterId}>
                  {option.canonicalName}
                </option>
              ))}
            </select>
          </div>

          <div className="scene-card-editor__field">
            <label htmlFor="scene-card-story-time">故事时间</label>
            <input
              id="scene-card-story-time"
              type="text"
              value={storyTimeText}
              disabled={disabled}
              placeholder="如「第一日·黄昏」"
              onChange={(changeEvent) => {
                const nextText = changeEvent.target.value;
                setStoryTimeText(nextText);
                updateCardField(card, 'storyTime', nextText.trim() === '' ? null : nextText.trim(), onChange);
              }}
            />
          </div>

          {renderTextField('location', '地点')}

          <div className="scene-card-editor__field">
            <span>在场角色</span>
            {characterOptions.length === 0 ? (
              <span className="outline-pane__hint">暂无角色卡</span>
            ) : (
              <div className="scene-card-editor__tension">
                {characterOptions.map((option) => (
                  <label key={option.characterId}>
                    <input
                      type="checkbox"
                      checked={presentCharacterIds.has(option.characterId)}
                      disabled={disabled}
                      onChange={() => togglePresentCharacter(option.characterId)}
                    />
                    {option.canonicalName}
                  </label>
                ))}
              </div>
            )}
          </div>

          {renderTextField('goal', '目标', true)}
          {renderTextField('conflict', '冲突', true)}
          {renderTextField('turningPoint', '转折', true)}
          {renderTextField('emotionalTone', '情绪基调')}
          {renderTextField('transition', '衔接')}
          {renderTextField('hook', '钩子', true)}

          <div className="scene-card-editor__field">
            <label htmlFor="scene-card-tension">张力（1–5）</label>
            <select
              id="scene-card-tension"
              value={card.tension}
              disabled={disabled}
              onChange={(changeEvent) =>
                updateCardField(
                  card,
                  'tension',
                  Number(changeEvent.target.value) as TensionLevel,
                  onChange,
                )
              }
            >
              {TENSION_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="outline-pane__actions">
          <button
            type="button"
            disabled={disabled || card.summary.trim() === ''}
            onClick={() => onExpandToManuscript(card)}
          >
            展开成正文
          </button>
        </div>
      </div>

      <aside className="scene-card-editor__summary" aria-label="场景摘要常驻侧栏">
        <h4>摘要（常驻）</h4>
        <div className="scene-card-editor__field">
          <label htmlFor="scene-card-summary">场景摘要</label>
          <textarea
            id="scene-card-summary"
            value={card.summary}
            disabled={disabled}
            onChange={(changeEvent) =>
              updateCardField(card, 'summary', changeEvent.target.value, onChange)
            }
          />
        </div>
        <p className="outline-pane__hint">故事时间：{formatStoryTimeLabel(card.storyTime)}</p>
        <p className="outline-pane__hint">地点：{card.location || '未设定'}</p>
      </aside>
    </section>
  );
}
