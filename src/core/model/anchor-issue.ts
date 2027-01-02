import { z } from "zod";
import { NarrativeOrderSchema } from "../storytime";

/** 以叙事位置锚定的待确认问题共用字段；只输出建议，不写真源。 */
export const NarrativeAnchorIssueSchema = z.object({
  kind: z.string().min(1),
  narrativeOrder: NarrativeOrderSchema,
  reason: z.string().min(1),
  suppressionKey: z.string().min(1),
  relatedEventId: z.string().min(1).nullable().prefault(null),
});
export type NarrativeAnchorIssue = z.infer<typeof NarrativeAnchorIssueSchema>;
