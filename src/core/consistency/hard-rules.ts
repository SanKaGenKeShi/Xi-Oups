import {
  makeConsistencyIssue as issue,
  type CharacterIdentity,
  type ConsistencyCheckInput,
  type ConsistencyIssue,
  type ConsistencyRule,
  type SceneAppearance,
} from "./rule-engine";

const VISUALLY_CONFUSABLE: readonly (readonly [string, string])[] = [
  ["砚", "研"],
  ["己", "已"],
  ["已", "巳"],
  ["戊", "戌"],
  ["戌", "戍"],
  ["未", "末"],
  ["日", "曰"],
  ["人", "入"],
  ["土", "士"],
  ["千", "干"],
  ["刀", "刃"],
  ["勺", "匀"],
  ["沈", "沉"],
  ["清", "请"],
  ["请", "情"],
  ["情", "晴"],
  ["峰", "锋"],
  ["锋", "烽"],
  ["凌", "陵"],
  ["陵", "菱"],
  ["林", "琳"],
  ["陈", "阵"],
  ["李", "季"],
  ["张", "章"],
  ["白", "百"],
  ["萧", "肖"],
  ["慕", "幕"],
  ["幕", "暮"],
  ["暮", "墓"],
  ["顾", "故"],
  ["温", "瘟"],
  ["陆", "路"],
  ["江", "姜"],
];

const CONFUSABLE_TARGET = new Map<string, string>();
for (const [source, target] of VISUALLY_CONFUSABLE) {
  if (source !== target) {
    CONFUSABLE_TARGET.set(source, target);
  }
}

const CJK_CHARACTER = /[\u3400-\u9fff]/;

function isCjk(text: string): boolean {
  return Array.from(text).every((character) => CJK_CHARACTER.test(character));
}

function foldConfusable(text: string): string {
  return Array.from(text)
    .map((character) => CONFUSABLE_TARGET.get(character) ?? character)
    .join("");
}

function editDistance(left: string, right: string): number {
  const leftChars = Array.from(left);
  const rightChars = Array.from(right);
  const distances: number[][] = Array.from({ length: leftChars.length + 1 }, () =>
    Array.from({ length: rightChars.length + 1 }, () => 0),
  );

  for (let row = 0; row <= leftChars.length; row += 1) {
    distances[row][0] = row;
  }
  for (let column = 0; column <= rightChars.length; column += 1) {
    distances[0][column] = column;
  }

  for (let row = 1; row <= leftChars.length; row += 1) {
    for (let column = 1; column <= rightChars.length; column += 1) {
      const substitutionCost = leftChars[row - 1] === rightChars[column - 1] ? 0 : 1;
      distances[row][column] = Math.min(
        distances[row - 1][column] + 1,
        distances[row][column - 1] + 1,
        distances[row - 1][column - 1] + substitutionCost,
      );
    }
  }
  return distances[leftChars.length][rightChars.length];
}

export function areNamesSuspiciouslySimilar(left: string, right: string): boolean {
  if (left === right) {
    return false;
  }
  const leftChars = Array.from(left);
  const rightChars = Array.from(right);
  if (leftChars.length !== rightChars.length || leftChars.length < 2 || leftChars.length > 4) {
    return false;
  }
  if (isCjk(left) !== isCjk(right)) {
    return false;
  }
  const distance = editDistance(foldConfusable(left), foldConfusable(right));
  return isCjk(left) ? distance <= 1 : distance <= Math.max(1, Math.floor(leftChars.length / 3));
}

interface KnownName {
  characterId: string;
  name: string;
}

function collectKnownNames(characters: readonly CharacterIdentity[]): KnownName[] {
  const seen = new Set<string>();
  const knownNames: KnownName[] = [];
  for (const character of characters) {
    for (const name of [character.canonicalName, ...character.aliases]) {
      const key = `${character.characterId}\u0000${name}`;
      if (!seen.has(key)) {
        seen.add(key);
        knownNames.push({ characterId: character.characterId, name });
      }
    }
  }
  return knownNames;
}

const DECEASED_APPEARANCE_RULE_ID = "f7.1.deceased-appearance";
const NAME_SPELLING_RULE_ID = "f7.1.name-alias-spelling";
const TIME_INVERSION_RULE_ID = "f7.1.time-inversion";
const ITEM_POSSESSION_RULE_ID = "f7.1.item-possession-conflict";

export const deceasedCharacterAppearanceRule: ConsistencyRule = {
  id: DECEASED_APPEARANCE_RULE_ID,
  title: "已故角色在之后叙事位置出场",
  defaultSeverity: "error",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const deathOrderByCharacter = new Map<string, number>();
    for (const event of input.stateEvents) {
      if (event.kind !== "death") {
        continue;
      }
      const existingOrder = deathOrderByCharacter.get(event.characterId);
      if (existingOrder === undefined || event.narrativeOrder < existingOrder) {
        deathOrderByCharacter.set(event.characterId, event.narrativeOrder);
      }
    }

    const issues: ConsistencyIssue[] = [];
    for (const appearance of input.appearances) {
      const deathOrder = deathOrderByCharacter.get(appearance.characterId);
      if (deathOrder === undefined || appearance.narrativeOrder <= deathOrder) {
        continue;
      }
      const action = appearance.speaks ? "出场并发言" : "出场";
      issues.push(
        issue(
          {
            message: `角色 ${appearance.characterId} 在叙事顺序 ${deathOrder} 已故，却在 ${appearance.narrativeOrder} 于场景 ${appearance.sceneId} ${action}`,
          },
          DECEASED_APPEARANCE_RULE_ID,
          "error",
          this.title,
          appearance.narrativeOrder,
          appearance.sceneId,
          appearance.characterId,
          `deceased-appearance:${appearance.characterId}:${appearance.sceneId}:${appearance.narrativeOrder}`,
          { deathOrder: String(deathOrder), speaks: String(appearance.speaks) },
        ),
      );
    }
    return issues;
  },
};

export const nameAliasSpellingRule: ConsistencyRule = {
  id: NAME_SPELLING_RULE_ID,
  title: "姓名与别名拼写接近但不一致",
  defaultSeverity: "warning",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const knownNames = collectKnownNames(input.characters);
    const issuesByKey = new Map<string, ConsistencyIssue>();

    const record = (
      surfaceForm: string,
      known: KnownName,
      narrativeOrder: number,
      sceneId: string | null,
      mentionId: string | null,
    ): void => {
      const suppressionKey = `name-spelling:${surfaceForm}:${known.name}:${known.characterId}`;
      const existing = issuesByKey.get(suppressionKey);
      if (existing && existing.narrativeOrder <= narrativeOrder) {
        return;
      }
      issuesByKey.set(
        suppressionKey,
        issue(
          {
            message: `正文写法「${surfaceForm}」与角色 ${known.characterId} 的卡面姓名「${known.name}」拼写接近但不一致`,
          },
          NAME_SPELLING_RULE_ID,
          "warning",
          this.title,
          narrativeOrder,
          sceneId,
          known.characterId,
          suppressionKey,
          { surfaceForm, knownName: known.name, ...(mentionId ? { mentionId } : {}) },
        ),
      );
    };

    const knownNameSet = new Set(knownNames.map((known) => `${known.characterId}\u0000${known.name}`));
    for (const mention of input.nameMentions) {
      if (knownNameSet.has(`${mention.boundCharacterId}\u0000${mention.surfaceForm}`)) {
        continue;
      }
      const candidates = mention.boundCharacterId
        ? knownNames.filter((known) => known.characterId === mention.boundCharacterId)
        : knownNames;
      for (const candidate of candidates) {
        if (areNamesSuspiciouslySimilar(mention.surfaceForm, candidate.name)) {
          record(
            mention.surfaceForm,
            candidate,
            mention.narrativeOrder,
            mention.sceneId,
            mention.mentionId,
          );
        }
      }
    }

    for (let firstIndex = 0; firstIndex < knownNames.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < knownNames.length; secondIndex += 1) {
        const first = knownNames[firstIndex];
        const second = knownNames[secondIndex];
        if (first.characterId === second.characterId) {
          continue;
        }
        if (!areNamesSuspiciouslySimilar(first.name, second.name)) {
          continue;
        }
        const [lowerName, higherName] = first.name < second.name ? [first, second] : [second, first];
        const suppressionKey = `name-spelling:card:${lowerName.characterId}:${lowerName.name}:${higherName.characterId}:${higherName.name}`;
        if (!issuesByKey.has(suppressionKey)) {
          issuesByKey.set(
            suppressionKey,
            issue(
              {
                message: `不同角色的卡面姓名「${lowerName.name}」与「${higherName.name}」拼写接近，容易混淆`,
              },
              NAME_SPELLING_RULE_ID,
              "warning",
              this.title,
              0,
              null,
              null,
              suppressionKey,
              { firstCharacterId: lowerName.characterId, secondCharacterId: higherName.characterId },
            ),
          );
        }
      }
    }

    return [...issuesByKey.values()];
  },
};

export const timeInversionRule: ConsistencyRule = {
  id: TIME_INVERSION_RULE_ID,
  title: "叙事顺序与故事时间倒错",
  defaultSeverity: "error",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const timedScenes = input.scenes
      .filter((scene) => scene.timeWindow !== null)
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder || (left.sceneId < right.sceneId ? -1 : 1));

    const issues: ConsistencyIssue[] = [];
    for (let index = 1; index < timedScenes.length; index += 1) {
      const earlier = timedScenes[index - 1];
      const later = timedScenes[index];
      const earlierWindow = earlier.timeWindow;
      const laterWindow = later.timeWindow;
      if (!earlierWindow || !laterWindow) {
        continue;
      }
      if (earlierWindow.startTick <= laterWindow.endTick) {
        continue;
      }
      issues.push(
        issue(
          {
            message: `场景 ${earlier.sceneId}（${earlierWindow.startTick}–${earlierWindow.endTick}）在叙事顺序上早于场景 ${later.sceneId}（${laterWindow.startTick}–${laterWindow.endTick}），故事时间却更晚`,
          },
          TIME_INVERSION_RULE_ID,
          "error",
          this.title,
          later.narrativeOrder,
          later.sceneId,
          null,
          `time-inversion:${earlier.sceneId}:${later.sceneId}`,
          {
            earlierWindow: `${earlierWindow.startTick}-${earlierWindow.endTick}`,
            laterWindow: `${laterWindow.startTick}-${laterWindow.endTick}`,
          },
        ),
      );
    }
    return issues;
  },
};

interface PossessionState {
  holderId: string;
  narrativeOrder: number;
  eventId: string;
}

function effectiveHolderAt(
  events: readonly PossessionState[],
  narrativeOrder: number,
): PossessionState | null {
  const eligible = events.filter(
    (event) => event.narrativeOrder <= narrativeOrder,
  );
  if (eligible.length === 0) {
    return null;
  }
  const highestOrder = Math.max(...eligible.map((event) => event.narrativeOrder));
  const atHighestOrder = eligible.filter((event) => event.narrativeOrder === highestOrder);
  return atHighestOrder.reduce((smallest, candidate) =>
    candidate.eventId < smallest.eventId ? candidate : smallest,
  );
}

export const itemPossessionConflictRule: ConsistencyRule = {
  id: ITEM_POSSESSION_RULE_ID,
  title: "物品持有者冲突",
  defaultSeverity: "error",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const eventsByItem = new Map<string, PossessionState[]>();
    for (const event of input.possessionEvents) {
      const events = eventsByItem.get(event.itemId) ?? [];
      events.push({
        holderId: event.holderId,
        narrativeOrder: event.narrativeOrder,
        eventId: event.eventId,
      });
      eventsByItem.set(event.itemId, events);
    }

    const issues: ConsistencyIssue[] = [];
    for (const [itemId, events] of eventsByItem) {
      const sortedEvents = [...events].sort(
        (left, right) =>
          left.narrativeOrder - right.narrativeOrder ||
          (left.eventId < right.eventId ? -1 : left.eventId > right.eventId ? 1 : 0),
      );
      for (let index = 1; index < sortedEvents.length; index += 1) {
        const previous = sortedEvents[index - 1];
        const current = sortedEvents[index];
        if (previous.narrativeOrder === current.narrativeOrder && previous.holderId !== current.holderId) {
          issues.push(
            issue(
              {
                message: `物品 ${itemId} 在叙事顺序 ${current.narrativeOrder} 同时由 ${previous.holderId} 与 ${current.holderId} 持有`,
              },
              ITEM_POSSESSION_RULE_ID,
              "error",
              this.title,
              current.narrativeOrder,
              null,
              null,
              `possession-conflict:event:${itemId}:${previous.eventId}:${current.eventId}`,
              { firstHolderId: previous.holderId, secondHolderId: current.holderId },
            ),
          );
        }
      }

      const appearancesByScene = new Map<string, SceneAppearance[]>();
      for (const appearance of input.appearances) {
        if (!appearance.heldItemIds.includes(itemId)) {
          continue;
        }
        const sceneAppearances = appearancesByScene.get(appearance.sceneId) ?? [];
        sceneAppearances.push(appearance);
        appearancesByScene.set(appearance.sceneId, sceneAppearances);
      }

      for (const [sceneId, sceneAppearances] of appearancesByScene) {
        const claimants = new Set(sceneAppearances.map((appearance) => appearance.characterId));
        if (claimants.size > 1) {
          const orderedClaimants = [...claimants].sort();
          issues.push(
            issue(
              {
                message: `场景 ${sceneId} 中 ${orderedClaimants.join("、")} 同时声称持有物品 ${itemId}`,
              },
              ITEM_POSSESSION_RULE_ID,
              "error",
              this.title,
              Math.min(...sceneAppearances.map((appearance) => appearance.narrativeOrder)),
              sceneId,
              null,
              `possession-conflict:scene:${itemId}:${sceneId}`,
              { claimants: orderedClaimants.join(",") },
            ),
          );
        }

        const holder = effectiveHolderAt(sortedEvents, Math.min(...sceneAppearances.map((appearance) => appearance.narrativeOrder)));
        if (!holder) {
          continue;
        }
        for (const appearance of sceneAppearances) {
          if (appearance.characterId === holder.holderId) {
            continue;
          }
          issues.push(
            issue(
              {
                message: `场景 ${sceneId} 中 ${appearance.characterId} 持有物品 ${itemId}，但按状态事件流此时应由 ${holder.holderId} 持有`,
              },
              ITEM_POSSESSION_RULE_ID,
              "error",
              this.title,
              appearance.narrativeOrder,
              sceneId,
              appearance.characterId,
              `possession-conflict:appearance:${itemId}:${sceneId}:${appearance.characterId}`,
              { expectedHolderId: holder.holderId, holderEventId: holder.eventId },
            ),
          );
        }
      }
    }
    return issues;
  },
};

export const hardConsistencyRules: readonly ConsistencyRule[] = [
  deceasedCharacterAppearanceRule,
  nameAliasSpellingRule,
  timeInversionRule,
  itemPossessionConflictRule,
];
