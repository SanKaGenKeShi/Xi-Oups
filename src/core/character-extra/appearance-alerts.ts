import { z } from "zod";

const StableIdSchema = z.uuidv7();

export const AppearanceAlertKindSchema = z.enum(["long-absence", "isolated-relation"]);
export type AppearanceAlertKind = z.infer<typeof AppearanceAlertKindSchema>;

export const AppearanceAlertCodeSchema = z.enum([
  "no-appearance",
  "absence-exceeds-threshold",
  "isolated-in-relation-graph",
]);
export type AppearanceAlertCode = z.infer<typeof AppearanceAlertCodeSchema>;

export const APPEARANCE_ALERT_KIND_LABELS: Readonly<Record<AppearanceAlertKind, string>> = {
  "long-absence": "久未出现提醒",
  "isolated-relation": "关系图孤立节点提醒",
};

export const APPEARANCE_ALERT_CODE_LABELS: Readonly<Record<AppearanceAlertCode, string>> = {
  "no-appearance": "从未出场",
  "absence-exceeds-threshold": "超过连续未出场阈值",
  "isolated-in-relation-graph": "关系图无任何连接",
};

export interface AppearanceSceneInput {
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly narrativeOrder: number;
  readonly isPointOfView: boolean;
  readonly isPresent: boolean;
  readonly isMentioned: boolean;
  readonly dialogueLineCount: number;
  readonly dialogueCharacterCount: number;
}

export interface AppearanceRelationInput {
  readonly sourceCharacterId: string;
  readonly targetCharacterId: string;
}

export interface AppearanceAlertInput {
  readonly characters: readonly {
    readonly id: string;
    readonly canonicalName: string;
  }[];
  readonly appearanceRows: Readonly<Record<string, readonly AppearanceSceneInput[]>>;
  readonly relations: readonly AppearanceRelationInput[];
  readonly currentNarrativeOrder: number;
  readonly absenceThreshold: number;
}

export const AppearanceAlertSchema = z.strictObject({
  alertId: z.string().min(1),
  kind: AppearanceAlertKindSchema,
  code: AppearanceAlertCodeSchema,
  characterId: StableIdSchema,
  canonicalName: z.string().min(1),
  lastAppearanceNarrativeOrder: z.number().int().nonnegative().nullable(),
  gapInNarrativePositions: z.number().int().nonnegative().nullable(),
  threshold: z.number().int().positive(),
  message: z.string().min(1),
});
export type AppearanceAlert = z.infer<typeof AppearanceAlertSchema>;

export const AppearanceAlertSummarySchema = z.strictObject({
  alerts: z.array(AppearanceAlertSchema),
  longAbsenceCount: z.number().int().nonnegative(),
  isolatedRelationCount: z.number().int().nonnegative(),
  affectedCharacterIds: z.array(StableIdSchema),
});
export type AppearanceAlertSummary = z.infer<typeof AppearanceAlertSummarySchema>;

function isAppearanceRow(row: AppearanceSceneInput): boolean {
  return row.isPointOfView || row.isPresent || row.isMentioned || row.dialogueLineCount > 0;
}

export function computeAppearanceAlerts(
  input: AppearanceAlertInput,
): AppearanceAlertSummary {
  const threshold = Math.max(1, Math.floor(input.absenceThreshold));
  const currentOrder = Math.max(0, Math.floor(input.currentNarrativeOrder));
  const connectedCharacterIds = new Set<string>();
  for (const relation of input.relations) {
    connectedCharacterIds.add(relation.sourceCharacterId);
    connectedCharacterIds.add(relation.targetCharacterId);
  }

  const alerts: AppearanceAlert[] = [];
  for (const character of input.characters) {
    if (!StableIdSchema.safeParse(character.id).success) {
      continue;
    }
    const rows = [...(input.appearanceRows[character.id] ?? [])]
      .filter((row) => row.narrativeOrder <= currentOrder)
      .sort((left, right) => left.narrativeOrder - right.narrativeOrder);
    const appearanceRows = rows.filter(isAppearanceRow);
    const lastAppearance = appearanceRows[appearanceRows.length - 1] ?? null;
    const gap = lastAppearance === null ? null : currentOrder - lastAppearance.narrativeOrder;

    if (gap === null) {
      alerts.push(AppearanceAlertSchema.parse({
        alertId: `no-appearance:${character.id}`,
        kind: "long-absence",
        code: "no-appearance",
        characterId: character.id,
        canonicalName: character.canonicalName,
        lastAppearanceNarrativeOrder: null,
        gapInNarrativePositions: null,
        threshold,
        message: `${character.canonicalName} 尚未在正文中出场`,
      }));
    } else if (gap >= threshold) {
      alerts.push(AppearanceAlertSchema.parse({
        alertId: `absence-exceeds-threshold:${character.id}`,
        kind: "long-absence",
        code: "absence-exceeds-threshold",
        characterId: character.id,
        canonicalName: character.canonicalName,
        lastAppearanceNarrativeOrder: lastAppearance.narrativeOrder,
        gapInNarrativePositions: gap,
        threshold,
        message: `${character.canonicalName} 已连续 ${gap} 个叙事位置未出场（阈值 ${threshold}）`,
      }));
    }

    if (!connectedCharacterIds.has(character.id)) {
      alerts.push(AppearanceAlertSchema.parse({
        alertId: `isolated-in-relation-graph:${character.id}`,
        kind: "isolated-relation",
        code: "isolated-in-relation-graph",
        characterId: character.id,
        canonicalName: character.canonicalName,
        lastAppearanceNarrativeOrder: lastAppearance?.narrativeOrder ?? null,
        gapInNarrativePositions: gap,
        threshold,
        message: `${character.canonicalName} 在关系图中为孤立节点（无任何关系边）`,
      }));
    }
  }

  return summarizeAppearanceAlerts(alerts);
}

export function summarizeAppearanceAlerts(
  alerts: readonly AppearanceAlert[],
): AppearanceAlertSummary {
  const parsedAlerts = z.array(AppearanceAlertSchema).parse(alerts);
  return AppearanceAlertSummarySchema.parse({
    alerts: parsedAlerts,
    longAbsenceCount: parsedAlerts.filter((alert) => alert.kind === "long-absence").length,
    isolatedRelationCount: parsedAlerts.filter((alert) => alert.kind === "isolated-relation").length,
    affectedCharacterIds: [...new Set(parsedAlerts.map((alert) => alert.characterId))],
  });
}
