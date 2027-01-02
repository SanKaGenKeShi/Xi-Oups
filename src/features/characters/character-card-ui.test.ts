import { describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import { CharacterCardSchema, type CharacterCard } from '../../core/character/character-card';
import type { StateEvent } from '../../core/character/state-event-stream';
import {
  buildDerivedCharacterCard,
  CHARACTER_TEMPLATE_PRESETS,
  CHARACTER_TEMPLATE_PRESET_BY_KIND,
  collectVoiceSampleHints,
  countGlobalRenameOccurrences,
  createGlobalRenamePlanFromCards,
  getVoiceSampleHints,
  isValidColorValue,
  isValidReferenceImageUrl,
  summarizeCharacterHealth,
  validateGlobalRenameRequest,
} from './character-card-hub';
import { buildStateEventDraft } from './state-event-draft';
import {
  evaluateVoiceSampleReadiness,
  filterCharacterCards,
  findAliasConflicts,
  groupStateEventsByNarrativeOrder,
  matchesCharacterSearch,
  sortStateEventsByNarrativeOrder,
} from './character-card-view';

function createShenYanCard(overrides: Partial<CharacterCard> = {}): CharacterCard {
  const card: CharacterCard = {
    id: uuidv7(),
    version: 1,
    canonicalName: '沈砚',
    displayName: '沈砚',
    reading: 'shěn yàn',
    aliasTable: [
      {
        id: uuidv7(),
        text: '沈小砚',
        type: 'nickname',
        usagePeriod: { startStoryTimeKeyId: null, endStoryTimeKeyId: null, description: '' },
        userScope: { characterIds: [], includesNarrator: false, description: '' },
        tone: '亲昵',
      },
    ],
    identityLayer: {
      gender: '男',
      age: '二十八岁',
      appearance: '清瘦',
      voice: '低沉',
      occupation: '案卷修撰',
      affiliation: '藏书阁',
      firstAppearanceSceneId: null,
      importance: 'protagonist',
    },
    psychologyLayer: {
      coreDesire: '查清旧案',
      surfaceGoal: '找回卷宗',
      fear: '被认出',
      valuePriorities: ['真相'],
      personalityDimensions: [],
      characterArc: '',
      innerConflict: '',
      trauma: '',
    },
    behaviorLayer: {
      verbalTics: [],
      dictionLevel: '书面语',
      sentencePreferences: '短句',
      forbiddenWords: [],
      habitualActions: [],
      reactionUnderPressure: '',
      decisionPattern: '',
      knowledgeBoundary: { knows: ['卷宗编号'], doesNotKnow: [], mistakenlyBelieves: [] },
      abilityBoundary: { strengths: [], limitations: [] },
    },
    voiceSampleLibrary: {
      positiveSamples: [0, 1, 2].map((sampleIndex) => ({
        id: uuidv7(),
        text: `正例台词 ${sampleIndex + 1}`,
        isPositiveExample: true,
        context: '审讯室',
        addresseeIds: [],
        emotion: 'calm',
        group: '',
      })),
      negativeSamples: [],
    },
    relationLayer: [],
    freeNotes: { text: '', referenceImages: [], colorPalette: [], moodWords: [] },
    addressDictionary: { selfAddresses: [], addresseeAddresses: [] },
  };
  return { ...card, ...overrides };
}

function createInjuryEvent(narrativeOrder: number, eventId: string): StateEvent {
  return {
    id: eventId as StateEvent['id'],
    type: 'injury',
    targetCharacterId: uuidv7(),
    narrativeOrder,
    storyTimeKey: null,
    payload: {
      kind: 'injury',
      state: { severity: 'minor', description: '左肩受伤', bodyParts: ['左肩'] },
    },
  };
}

describe('角色卡界面辅助函数', () => {
  it('支持 2 字中文人名「沈砚」按规范名与别名检索', () => {
    const shenYan = createShenYanCard();
    const luQing = createShenYanCard({ canonicalName: '陆青', displayName: '陆青', aliasTable: [] });

    expect(matchesCharacterSearch(shenYan, '沈砚')).toBe(true);
    expect(matchesCharacterSearch(shenYan, '沈小砚')).toBe(true);
    expect(matchesCharacterSearch(shenYan, '沈')).toBe(true);
    expect(matchesCharacterSearch(luQing, '沈砚')).toBe(false);
    expect(filterCharacterCards([shenYan, luQing], { query: '沈砚' })).toEqual([shenYan]);
    expect(CharacterCardSchema.safeParse(shenYan).success).toBe(true);
  });

  it('提示与规范名或其他别名重复的别名冲突', () => {
    const shenYan = createShenYanCard();
    const duplicatedAlias = {
      id: uuidv7(),
      text: '沈砚',
      type: 'formal' as const,
      usagePeriod: { startStoryTimeKeyId: null, endStoryTimeKeyId: null, description: '' },
      userScope: { characterIds: [], includesNarrator: true, description: '' },
      tone: '',
    };
    const sameAliasTwice = {
      ...duplicatedAlias,
      id: uuidv7(),
      text: '沈小砚',
    };

    const conflicts = findAliasConflicts(shenYan.canonicalName, [
      ...shenYan.aliasTable,
      duplicatedAlias,
      sameAliasTwice,
    ]);

    expect(conflicts).toHaveLength(2);
    expect(conflicts[0]?.conflictsWithCanonicalName).toBe(true);
    expect(conflicts[0]?.reason).toBe('别名与规范名重复');
    expect(conflicts[1]?.conflictingAliasIds).toEqual([shenYan.aliasTable[0]?.id]);
    expect(conflicts[1]?.reason).toBe('别名与称谓表中的其他别名重复');
    expect(CharacterCardSchema.safeParse({
      ...shenYan,
      aliasTable: [...shenYan.aliasTable, duplicatedAlias],
    }).success).toBe(false);
  });

  it('正例台词样本不足 3 句时显示不足提示', () => {
    const shenYan = createShenYanCard();
    const insufficientLibrary = {
      ...shenYan.voiceSampleLibrary,
      positiveSamples: shenYan.voiceSampleLibrary.positiveSamples.slice(0, 2),
    };

    const readiness = evaluateVoiceSampleReadiness(insufficientLibrary);

    expect(readiness.isSufficient).toBe(false);
    expect(readiness.missingPositiveCount).toBe(1);
    expect(readiness.message).toContain('台词样本不足');
    expect(evaluateVoiceSampleReadiness(shenYan.voiceSampleLibrary).isSufficient).toBe(true);
  });

  it('状态事件按叙事位置排序并在同一位置以稳定 ID 排列', () => {
    const first = '00000000-0000-7000-8000-000000000001';
    const second = '00000000-0000-7000-8000-000000000002';
    const third = '00000000-0000-7000-8000-000000000003';
    const unorderedEvents: StateEvent[] = [
      createInjuryEvent(12, third),
      createInjuryEvent(3, second),
      createInjuryEvent(3, first),
    ];

    const sorted = sortStateEventsByNarrativeOrder(unorderedEvents);
    expect(sorted.map((stateEvent) => stateEvent.id)).toEqual([first, second, third]);

    const grouped = groupStateEventsByNarrativeOrder(unorderedEvents);
    expect(grouped.map((group) => group.narrativeOrder)).toEqual([3, 12]);
    expect(grouped[0]?.events.map((stateEvent) => stateEvent.id)).toEqual([first, second]);
  });

  it('无状态事件的角色仍可新建事件并绑定目标角色 ID', () => {
    const shenYan = createShenYanCard();
    const builtEvent = buildStateEventDraft(shenYan.id, {
      narrativeOrderText: '7',
      eventType: 'location',
      primaryText: '藏书阁',
      secondaryText: '',
      tertiaryText: '',
    });

    expect(builtEvent).not.toBeNull();
    expect(builtEvent?.targetCharacterId).toBe(shenYan.id);
    expect(builtEvent?.narrativeOrder).toBe(7);
    expect(builtEvent?.payload).toEqual({
      kind: 'location',
      locationId: null,
      locationName: '藏书阁',
    });
  });

  it('全局改名影响预览统计 2 字中文人名并产出单事务可撤销计划', () => {
    const shenYan = createShenYanCard();
    const texts = ['沈砚推开门', '沈砚又看向沈小砚'];
    const occurrences = countGlobalRenameOccurrences('沈砚', texts);
    const plan = createGlobalRenamePlanFromCards(shenYan, '沈清', texts, true);

    expect(occurrences).toBe(2);
    expect(plan.totalOccurrences).toBe(2);
    expect(plan.oldName).toBe('沈砚');
    expect(plan.newName).toBe('沈清');
    expect(plan.versionAfter).toBe(shenYan.version + 1);
    expect(plan.isSingleTransaction).toBe(true);
    expect(plan.isFullyUndoable).toBe(true);
    expect(plan.retiredOldNameToAlias).toBe(true);
    expect(validateGlobalRenameRequest(shenYan, [shenYan], '沈砚')).toContain('相同');
    expect(validateGlobalRenameRequest(shenYan, [shenYan], '沈小砚')).toContain('冲突');
  });

  it('台词样本正例不足与反例为空分别给出语义徽章提示', () => {
    const shenYan = createShenYanCard();
    const insufficientLibrary = {
      ...shenYan.voiceSampleLibrary,
      positiveSamples: shenYan.voiceSampleLibrary.positiveSamples.slice(0, 1),
    };

    const hints = getVoiceSampleHints(insufficientLibrary);
    expect(hints.map((hint) => hint.kind)).toEqual(['positive-insufficient', 'negative-missing']);
    expect(hints[0]?.label).toBe('台词样本不足');
    expect(hints[1]?.label).toBe('缺少反例');
    expect(collectVoiceSampleHints(evaluateVoiceSampleReadiness(shenYan.voiceSampleLibrary))).toHaveLength(1);
  });

  it('角色体检汇总按叙事位置排列并计算台词量与完成度', () => {
    const summary = summarizeCharacterHealth(
      [
        {
          sceneId: 'scene-2',
          sceneTitle: '候船室',
          narrativeOrder: 2,
          isPointOfView: true,
          isPresent: true,
          isMentioned: false,
          dialogueLineCount: 4,
          dialogueCharacterCount: 40,
        },
        {
          sceneId: 'scene-1',
          sceneTitle: '码头',
          narrativeOrder: 1,
          isPointOfView: false,
          isPresent: false,
          isMentioned: true,
          dialogueLineCount: 1,
          dialogueCharacterCount: 9,
        },
      ],
      ['关系层'],
      80,
    );

    expect(summary.appearanceRows.map((row) => row.sceneId)).toEqual(['scene-1', 'scene-2']);
    expect(summary.presenceSceneCount).toBe(1);
    expect(summary.pointOfViewSceneCount).toBe(1);
    expect(summary.totalDialogueLineCount).toBe(5);
    expect(summary.totalDialogueCharacterCount).toBe(49);
    expect(summary.averageDialogueLineLength).toBe(9.8);
    expect(summary.completionPercent).toBe(80);
    expect(summary.missingSections).toEqual(['关系层']);
  });

  it('情绪板参考图与配色校验与 FreeNotesMoodBoardSchema 一致，接受中文路径与 2 字人名', () => {
    expect(isValidReferenceImageUrl('设定/人物/沈砚.png')).toBe(true);
    expect(isValidReferenceImageUrl('./mood/夜雨.webp')).toBe(true);
    expect(isValidReferenceImageUrl('https://example.com/boards/shen-yan.jpg')).toBe(true);
    expect(isValidReferenceImageUrl('../../etc/passwd')).toBe(false);
    expect(isValidReferenceImageUrl('javascript:alert(1)')).toBe(false);
    expect(isValidReferenceImageUrl('设定/人物/沈砚.png" onerror="alert(1)')).toBe(false);

    expect(isValidColorValue('#2F6F63')).toBe(true);
    expect(isValidColorValue('#2c3e50cc')).toBe(true);
    expect(isValidColorValue('#fff')).toBe(true);
    expect(isValidColorValue('#fff;background:url(javascript:alert(1))')).toBe(false);
    expect(isValidColorValue('#12345')).toBe(false);
  });

  it('模板预设覆盖五类角色与派生卡片，派生不复制别名与关系层', () => {
    expect(CHARACTER_TEMPLATE_PRESETS.map((preset) => preset.kind)).toEqual([
      'protagonist',
      'mentor',
      'antagonist',
      'double-agent',
      'ensemble',
    ]);
    expect(CHARACTER_TEMPLATE_PRESET_BY_KIND.antagonist.suggestedImportance).toBe('major');

    const sourceCard = createShenYanCard({
      freeNotes: {
        text: '原始笔记',
        referenceImages: ['设定/人物/沈砚.png'],
        colorPalette: ['#2F6F63'],
        moodWords: ['沉静'],
      },
    });
    const derived = buildDerivedCharacterCard(sourceCard, '沈清', () => '00000000-0000-7000-8000-000000000099');

    expect(derived.id).toBe('00000000-0000-7000-8000-000000000099');
    expect(derived.version).toBe(1);
    expect(derived.canonicalName).toBe('沈清');
    expect(derived.aliasTable).toEqual([]);
    expect(derived.relationLayer).toEqual([]);
    expect(derived.freeNotes.referenceImages).toEqual(['设定/人物/沈砚.png']);
    expect(derived.freeNotes.colorPalette).toEqual(['#2F6F63']);
    expect(derived.freeNotes.text).toContain('沈砚');
    expect(CharacterCardSchema.safeParse(derived).success).toBe(true);
  });
});
