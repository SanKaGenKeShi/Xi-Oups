import { useState } from 'react';
import {
  scoreDialogueVoiceConsistency,
  type DialoguePolishTask,
  type VoiceConsistencyInput,
  type VoiceConsistencyScore,
} from '../../core/ai/dialogue-polish';
import type { SuggestionBlock } from '../../core/diff/suggestion-block';
import { SuggestionReviewPane } from './suggestion-review';

export interface DialoguePolishReviewProps {
  readonly task: DialoguePolishTask;
  readonly score: VoiceConsistencyScore;
  readonly disabled?: boolean;
  readonly onCandidateSelected?: (candidate: string, score: VoiceConsistencyScore) => void;
  readonly onSubmitCandidateAsSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onLocalError?: (message: string) => void;
}

export interface CandidateVoiceScore {
  readonly candidate: string;
  readonly score: VoiceConsistencyScore;
  readonly levelLabel: '高' | '中' | '低';
}

const SCORE_HIGH_THRESHOLD = 70;
const SCORE_MID_THRESHOLD = 40;

export function scoreCandidateUtterances(
  input: VoiceConsistencyInput,
  candidates: readonly string[],
): readonly CandidateVoiceScore[] {
  return candidates.map((candidate) => {
    const score = scoreDialogueVoiceConsistency({ ...input, candidateUtterance: candidate });
    const levelLabel = score.score >= SCORE_HIGH_THRESHOLD ? '高' : score.score >= SCORE_MID_THRESHOLD ? '中' : '低';
    return { candidate, score, levelLabel };
  });
}

export function DialoguePolishReview({
  task,
  score,
  disabled = false,
  onCandidateSelected,
  onSubmitCandidateAsSuggestion,
  onLocalError,
}: DialoguePolishReviewProps) {
  const [selectedCandidate, setSelectedCandidate] = useState<string | null>(null);

  const candidateScores = scoreCandidateUtterances(
    {
      characterId: task.characterId,
      characterName: task.characterName,
      candidateUtterance: task.originalUtterance,
      positiveSamples: task.positiveSamples,
      negativeSamples: task.negativeSamples,
    },
    task.candidateUtterances,
  );

  const scoreBadgeClass =
    score.score >= SCORE_HIGH_THRESHOLD
      ? 'interaction-pane__badge--low'
      : score.score >= SCORE_MID_THRESHOLD
        ? 'review-ui__badge--warning'
        : 'interaction-pane__badge--high';

  const buildSuggestion = (candidate: string): SuggestionBlock => ({
    id: `dialogue-polish-${task.operationId}`,
    sceneId: task.operationId,
    originalText: task.originalUtterance,
    suggestedText: candidate,
    segments: [],
    status: 'pending',
    origin: 'ai',
    snapshotBeforeAcceptance: null,
    acceptedText: null,
  });

  return (
    <section className="interaction-pane" aria-label="对白打磨与口吻一致性">
      <header className="interaction-pane__header">
        <h3>F8.5 对白打磨</h3>
        <span className={`interaction-pane__badge ${scoreBadgeClass}`}>
          口吻一致性 <span className="xi-numeric">{score.score}</span> / <span className="xi-numeric">100</span> ·{' '}
          {score.score >= SCORE_HIGH_THRESHOLD ? '高' : score.score >= SCORE_MID_THRESHOLD ? '中' : '低'}
        </span>
      </header>

      <div className="interaction-pane__section">
        <h4>{task.characterName} · 原句与评分依据</h4>
        <p className="interaction-pane__hint">原句：{task.originalUtterance}</p>
        <p className="interaction-pane__hint">
          正例样本 <span className="xi-numeric">{task.positiveSamples.length}</span> · 反例样本 <span className="xi-numeric">{task.negativeSamples.length}</span> · 候选台词 <span className="xi-numeric">{task.candidateUtterances.length}</span> · 平均句长 <span className="xi-numeric">{score.averageSentenceLength.toFixed(1)}</span> 字
        </p>
        <p className="interaction-pane__hint">
          命中正例 <span className="xi-numeric">{score.matchedPositiveSampleIds.length}</span> · 命中反例 <span className="xi-numeric">{score.matchedNegativeSampleIds.length}</span> · 原因码 <span className="xi-numeric">{score.reasonCodes.join('、') || '无'}</span>
        </p>
      </div>

      <div className="interaction-pane__section">
        <h4>候选台词审阅</h4>
        <ul className="review-queue-pane__list">
          {candidateScores.map((entry, index) => {
            const isSelected = selectedCandidate === entry.candidate;
            return (
              <li key={`${index}-${entry.candidate}`}>
                <p>{entry.candidate}</p>
                <div className="interaction-pane__actions">
                  <span className={`interaction-pane__badge${entry.levelLabel === '高' ? ' interaction-pane__badge--low' : entry.levelLabel === '中' ? ' review-ui__badge--warning' : ' interaction-pane__badge--high'}`}>
                    口吻 {entry.levelLabel} · <span className="xi-numeric">{entry.score.score}</span>
                  </span>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedCandidate(entry.candidate);
                      onCandidateSelected?.(entry.candidate, entry.score);
                    }}
                  >
                    {isSelected ? '已选候选' : '选择候选'}
                  </button>
                  {onSubmitCandidateAsSuggestion !== undefined && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onSubmitCandidateAsSuggestion(buildSuggestion(entry.candidate))}
                    >
                      转建议块审阅
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {selectedCandidate !== null && (
        <SuggestionReviewPane
          suggestion={buildSuggestion(selectedCandidate)}
          disabled={disabled}
          onAccept={(suggestion, acceptedText) =>
            onLocalError?.(`候选台词须经上层采纳流程先留快照：${acceptedText}（${suggestion.id}）`)
          }
          onReject={() => setSelectedCandidate(null)}
          onPartialAccept={() => onLocalError?.('对白候选不支持逐段部分采纳')}
        />
      )}
    </section>
  );
}
