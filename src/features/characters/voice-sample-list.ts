import type { VoiceSampleEmotion } from "../../core/character/character-card";
import { evaluateVoiceSampleReadiness, VOICE_EMOTION_LABELS } from "./character-card-view";

export interface VoiceSampleDraft {
  readonly text: string;
  readonly context: string;
  readonly emotion: VoiceSampleEmotion;
  readonly group: string;
  readonly isPositiveExample: boolean;
}

export const EMPTY_VOICE_SAMPLE_DRAFT: VoiceSampleDraft = {
  text: "",
  context: "",
  emotion: "neutral",
  group: "",
  isPositiveExample: true,
};

export const VOICE_SAMPLE_EMOTION_OPTIONS = Object.entries(VOICE_EMOTION_LABELS) as [
  VoiceSampleEmotion,
  string,
][];

export { evaluateVoiceSampleReadiness };
export { getVoiceSampleHints } from './character-card-hub';
export type { VoiceSampleHint } from './character-card-hub';
