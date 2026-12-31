import { v7 as uuidv7 } from "uuid";
import type {
  InjurySeverity,
  IntelStance,
  LifeState,
  StateEvent,
  StateEventPayload,
  StateEventType,
} from "../../core/character/state-event-stream";
import { STATE_EVENT_TYPE_LABELS, STATE_EVENT_TYPE_ORDER } from "./character-card-view";

export interface StateEventDraft {
  narrativeOrderText: string;
  eventType: StateEventType;
  primaryText: string;
  secondaryText: string;
  tertiaryText: string;
}

export const EMPTY_STATE_EVENT_DRAFT: StateEventDraft = {
  narrativeOrderText: "",
  eventType: "injury",
  primaryText: "",
  secondaryText: "",
  tertiaryText: "",
};

export const STATE_EVENT_TYPE_OPTIONS = STATE_EVENT_TYPE_ORDER.map((eventType) => ({
  value: eventType,
  label: STATE_EVENT_TYPE_LABELS[eventType],
}));

export const INTEL_STANCE_OPTIONS: readonly { value: IntelStance; label: string }[] = [
  { value: "learned", label: "得知" },
  { value: "forgotten", label: "遗忘" },
  { value: "mistaken", label: "误以为" },
  { value: "corrected", label: "更正" },
];

export const INJURY_SEVERITY_OPTIONS = [
  { value: "unharmed", label: "无伤" },
  { value: "bruised", label: "擦伤" },
  { value: "minor", label: "轻伤" },
  { value: "moderate", label: "中伤" },
  { value: "severe", label: "重伤" },
  { value: "critical", label: "危重" },
] as const;

export const LIFE_STATE_OPTIONS = [
  { value: "alive", label: "存活" },
  { value: "dead", label: "死亡" },
] as const;

export type StateEventFormFieldKey = "primaryText" | "secondaryText" | "tertiaryText";

export interface StateEventFieldDescriptor {
  readonly key: StateEventFormFieldKey;
  readonly label: string;
  readonly placeholder: string;
}

export const STATE_EVENT_FORM_FIELDS: Readonly<
  Record<StateEventType, readonly StateEventFieldDescriptor[]>
> = {
  injury: [
    { key: "primaryText", label: "伤情程度", placeholder: "如：轻伤" },
    { key: "secondaryText", label: "伤情描述", placeholder: "如：左肩中箭" },
    { key: "tertiaryText", label: "受伤部位（逗号分隔）", placeholder: "如：左肩, 左臂" },
  ],
  death: [
    { key: "primaryText", label: "生命状态", placeholder: "存活或死亡" },
    { key: "secondaryText", label: "原因", placeholder: "如：旧伤复发" },
    { key: "tertiaryText", label: "备注", placeholder: "可选" },
  ],
  location: [
    { key: "primaryText", label: "地点名称", placeholder: "如：藏书阁" },
    { key: "secondaryText", label: "地点 ID", placeholder: "可选" },
    { key: "tertiaryText", label: "备注", placeholder: "可选" },
  ],
  possession: [
    { key: "primaryText", label: "物品名称", placeholder: "如：失窃卷宗" },
    { key: "secondaryText", label: "物品 ID", placeholder: "稳定标识" },
    { key: "tertiaryText", label: "动作", placeholder: "获得或失去" },
  ],
  identity: [
    { key: "primaryText", label: "身份字段", placeholder: "如：职业" },
    { key: "secondaryText", label: "新值", placeholder: "如：案卷修撰" },
    { key: "tertiaryText", label: "备注", placeholder: "可选" },
  ],
  faction: [
    { key: "primaryText", label: "阵营名称", placeholder: "如：藏书阁" },
    { key: "secondaryText", label: "阵营 ID", placeholder: "可选" },
    { key: "tertiaryText", label: "备注", placeholder: "可选" },
  ],
  relation: [
    { key: "primaryText", label: "目标角色 ID", placeholder: "UUIDv7" },
    { key: "secondaryText", label: "真实态度", placeholder: "如：戒备" },
    { key: "tertiaryText", label: "信任度（-5 到 5）", placeholder: "如：-2" },
  ],
  intel: [
    { key: "primaryText", label: "情报事实", placeholder: "如：纵火者是陆青" },
    { key: "secondaryText", label: "认知姿态", placeholder: "得知 / 遗忘 / 误以为 / 更正" },
    { key: "tertiaryText", label: "备注", placeholder: "可选" },
  ],
};

const SEVERITY_BY_LABEL: Readonly<Record<string, InjurySeverity>> = Object.fromEntries(
  INJURY_SEVERITY_OPTIONS.map((option) => [option.label, option.value]),
);

const LIFE_STATE_BY_LABEL: Readonly<Record<string, LifeState>> = Object.fromEntries(
  LIFE_STATE_OPTIONS.map((option) => [option.label, option.value]),
);

const INTEL_STANCE_BY_LABEL: Readonly<Record<string, IntelStance>> = Object.fromEntries(
  INTEL_STANCE_OPTIONS.map((option) => [option.label, option.value]),
);

function splitCommaSeparated(text: string): string[] {
  return text
    .split(/[,，、]/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function buildPayload(draft: StateEventDraft): StateEventPayload | null {
  const primary = draft.primaryText.trim();
  const secondary = draft.secondaryText.trim();
  const tertiary = draft.tertiaryText.trim();

  switch (draft.eventType) {
    case "injury": {
      const severity = SEVERITY_BY_LABEL[primary] ?? primary;
      if (!INJURY_SEVERITY_OPTIONS.some((option) => option.value === severity)) {
        return null;
      }
      return {
        kind: "injury",
        state: {
          severity: severity as InjurySeverity,
          description: secondary,
          bodyParts: splitCommaSeparated(tertiary),
        },
      };
    }
    case "death": {
      const lifeState = LIFE_STATE_BY_LABEL[primary] ?? primary;
      if (!LIFE_STATE_OPTIONS.some((option) => option.value === lifeState)) {
        return null;
      }
      return { kind: "death", state: lifeState as LifeState, cause: secondary };
    }
    case "location":
      return primary.length === 0
        ? null
        : { kind: "location", locationId: secondary.length > 0 ? secondary : null, locationName: primary };
    case "possession":
      return primary.length === 0 || secondary.length === 0
        ? null
        : { kind: "possession", itemId: secondary, itemName: primary, acquired: tertiary !== "失去" };
    case "identity":
      return primary.length === 0
        ? null
        : { kind: "identity", field: primary, value: secondary };
    case "faction":
      return primary.length === 0
        ? null
        : { kind: "faction", factionId: secondary.length > 0 ? secondary : null, factionName: primary };
    case "relation": {
      const trustLevel = Number(tertiary);
      if (!/^[0-9a-fA-F-]{36}$/.test(primary) || !Number.isInteger(trustLevel) || trustLevel < -5 || trustLevel > 5) {
        return null;
      }
      return {
        kind: "relation",
        state: {
          targetCharacterId: primary,
          publicAttitude: "",
          trueAttitude: secondary,
          trustLevel,
          powerDifference: 0,
          stance: "neutral",
        },
      };
    }
    case "intel": {
      const stance = INTEL_STANCE_BY_LABEL[secondary] ?? secondary;
      if (primary.length === 0 || !INTEL_STANCE_OPTIONS.some((option) => option.value === stance)) {
        return null;
      }
      return { kind: "intel", fact: primary, stance: stance as IntelStance };
    }
  }
}

export function buildStateEventDraft(
  targetCharacterId: string,
  draft: StateEventDraft,
): StateEvent | null {
  const narrativeOrder = Number(draft.narrativeOrderText.trim());
  if (!Number.isInteger(narrativeOrder) || narrativeOrder < 0) {
    return null;
  }
  const payload = buildPayload(draft);
  if (payload === null) {
    return null;
  }
  return {
    id: uuidv7(),
    type: draft.eventType,
    targetCharacterId,
    narrativeOrder,
    storyTimeKey: null,
    payload,
  };
}
