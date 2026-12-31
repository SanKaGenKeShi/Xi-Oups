import { z } from "zod";

export const IncrementalFactKindSchema = z.enum([
  "identity-addition",
  "anchored-state-change",
  "card-contradiction",
]);
export type IncrementalFactKind = z.infer<typeof IncrementalFactKindSchema>;

export const RejectionReasonCodeSchema = z.enum([
  "missing-narrative-anchor",
  "behavior-generalization",
  "emotion-reaction-generalization",
  "voice-tone-generalization",
  "disallowed-kind",
]);
export type RejectionReasonCode = z.infer<typeof RejectionReasonCodeSchema>;

export const IncrementalFactSchema = z.object({
  factId: z.string().min(1),
  kind: z.string().min(1),
  characterId: z.string().min(1),
  claim: z.string().min(1),
  narrativeAnchor: z
    .object({
      sceneId: z.string().min(1),
      narrativeOrder: z.number().int().nonnegative(),
    })
    .nullable()
    .optional(),
});
export type IncrementalFact = z.infer<typeof IncrementalFactSchema>;

export type IncrementalFactDecision =
  | { status: "accept"; kind: IncrementalFactKind }
  | { status: "reject"; reasonCode: RejectionReasonCode; reason: string };

const GENERALIZATION_PATTERNS: readonly (readonly [RejectionReasonCode, RegExp])[] = [
  ["behavior-generalization", /习惯|总是|每次|一律|经常|平时|向来|一贯|凡是|遇到.*就|压力下|一.*就|会摔杯|摔杯|行为模式|决策模式|口癖|习惯动作/],
  ["emotion-reaction-generalization", /情绪反应|一被.*就|受到.*时会|感到.*时总|容易愤怒|容易紧张|情绪化|下意识.*反应/],
  ["voice-tone-generalization", /口吻|语气|说话风格|用词层级|句式偏好|台词风格|语言习惯|说话方式|讲话方式|语气偏/],
];

function findGeneralization(claim: string): RejectionReasonCode | null {
  for (const [reasonCode, pattern] of GENERALIZATION_PATTERNS) {
    if (pattern.test(claim)) {
      return reasonCode;
    }
  }
  return null;
}

function describeRejection(reasonCode: RejectionReasonCode): string {
  switch (reasonCode) {
    case "behavior-generalization":
      return "拒绝行为习惯归纳：F2.12 只允许新增身份事实、带叙事锚点的状态变更与卡面矛盾";
    case "emotion-reaction-generalization":
      return "拒绝情绪反应归纳：F2.12 不归纳一次性情绪或应激反应";
    case "voice-tone-generalization":
      return "拒绝口吻归纳：台词风格只能由人工或显式归纳草稿写入行为层";
    case "missing-narrative-anchor":
      return "缺少叙事锚点：状态变更必须锚定到具体场景与叙事位置";
    case "disallowed-kind":
      return "不在 F2.12 允许的三类增量事实之内";
  }
}

export function validateIncrementalFact(fact: IncrementalFact): IncrementalFactDecision {
  const parsed = IncrementalFactSchema.safeParse(fact);
  if (!parsed.success) {
    return { status: "reject", reasonCode: "disallowed-kind", reason: "增量事实结构校验失败" };
  }
  const validated = parsed.data;

  if (
    validated.kind !== "identity-addition" &&
    validated.kind !== "anchored-state-change" &&
    validated.kind !== "card-contradiction"
  ) {
    return {
      status: "reject",
      reasonCode: "disallowed-kind",
      reason: describeRejection("disallowed-kind"),
    };
  }

  if (validated.kind === "anchored-state-change" && !validated.narrativeAnchor) {
    return {
      status: "reject",
      reasonCode: "missing-narrative-anchor",
      reason: describeRejection("missing-narrative-anchor"),
    };
  }

  const generalization = findGeneralization(validated.claim);
  if (generalization !== null) {
    return {
      status: "reject",
      reasonCode: generalization,
      reason: describeRejection(generalization),
    };
  }

  return { status: "accept", kind: validated.kind };
}
