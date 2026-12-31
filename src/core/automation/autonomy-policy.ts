import { z } from "zod";

export const AutonomyLevelSchema = z.enum(["L0", "L1", "L2", "L3", "L4"]);
export type AutonomyLevel = z.infer<typeof AutonomyLevelSchema>;

export const AUTONOMY_LEVEL_LABELS: Readonly<Record<AutonomyLevel, string>> = {
  L0: "纯手写",
  L1: "建议模式",
  L2: "协同模式",
  L3: "自动流水线",
  L4: "深度代笔",
};

export const AUTONOMY_LEVEL_ORDER: Readonly<Record<AutonomyLevel, number>> = {
  L0: 0,
  L1: 1,
  L2: 2,
  L3: 3,
  L4: 4,
};

export const AutonomousTaskKindSchema = z.enum([
  "consistency_check",
  "chapter_summary",
  "foreshadowing_update",
  "card_fact_enrichment",
  "dialogue_voice_scoring",
  "suggestion_draft",
  "manuscript_write",
  "card_write",
]);
export type AutonomousTaskKind = z.infer<typeof AutonomousTaskKindSchema>;

export interface AutonomousTask {
  readonly kind: AutonomousTaskKind;
  readonly triggeredBy: "user" | "event" | "schedule";
  readonly writesSourceOfTruth: boolean;
}

export interface AutonomyDecision {
  readonly allowed: boolean;
  readonly requiresUserConfirmation: boolean;
  readonly reason: string;
}

export const MANUSCRIPT_WRITE_TASKS: ReadonlySet<AutonomousTaskKind> = new Set([
  "manuscript_write",
]);
export const CARD_WRITE_TASKS: ReadonlySet<AutonomousTaskKind> = new Set([
  "card_write",
]);

export function isAutonomyLevelEnabled(level: AutonomyLevel): boolean {
  return AUTONOMY_LEVEL_ORDER[level] >= AUTONOMY_LEVEL_ORDER.L2;
}

export function canRunAutonomousTask(
  level: AutonomyLevel,
  task: AutonomousTask,
  userConfirmed: boolean,
): AutonomyDecision {
  if (level === "L0" && task.triggeredBy !== "user") {
    return {
      allowed: false,
      requiresUserConfirmation: true,
      reason: "L0 纯手写不主动触发任务，仅点按时执行",
    };
  }

  if (
    task.writesSourceOfTruth ||
    MANUSCRIPT_WRITE_TASKS.has(task.kind) ||
    CARD_WRITE_TASKS.has(task.kind)
  ) {
    if (!userConfirmed || task.triggeredBy !== "user") {
      return {
        allowed: false,
        requiresUserConfirmation: true,
        reason: "写入正文或卡片的任务必须经用户确认并进入待确认队列，不能静默修改真源或卡片",
      };
    }
  }

  if (level === "L0") {
    return {
      allowed: userConfirmed || task.triggeredBy === "user",
      requiresUserConfirmation: false,
      reason: "L0 仅执行用户点按且不涉及真源写入的任务",
    };
  }

  if (level === "L1") {
    if (task.triggeredBy === "user") {
      return {
        allowed: true,
        requiresUserConfirmation: false,
        reason: "L1 按指令产出建议与只读分析",
      };
    }
    return {
      allowed: false,
      requiresUserConfirmation: true,
      reason: "L1 建议模式不主动触发任务",
    };
  }

  if (level === "L2") {
    if (task.kind === "consistency_check" || task.kind === "card_fact_enrichment") {
      return {
        allowed: true,
        requiresUserConfirmation: false,
        reason: "L2 允许主动轻量体检与卡片增量事实上报",
      };
    }
    if (task.triggeredBy === "user") {
      return {
        allowed: true,
        requiresUserConfirmation: false,
        reason: "L2 按指令执行只读分析与建议草稿",
      };
    }
    return {
      allowed: false,
      requiresUserConfirmation: true,
      reason: "L2 不自动运行该任务，需用户指令或升级自主度档位",
    };
  }

  if (
    task.kind === "suggestion_draft" ||
    task.kind === "foreshadowing_update" ||
    task.kind === "chapter_summary"
  ) {
    return {
      allowed: true,
      requiresUserConfirmation: false,
      reason: "该档位允许自动产出建议与待确认队列条目",
    };
  }

  return {
    allowed: true,
    requiresUserConfirmation: false,
    reason: `${AUTONOMY_LEVEL_LABELS[level]}允许自动执行该流水线任务`,
  };
}
