import { describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import { CharacterCardSchema, type CharacterCard } from '../../core/character/character-card';
import { prepareGlobalRenameTransaction } from './global-rename-transaction';

function createShenYanCard(): CharacterCard {
  return CharacterCardSchema.parse({
    id: uuidv7(),
    version: 3,
    canonicalName: '沈砚',
    displayName: '沈砚',
    reading: 'shěn yàn',
    aliasTable: [
      {
        id: uuidv7(),
        text: '沈小砚',
        type: 'nickname',
        usagePeriod: { description: '少年时期' },
        userScope: { characterIds: [], includesNarrator: false, description: '仅长辈' },
        tone: '亲昵',
      },
    ],
    identityLayer: { importance: 'protagonist', occupation: '案卷修撰' },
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
  });
}

describe('F2.8 全局改名单事务', () => {
  it('覆盖正文、场景卡、关系层、标签与旧名入别名的完整影响预览和 before/after 文本对', () => {
    const shenYan = createShenYanCard();
    const otherCharacterId = uuidv7();
    const sceneId = uuidv7();
    const outlineCardId = uuidv7();
    const relationId = uuidv7();
    const tagId = uuidv7();
    const undoGroupId = uuidv7();

    const result = prepareGlobalRenameTransaction(
      {
        card: shenYan,
        allCards: [shenYan],
        newName: '沈清',
        scenes: [{ sceneId, text: '沈砚推开门，沈砚没有回头。' }],
        outlineCards: [{ cardId: outlineCardId, text: '沈砚查案' }],
        relations: [
          {
            relationId,
            targetCharacterId: otherCharacterId,
            publicAttitude: '沈砚是同僚',
            trueAttitude: '提防沈砚',
          },
        ],
        tags: [{ tagId, label: '沈砚线' }],
        retiredOldNameToAlias: true,
      },
      undoGroupId,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { transaction } = result;

    expect(transaction.plan.planId).toBe(undoGroupId);
    expect(transaction.plan.isSingleTransaction).toBe(true);
    expect(transaction.plan.isFullyUndoable).toBe(true);
    expect(transaction.plan.versionBefore).toBe(3);
    expect(transaction.plan.versionAfter).toBe(4);
    expect(transaction.retiredOldNameAliasText).toBe('沈砚');
    expect(transaction.snapshotLabel).toBe('全局改名：沈砚 → 沈清');
    expect(transaction.undoMarker.restoreVersion).toBe(3);
    expect(transaction.undoMarker.eventLogUndoGroupId).toBe(undoGroupId);

    expect(transaction.preview.totalOccurrences).toBe(8);
    const kinds = new Set(transaction.preview.items.map((item) => item.targetKind));
    expect(kinds).toEqual(
      new Set(['manuscript-scene', 'outline-card', 'character-card', 'character-relation', 'tag']),
    );

    const scenePair = transaction.textPairs.find(
      (pair) => pair.targetKind === 'manuscript-scene' && pair.targetId === sceneId,
    );
    expect(scenePair?.beforeText).toBe('沈砚推开门，沈砚没有回头。');
    expect(scenePair?.afterText).toBe('沈清推开门，沈清没有回头。');
    expect(scenePair?.utf16Offsets).toEqual([0, 6]);

    const relationPair = transaction.textPairs.find(
      (pair) => pair.targetKind === 'character-relation' && pair.fieldPath === 'trueAttitude',
    );
    expect(relationPair?.beforeText).toBe('提防沈砚');
    expect(relationPair?.afterText).toBe('提防沈清');

    expect(transaction.renamedCard.canonicalName).toBe('沈清');
    expect(transaction.renamedCard.displayName).toBe('沈清');
    expect(transaction.renamedCard.aliasTable.some((alias) => alias.text === '沈砚')).toBe(true);
    expect(transaction.renamedCard.version).toBe(4);
    expect(shenYan.canonicalName).toBe('沈砚');
  });

  it('新名称与别名「沈小砚」或其他卡的别名冲突时拒绝生成事务', () => {
    const shenYan = createShenYanCard();
    const otherCard = createShenYanCard();

    const ownAliasResult = prepareGlobalRenameTransaction({
      card: shenYan,
      allCards: [shenYan],
      newName: '沈小砚',
      scenes: [],
      outlineCards: [],
      relations: [],
      tags: [],
    });
    expect(ownAliasResult.ok).toBe(false);
    if (!ownAliasResult.ok) {
      expect(ownAliasResult.reason).toContain('冲突');
    }

    const otherAliasResult = prepareGlobalRenameTransaction({
      card: shenYan,
      allCards: [shenYan, otherCard],
      newName: '沈小砚',
      scenes: [],
      outlineCards: [],
      relations: [],
      tags: [],
    });
    expect(otherAliasResult.ok).toBe(false);
    if (!otherAliasResult.ok) {
      expect(otherAliasResult.reason).toContain('冲突');
    }
  });

  it('保留 2 字中文人名的别名产物且不改写原对象', () => {
    const shenYan = createShenYanCard();
    const result = prepareGlobalRenameTransaction({
      card: shenYan,
      allCards: [shenYan],
      newName: '陆青',
      scenes: [{ sceneId: uuidv7(), text: '沈砚与陆青擦肩' }],
      outlineCards: [],
      relations: [],
      tags: [],
      retiredOldNameToAlias: true,
      snapshotLabel: '定稿前改名快照',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.transaction.preview.newName).toBe('陆青');
    expect(result.transaction.snapshotLabel).toBe('定稿前改名快照');
    expect(result.transaction.renamedCard.aliasTable.map((alias) => alias.text)).toContain('沈砚');
    expect(shenYan.canonicalName).toBe('沈砚');
  });
});
