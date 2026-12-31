import { describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';
import { CharacterCardSchema, type CharacterCard } from '../../core/character/character-card';
import { SceneCardSchema } from '../../core/outline/scene-card';
import { ItemCardSchema } from '../../core/item/item-card';
import { LocationCardSchema } from '../../core/world/location-card';
import { FactionCardSchema } from '../../core/world/faction-card';
import { WorldRuleSchema } from '../../core/world/world-rules';
import { UTF8_BOM } from '../../core/world/term-card';
import {
  detectCardImportConflicts,
  normalizeCardImportText,
  parseCardImportText,
  parseMarkdownCards,
  resolveCardImport,
  serializeCardToMarkdown,
  serializeCardsToJson,
  serializeCardsToMarkdown,
  type CardKind,
} from './card-import-export';

function createShenYanCard(): CharacterCard {
  return CharacterCardSchema.parse({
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
        usagePeriod: { description: '少年时期' },
        userScope: { characterIds: [], includesNarrator: false, description: '仅长辈' },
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
      importance: 'protagonist',
    },
    psychologyLayer: { coreDesire: '查清旧案' },
    behaviorLayer: {
      knowledgeBoundary: { knows: ['卷宗编号'], doesNotKnow: [], mistakenlyBelieves: [] },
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
  });
}

describe('F2.13 卡片导入导出', () => {
  it('JSON 双向序列化保留 2 字中文人名「沈砚」与稳定 ID', () => {
    const shenYan = createShenYanCard();
    const entries = [{ kind: 'character' as const, card: shenYan }];

    const json = serializeCardsToJson(entries);
    const preview = parseCardImportText(json);

    expect(preview.sourceFormat).toBe('json');
    expect(preview.issues).toHaveLength(0);
    expect(preview.cards).toHaveLength(1);
    expect(preview.cards[0]?.kind).toBe('character');
    expect(CharacterCardSchema.safeParse(preview.cards[0]?.card).success).toBe(true);
    expect((preview.cards[0]?.card as CharacterCard).canonicalName).toBe('沈砚');
    expect((preview.cards[0]?.card as CharacterCard).id).toBe(shenYan.id);
  });

  it('UTF-8 BOM 与零宽空格剥除后再校验，2 字人名仍可解析', () => {
    const shenYan = createShenYanCard();
    const jsonWithBom = UTF8_BOM + serializeCardsToJson([{ kind: 'character', card: shenYan }]);
    const normalized = normalizeCardImportText(jsonWithBom);

    expect(normalized.hadBom).toBe(true);
    expect(normalized.text.startsWith(UTF8_BOM)).toBe(false);

    const preview = parseCardImportText(jsonWithBom);
    expect(preview.hasBom).toBe(true);
    expect(preview.issues).toHaveLength(0);
    expect((preview.cards[0]?.card as CharacterCard).canonicalName).toBe('沈砚');

    const withZeroWidthSpace = `${UTF8_BOM}\u200B${JSON.stringify({
      format: 'xiopus-card-bundle',
      version: 1,
      cards: [{ kind: 'character', card: shenYan }],
    })}`;
    expect(parseCardImportText(withZeroWidthSpace).cards).toHaveLength(1);
  });

  it('Markdown 双向序列化覆盖六类卡并保留字段映射', () => {
    const shenYan = createShenYanCard();
    const sceneCard = SceneCardSchema.parse({
      cardId: uuidv7(),
      nodeId: uuidv7(),
      summary: '沈砚在候船室读卷宗',
      goal: '找到线索',
      tension: 3,
    });
    const itemCard = ItemCardSchema.parse({
      id: uuidv7(),
      version: 1,
      name: '失窃卷宗',
      importance: 'key',
      properties: { category: '文书', physicalDescription: '泛黄纸卷' },
    });
    const locationCard = LocationCardSchema.parse({
      locationId: uuidv7(),
      version: 1,
      canonicalName: '候船室',
      locationType: 'publicVenue',
      aliases: ['旧候船室'],
    });
    const factionCard = FactionCardSchema.parse({
      factionId: uuidv7(),
      version: 1,
      fullName: '藏书阁',
      shortName: '书阁',
      purpose: '修撰案卷',
    });
    const worldRule = WorldRuleSchema.parse({
      ruleId: uuidv7(),
      version: 1,
      title: '卷宗不得外借',
      category: 'hardRule',
      ruleText: '藏书阁卷宗仅限阁内查阅',
      visibility: 'all_known',
    });
    const entries: { kind: CardKind; card: (typeof shenYan | typeof sceneCard | typeof itemCard | typeof locationCard | typeof factionCard | typeof worldRule) }[] = [
      { kind: 'character', card: shenYan },
      { kind: 'scene', card: sceneCard },
      { kind: 'item', card: itemCard },
      { kind: 'location', card: locationCard },
      { kind: 'faction', card: factionCard },
      { kind: 'worldRule', card: worldRule },
    ];

    const markdown = serializeCardsToMarkdown(entries);
    const parsed = parseMarkdownCards(markdown);

    expect(parsed.issues).toHaveLength(0);
    expect(parsed.cards).toHaveLength(6);
    expect(CharacterCardSchema.safeParse(parsed.cards[0]?.card).success).toBe(true);
    expect((parsed.cards[0]?.card as CharacterCard).canonicalName).toBe('沈砚');
    expect((parsed.cards[0]?.card as CharacterCard).aliasTable[0]?.text).toBe('沈小砚');
    expect(SceneCardSchema.safeParse(parsed.cards[1]?.card).success).toBe(true);
    expect(ItemCardSchema.safeParse(parsed.cards[2]?.card).success).toBe(true);
    expect(LocationCardSchema.safeParse(parsed.cards[3]?.card).success).toBe(true);
    expect(FactionCardSchema.safeParse(parsed.cards[4]?.card).success).toBe(true);
    expect(WorldRuleSchema.safeParse(parsed.cards[5]?.card).success).toBe(true);
    expect(serializeCardToMarkdown('character', shenYan)).toContain('canonicalName: 沈砚');
  });

  it('导入前逐条报告重复 ID 与同名冲突，默认跳过不静默覆盖', () => {
    const shenYan = createShenYanCard();
    const sameId = { ...shenYan, displayName: '沈砚（改）' };
    const sameNameDifferentId = { ...shenYan, id: uuidv7(), aliasTable: [] };
    const incoming = [
      { kind: 'character' as const, card: sameId },
      { kind: 'character' as const, card: sameNameDifferentId },
    ];
    const existing = [{ kind: 'character' as const, card: shenYan }];
    const preview = parseCardImportText(serializeCardsToJson(incoming), existing);

    expect(preview.conflicts).toHaveLength(2);
    expect(preview.conflicts[0]?.reason).toBe('稳定 ID 与现有卡相同');
    expect(preview.conflicts[1]?.reason).toBe('名称与现有卡相同但稳定 ID 不同');
    expect(detectCardImportConflicts(incoming, existing)).toHaveLength(2);

    const defaultResolution = resolveCardImport(preview, existing, {});
    expect(defaultResolution.accepted).toHaveLength(0);
    expect(defaultResolution.skippedCardIds).toEqual([sameId.id, sameNameDifferentId.id]);

    const keptBoth = resolveCardImport(preview, existing, {
      [sameNameDifferentId.id]: 'keepBoth',
    });
    expect(keptBoth.accepted).toHaveLength(1);
    expect((keptBoth.accepted[0]?.card as CharacterCard).id).not.toBe(sameNameDifferentId.id);
    expect((keptBoth.accepted[0]?.card as CharacterCard).canonicalName).toContain('派生');
  });
});
