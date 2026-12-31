import {
  makeConsistencyIssue,
  type ConsistencyCheckInput,
  type ConsistencyIssue,
  type ConsistencyRule,
  type ForeshadowRecord,
} from "./rule-engine";

const OVERDUE_FORESHADOW_RULE_ID = "f7.3.overdue-foreshadow";
const RECOVERY_CONTRADICTION_RULE_ID = "f7.3.recovery-contradiction";

export const overdueForeshadowRule: ConsistencyRule = {
  id: OVERDUE_FORESHADOW_RULE_ID,
  title: "未回收伏笔超期",
  defaultSeverity: "warning",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const currentOrder = input.currentNarrativeOrder;
    const maxPositions = input.maxUnresolvedNarrativePositions;
    if (currentOrder === null || maxPositions === null) {
      return [];
    }

    const issues: ConsistencyIssue[] = [];
    for (const foreshadow of input.foreshadows) {
      if (
        foreshadow.status === "abandoned" ||
        foreshadow.actualRecoveryAt !== null ||
        foreshadow.plantedAt.narrativeOrder > currentOrder
      ) {
        continue;
      }
      const elapsed = currentOrder - foreshadow.plantedAt.narrativeOrder;
      const overdueByLimit = elapsed > maxPositions;
      const overdueByExpected =
        foreshadow.expectedRecoveryAt !== null &&
        currentOrder > foreshadow.expectedRecoveryAt.narrativeOrder;
      if (!overdueByLimit && !overdueByExpected) {
        continue;
      }

      const expectedOrder = foreshadow.expectedRecoveryAt?.narrativeOrder;
      issues.push(
        makeConsistencyIssue(
          {
            message: `伏笔「${foreshadow.description}」自叙事位置 ${foreshadow.plantedAt.narrativeOrder} 埋设后已 ${elapsed} 个位置仍未回收${expectedOrder !== undefined ? `，已超过预期回收位置 ${expectedOrder}` : `，超过阈值 ${maxPositions}`}`,
          },
          OVERDUE_FORESHADOW_RULE_ID,
          "warning",
          this.title,
          currentOrder,
          null,
          null,
          `overdue-foreshadow:${foreshadow.foreshadowId}`,
          {
            foreshadowId: foreshadow.foreshadowId,
            plantedAt: String(foreshadow.plantedAt.narrativeOrder),
            elapsedPositions: String(elapsed),
          },
        ),
      );
    }
    return issues;
  },
};

function collectRecoveryContradictions(
  foreshadow: ForeshadowRecord,
): { code: string; message: string }[] {
  const contradictions: { code: string; message: string }[] = [];
  const actualOrder = foreshadow.actualRecoveryAt?.narrativeOrder;
  const expectedOrder = foreshadow.expectedRecoveryAt?.narrativeOrder;

  if (actualOrder !== undefined && actualOrder < foreshadow.plantedAt.narrativeOrder) {
    contradictions.push({ code: "before-planting", message: "回收点早于埋设点" });
  }
  if (actualOrder !== undefined && expectedOrder !== undefined && expectedOrder < actualOrder) {
    contradictions.push({ code: "expected-after-actual", message: "预期回收点晚于实际回收点" });
  }
  if (actualOrder !== undefined && foreshadow.status === "abandoned") {
    contradictions.push({ code: "after-abandonment", message: "已标废弃却仍有实际回收点" });
  }
  if (
    (actualOrder !== undefined && foreshadow.status === "planted") ||
    (actualOrder === undefined && foreshadow.status === "recovered")
  ) {
    contradictions.push({ code: "status-mismatch", message: "回收状态与实际回收点不一致" });
  }
  if (
    foreshadow.actualRecoveryAt === null ||
    foreshadow.recoveryDescription.length === 0 ||
    foreshadow.contradictionSubjectIds.length === 0
  ) {
    return contradictions;
  }

  const plantedText = foreshadow.plantedAt.description;
  const recoveryText = foreshadow.recoveryDescription;
  for (const contradictedSubjectId of foreshadow.contradictionSubjectIds) {
    const plantedAnchor = foreshadow.plantedAt.description.includes(contradictedSubjectId);
    const recoveryAnchor =
      recoveryText.includes(contradictedSubjectId) ||
      foreshadow.recoverySubjectIds.includes(contradictedSubjectId);
    if (plantedAnchor && recoveryAnchor) {
      contradictions.push({
        code: "recovery-content-contradiction",
        message: `回收内容「${recoveryText}」与埋设内容「${plantedText}」在「${contradictedSubjectId}」上矛盾`,
      });
    }
  }
  return contradictions;
}

export const recoveryContradictionRule: ConsistencyRule = {
  id: RECOVERY_CONTRADICTION_RULE_ID,
  title: "伏笔回收内容与埋设或状态矛盾",
  defaultSeverity: "error",
  evaluate(input: ConsistencyCheckInput): ConsistencyIssue[] {
    const issues: ConsistencyIssue[] = [];
    for (const foreshadow of input.foreshadows) {
      const contradictions = collectRecoveryContradictions(foreshadow);
      const narrativeOrder =
        foreshadow.actualRecoveryAt?.narrativeOrder ?? foreshadow.plantedAt.narrativeOrder;
      const sceneId = foreshadow.actualRecoveryAt?.sceneId ?? foreshadow.plantedAt.sceneId;
      for (const contradiction of contradictions) {
        issues.push(
          makeConsistencyIssue(
            {
              message: `伏笔「${foreshadow.description}」：${contradiction.message}`,
            },
            RECOVERY_CONTRADICTION_RULE_ID,
            "error",
            this.title,
            narrativeOrder,
            sceneId,
            null,
            `recovery-contradiction:${foreshadow.foreshadowId}:${contradiction.code}`,
            { foreshadowId: foreshadow.foreshadowId, kind: contradiction.code },
          ),
        );
      }
    }
    return issues;
  },
};

export const foreshadowConsistencyRules: readonly ConsistencyRule[] = [
  overdueForeshadowRule,
  recoveryContradictionRule,
];
