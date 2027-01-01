import { useState } from 'react';
import {
  formatDialoguePolishSuggestions,
  type DialoguePolishPromptRequest,
  type DialogueSample as DomainDialogueSample,
  type VoiceConsistencyScore,
} from '../../core/ai/dialogue-polish';
import type { SuggestionBlock } from '../../core/diff/suggestion-block';

export interface DialoguePolishReviewProps {
  readonly request: DialoguePolishPromptRequest;
  readonly positiveSamples: readonly VoiceSampleInjectionDisplay[];
  readonly negativeSamples: readonly VoiceSampleInjectionDisplay[];
  readonly onSubmitCandidateAsSuggestion?: (suggestion: SuggestionBlock) => void;
  readonly onLocalError?: (message: string) => void;
  readonly disabled?: boolean;
}

export interface VoiceSampleInjectionDisplay {
  readonly sampleId: string;
  readonly utterance: string;
  readonly context: string | null;
  readonly emotion: string | null;
}

export interface ScoredDialogueCandidate {
  readonly candidateId: string;
  readonly candidateUtterance: string;
  readonly voiceScore: VoiceConsistencyScore;
  readonly status: 'pending_confirmation';
  readonly canWriteSourceOfTruth: false;
}

const SCORE_HIGH_THRESHOLD = 70;
const SCORE_MID_THRESHOLD = 40;

export function toDialogueSamples(
  entries: readonly VoiceSampleInjectionDisplay[],
  polarity: 'positive' | 'negative',
  characterId: string,
  characterName: string,
): DomainDialogueSample[] {
  return entries.map((entry) => ({
    sampleId: entry.sampleId,
    characterId,
    characterName,
    polarity,
    utterance: entry.utterance,
    sceneAnchor: entry.context,
    note: entry.emotion === null ? null : `情绪：${entry.emotion}`,
  }));
}

export function scoreDialoguePolishCandidates(
  request: DialoguePolishPromptRequest,
  candidateUtterances: readonly string[],
): readonly ScoredDialogueCandidate[] {
  const bundle = formatDialoguePolishSuggestions(request, candidateUtterances);
  return bundle.candidates.map((candidate) => ({
    candidateId: candidate.candidateId,
    candidateUtterance: candidate.candidateUtterance,
    voiceScore: candidate.voiceScore,
    status: 'pending_confirmation',
    canWriteSourceOfTruth: false,
  }));
}

function describeScoreLevel(score: number): '高' | '中' | '低' {
  return score >= SCORE_HIGH_THRESHOLD ? '高' : score >= SCORE_MID_THRESHOLD ? '中' : '低';
}

export function DialoguePolishReview({
  request,
  positiveSamples,
  negativeSamples,
  onSubmitCandidateAsSuggestion,
  onLocalError,
  disabled = false,
}: DialoguePolishReviewProps) {
  const [candidateText, setCandidateText] = useState('');
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);

  const positiveDomainSamples = toDialogueSamples(
    positiveSamples,
    'positive',
    request.characterId,
    request.characterName,
  );
  const negativeDomainSamples = toDialogueSamples(
    negativeSamples,
    'negative',
    request.characterId,
    request.characterName,
  );
  const injectionRequest: DialoguePolishPromptRequest = {
    ...request,
    voiceSamples: [...positiveDomainSamples, ...negativeDomainSamples].map((sample) => ({
      sampleId: sample.sampleId,
      characterId: sample.characterId,
      characterName: sample.characterName,
      polarity: sample.polarity,
      utterance: sample.utterance,
      context: sample.sceneAnchor,
      emotion: sample.note,
    })),
  };

  const candidates = candidateText.trim().length === 0
    ? []
    : scoreDialoguePolishCandidates(
        injectionRequest,
        candidateText.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0),
      );

  const buildSuggestion = (candidate: ScoredDialogueCandidate): SuggestionBlock => ({
    id: candidate.candidateId,
    sceneId: request.operationId,
    originalText: request.originalUtterance,
    suggestedText: candidate.candidateUtterance,
    segments: [],
    status: 'pending',
    origin: 'ai',
    snapshotBeforeAcceptance: null,
    acceptedText: null,
  });

  return (
    <section className="ai-ui" aria-label="F8.5 对白打磨与台词样本注入">
      <div className="ai-ui__section">
        <div className="ai-ui__section-header">
          <h3>F8.5 台词样本注入与对白打磨</h3>
          <span className="ai-ui__badge ai-ui__badge--within">待确认 · 不写真源</span>
        </div>
        <p className="ai-ui__hint">
          角色：{request.characterName} · 正例样本 <span className="xi-numeric">{positiveDomainSamples.length}</span> · 反例样本 <span className="xi-numeric">{negativeDomainSamples.length}</span>
        </p>
        <p className="ai-ui__hint">原句：{request.originalUtterance}</p>
        <label className="ai-ui__hint" htmlFor="dialogue-polish-candidates">
          每行一条候选台词
        </label>
        <textarea
          id="dialogue-polish-candidates"
          rows={4}
          value={candidateText}
          disabled={disabled}
          onChange={(event) => setCandidateText(event.target.value)}
        />
        {candidates.length > 0 && (
          <ul className="ai-ui__list">
            {candidates.map((candidate) => {
              const level = describeScoreLevel(candidate.voiceScore.score);
              return (
                <li className="ai-ui__item" key={candidate.candidateId}>
                  <div className="ai-ui__item-header">
                    <span>{candidate.candidateUtterance}</span>
                    <span className="ai-ui__badge ai-ui__badge--within">
                      口吻 {level} · <span className="xi-numeric">{candidate.voiceScore.score}</span> / 100 · 待确认
                    </span>
                  </div>
                  <div className="ai-ui__actions">
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={selectedCandidateId === candidate.candidateId}
                      onClick={() => setSelectedCandidateId(candidate.candidateId)}
                    >
                      {selectedCandidateId === candidate.candidateId ? '已选候选' : '选择候选'}
                    </button>
                    <button
                      type="button"
                      disabled={disabled || onSubmitCandidateAsSuggestion === undefined}
                      onClick={() => {
                        try {
                          const suggestion = buildSuggestion(candidate);
                          onSubmitCandidateAsSuggestion?.(suggestion);
                        } catch (error) {
                          onLocalError?.(error instanceof Error ? error.message : String(error));
                        }
                      }}
                    >
                      转建议块审阅
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
