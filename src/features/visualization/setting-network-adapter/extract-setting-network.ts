import type { CharacterCard } from '../../../core/character/character-card';
import type { FactionCard } from '../../../core/world/faction-card';
import type { ItemCard } from '../../../core/item/item-card';
import type { LocationCard } from '../../../core/world/location-card';
import type { TermCard } from '../../../core/world/term-card';
import { RULE_VISIBILITY_LABELS } from '../../world/world-card-ui';
import type { WorldRule, WorldRuleVisibilityLevel } from '../../../core/world/world-rules';
import type { SettingNetworkEntity, SettingNetworkReference } from '../setting-network-graph';
import { createDerivationCache } from '../derivation-cache';

export interface SettingWorldCardsInput {
  readonly characterCards?: readonly CharacterCard[];
  readonly locationCards?: readonly LocationCard[];
  readonly factionCards?: readonly FactionCard[];
  readonly itemCards?: readonly ItemCard[];
  readonly termCards?: readonly TermCard[];
  readonly worldRules?: readonly WorldRule[];
}

export interface SettingNetworkExtractionOptions {
  readonly maxVisibility?: WorldRuleVisibilityLevel;
  readonly includeTermAliases?: boolean;
}

export interface SettingNetworkExtraction {
  readonly entities: SettingNetworkEntity[];
  readonly references: SettingNetworkReference[];
}

const VISIBILITY_RANK: Readonly<Record<WorldRuleVisibilityLevel, number>> = {
  all_known: 0,
  few_known: 1,
  author_only: 2,
};

function makeReference(
  sourceEntityId: string,
  targetEntityId: string,
  relationLabel: string,
  suffix: string,
): SettingNetworkReference {
  return {
    referenceId: `${sourceEntityId}-${suffix}-${targetEntityId}`,
    sourceEntityId,
    targetEntityId,
    relationLabel,
  };
}

// 设定网络只消费卡片引用字段，不读正文真源；未知引用在布局层被忽略，避免悬空边。
export const extractSettingNetwork = createDerivationCache(
  (
    cards: SettingWorldCardsInput,
    options: SettingNetworkExtractionOptions = {},
  ): SettingNetworkExtraction => {
  const entities: SettingNetworkEntity[] = [];
  const references: SettingNetworkReference[] = [];
  const seenEntityIds = new Set<string>();
  const seenReferenceIds = new Set<string>();

  function addEntity(entity: SettingNetworkEntity): void {
    if (seenEntityIds.has(entity.entityId)) {
      return;
    }
    seenEntityIds.add(entity.entityId);
    entities.push(entity);
  }

  function addReference(reference: SettingNetworkReference): void {
    if (seenReferenceIds.has(reference.referenceId)) {
      return;
    }
    seenReferenceIds.add(reference.referenceId);
    references.push(reference);
  }

  for (const card of cards.characterCards ?? []) {
    addEntity({ entityId: card.id, displayName: card.canonicalName, kind: 'character' });
  }
  for (const card of cards.locationCards ?? []) {
    addEntity({ entityId: card.locationId, displayName: card.canonicalName, kind: 'location' });
  }
  for (const card of cards.factionCards ?? []) {
    addEntity({ entityId: card.factionId, displayName: card.shortName, kind: 'faction' });
  }
  for (const card of cards.itemCards ?? []) {
    addEntity({ entityId: card.id, displayName: card.name, kind: 'item' });
  }
  for (const card of cards.termCards ?? []) {
    addEntity({ entityId: card.termId, displayName: card.canonicalName, kind: 'term' });
  }
  const maxRank = options.maxVisibility === undefined
    ? VISIBILITY_RANK.author_only
    : VISIBILITY_RANK[options.maxVisibility];
  for (const rule of cards.worldRules ?? []) {
    if (VISIBILITY_RANK[rule.visibility] > maxRank) {
      continue;
    }
    addEntity({ entityId: rule.ruleId, displayName: rule.title, kind: 'worldRule' });
  }

  for (const card of cards.factionCards ?? []) {
    for (const characterId of card.coreMemberIds) {
      addReference(makeReference(card.factionId, characterId, '核心成员', 'member'));
    }
    for (const relation of card.relations) {
      addReference(makeReference(card.factionId, relation.targetFactionId, relation.stance, 'rel'));
    }
  }
  for (const card of cards.itemCards ?? []) {
    for (const characterId of card.references.characterIds) {
      addReference(makeReference(card.id, characterId, '关联角色', 'char'));
    }
    for (const locationId of card.references.locationIds) {
      addReference(makeReference(card.id, locationId, '关联地点', 'loc'));
    }
  }
  const locationIdsByCharacterId = new Map<string, string[]>();
  for (const card of cards.locationCards ?? []) {
    for (const characterId of card.relatedCharacterIds) {
      addReference(makeReference(card.locationId, characterId, '关联角色', 'char'));
      const linkedLocations = locationIdsByCharacterId.get(characterId) ?? [];
      linkedLocations.push(card.locationId);
      locationIdsByCharacterId.set(characterId, linkedLocations);
    }
    for (const sceneId of card.appearanceSceneIds) {
      addReference(makeReference(card.locationId, sceneId, '出场场景', 'scene'));
    }
  }
  // 地点卡之间通过共同出场角色建立间接连线，避免同一角色关联的地点在设定网络中彼此孤立。
  for (const [characterId, locationIds] of locationIdsByCharacterId) {
    for (let firstIndex = 0; firstIndex < locationIds.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < locationIds.length; secondIndex += 1) {
        const firstLocationId = locationIds[firstIndex];
        const secondLocationId = locationIds[secondIndex];
        addReference(
          makeReference(
            firstLocationId,
            secondLocationId,
            `共现角色 ${characterId}`,
            `co-location-${characterId}`,
          ),
        );
      }
    }
  }
  if (options.includeTermAliases === true) {
    for (const card of cards.termCards ?? []) {
      for (const alias of card.aliases) {
        addReference(makeReference(card.termId, alias.aliasId, '别名', 'alias'));
      }
    }
  }
  for (const rule of cards.worldRules ?? []) {
    if (VISIBILITY_RANK[rule.visibility] > maxRank) {
      continue;
    }
    const visibilityLabel = RULE_VISIBILITY_LABELS[rule.visibility];
    for (const locationId of rule.relatedLocationIds) {
      addReference(makeReference(rule.ruleId, locationId, `适用地点（${visibilityLabel}）`, 'loc'));
    }
    for (const factionId of rule.relatedFactionIds) {
      addReference(makeReference(rule.ruleId, factionId, `约束势力（${visibilityLabel}）`, 'fac'));
    }
  }

  return { entities, references };
  },
);
