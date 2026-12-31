import { v7 as uuidv7 } from 'uuid';
import { listDefaultTaskSlots } from '../../core/ai/task-slots';
import { CharacterCardSchema, type CharacterCard } from '../../core/character/character-card';
import type { StateEventStream } from '../../core/character/state-event-stream';
import type { ContextSnapshot } from '../../core/context/context-snapshot';
import { FormatPresetSchema, type FormatPreset } from '../../core/manuscript/format-preset';

export const DEFAULT_FORMAT_PRESET: FormatPreset = FormatPresetSchema.parse({
  presetId: 'film-screenplay',
  displayName: '电影长片',
  mode: 'screenplay',
  lineElements: [
    {
      elementId: 'scene_heading',
      displayName: '场景标题',
      indentLeft: 0,
      indentRight: 0,
      uppercaseRule: 'always',
      fontStyle: {
        fontFamily: 'Courier New',
        fontSizePt: 12,
        bold: true,
        italic: false,
        underline: false,
        lineSpacing: 1.2,
        spaceBeforePt: 12,
        spaceAfterPt: 6,
      },
      recognitionRule: {
        matchesScenePathHint: false,
        requiresPreviousBlankLine: true,
        requiresFollowingNonBlankLine: true,
        excludesTrailingColon: true,
        excludesCjkPunctuation: false,
        rejectsAllUppercaseLatin: false,
      },
      cssClass: 'line-scene-heading',
    },
  ],
  transitions: { Enter: [], Tab: [], 'Shift+Enter': [] },
  numbering: { autoNumber: false, formatTemplate: '', targetElementId: 'scene_heading', startAt: 1 },
  duration: {},
  levelLabels: { act: '幕', sequence: '场次', scene: '场景' },
  exportMapping: {
    fountainElementName: {},
    fdxParagraphType: {},
    csvColumns: [],
    cssClassPrefix: 'xi-line-',
  },
});

export const DEFAULT_CHARACTER_CARDS: readonly CharacterCard[] = [
  CharacterCardSchema.parse({
    id: uuidv7(),
    version: 1,
    canonicalName: '示例角色',
    displayName: '示例角色',
    reading: '',
    aliasTable: [],
    identityLayer: {
      gender: '',
      age: '',
      appearance: '',
      voice: '',
      occupation: '',
      affiliation: '',
      firstAppearanceSceneId: null,
      importance: 'supporting',
    },
    psychologyLayer: {},
    behaviorLayer: {},
    voiceSampleLibrary: {
      positiveSamples: [
        { id: uuidv7(), text: '示例台词一', isPositiveExample: true },
        { id: uuidv7(), text: '示例台词二', isPositiveExample: true },
        { id: uuidv7(), text: '示例台词三', isPositiveExample: true },
      ],
      negativeSamples: [],
    },
    relationLayer: [],
    freeNotes: {},
    addressDictionary: {},
  }),
];

export const DEFAULT_STATE_EVENTS: StateEventStream = [];

export const DEFAULT_TASK_SLOTS = listDefaultTaskSlots();

export const DEFAULT_AVAILABLE_MODELS: readonly string[] = [];

export const DEFAULT_CONTEXT_SNAPSHOT: ContextSnapshot = {
  snapshotId: 'empty-context',
  modelId: '',
  tokenBudget: 0,
  includedSegments: [],
  excludedSegmentIds: [],
  excludedSegments: [],
  reservedOutputTokens: 0,
};
