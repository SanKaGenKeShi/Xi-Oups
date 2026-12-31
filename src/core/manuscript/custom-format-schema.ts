import { z } from "zod";
import {
  findTransitionCycles,
  FormatPresetSchema,
  getLineElementById,
  type FormatPreset,
  type TransitionKey,
} from "./format-preset";

export const CustomFormatSchema = FormatPresetSchema.extend({
  basedOnPresetId: z.string().min(1).optional(),
  version: z.number().int().positive(),
  customElementIds: z.array(z.string().min(1)),
});
export type CustomFormat = z.infer<typeof CustomFormatSchema>;

export interface TransitionGraphReport {
  deadEnds: Array<{ key: TransitionKey; elementId: string }>;
  unreachableElementIds: string[];
  cycles: ReturnType<typeof findTransitionCycles>;
}

export interface CustomFormatValidationIssue {
  path: string;
  message: string;
}

export interface CustomFormatValidationResult {
  success: boolean;
  format: CustomFormat | null;
  issues: CustomFormatValidationIssue[];
}

const TRANSITION_KEYS: TransitionKey[] = ["Enter", "Tab", "Shift+Enter"];
const NUMBERING_TEMPLATE_TOKEN_PATTERN = /\{sequence\}|\{scene\}|\{number\}/;

/**
 * 可达性按三个触发键的并集计算：任意键能到达即视为可切换到该元素，
 * 而死路按单个键分别检查，避免把 Tab 缺失误算成整体不可达。
 */
export function analyzeTransitionGraph(format: CustomFormat): TransitionGraphReport {
  const elementIds = format.lineElements.map((element) => element.elementId);
  const knownElementIds = new Set(elementIds);
  const deadEnds: TransitionGraphReport["deadEnds"] = [];
  const adjacency = new Map<string, Set<string>>();
  for (const elementId of elementIds) {
    adjacency.set(elementId, new Set<string>());
  }

  for (const transitionKey of TRANSITION_KEYS) {
    const outgoingByElement = new Set<string>();
    for (const target of format.transitions[transitionKey]) {
      if (!knownElementIds.has(target.fromElementId) || !knownElementIds.has(target.toElementId)) {
        continue;
      }
      adjacency.get(target.fromElementId)?.add(target.toElementId);
      outgoingByElement.add(target.fromElementId);
    }
    for (const elementId of elementIds) {
      if (!outgoingByElement.has(elementId)) {
        deadEnds.push({ key: transitionKey, elementId });
      }
    }
  }

  const entryElementId = elementIds[0];
  const reachable = new Set<string>();
  const pending: string[] = entryElementId === undefined ? [] : [entryElementId];
  while (pending.length > 0) {
    const currentElementId = pending.pop() ?? "";
    if (reachable.has(currentElementId)) {
      continue;
    }
    reachable.add(currentElementId);
    for (const nextElementId of adjacency.get(currentElementId) ?? []) {
      if (!reachable.has(nextElementId)) {
        pending.push(nextElementId);
      }
    }
  }

  return {
    deadEnds,
    unreachableElementIds: elementIds.filter((elementId) => !reachable.has(elementId)),
    cycles: findTransitionCycles(format),
  };
}

function validateRecognitionRegexes(format: CustomFormat, issues: CustomFormatValidationIssue[]): void {
  for (const element of format.lineElements) {
    const pattern = element.recognitionRule.regex;
    if (pattern === undefined) {
      continue;
    }
    try {
      new RegExp(pattern, "u");
    } catch {
      issues.push({
        path: `lineElements.${element.elementId}.recognitionRule.regex`,
        message: `元素 ${element.elementId} 的识别正则无法编译：${pattern}`,
      });
    }
  }
}

function validateReferences(format: CustomFormat, issues: CustomFormatValidationIssue[]): void {
  const knownElementIds = new Set(format.lineElements.map((element) => element.elementId));
  const cssClasses = new Set<string>();

  for (const element of format.lineElements) {
    if (cssClasses.has(element.cssClass)) {
      issues.push({
        path: `lineElements.${element.elementId}.cssClass`,
        message: `CSS 类重复：${element.cssClass}`,
      });
    }
    cssClasses.add(element.cssClass);
  }

  for (const transitionKey of TRANSITION_KEYS) {
    for (const target of format.transitions[transitionKey]) {
      if (!knownElementIds.has(target.fromElementId)) {
        issues.push({
          path: `transitions.${transitionKey}`,
          message: `未知起始元素 ${target.fromElementId}`,
        });
      }
      if (!knownElementIds.has(target.toElementId)) {
        issues.push({
          path: `transitions.${transitionKey}`,
          message: `未知目标元素 ${target.toElementId}`,
        });
      }
    }
  }

  for (const elementId of Object.keys(format.duration)) {
    if (!knownElementIds.has(elementId)) {
      issues.push({ path: "duration", message: `时长规则引用未知元素 ${elementId}` });
    }
  }

  for (const elementId of format.customElementIds) {
    if (!knownElementIds.has(elementId)) {
      issues.push({ path: "customElementIds", message: `自定义元素列表引用未知元素 ${elementId}` });
    }
  }

  if (!NUMBERING_TEMPLATE_TOKEN_PATTERN.test(format.numbering.formatTemplate)) {
    issues.push({
      path: "numbering.formatTemplate",
      message: "编号模板须包含 {sequence}、{scene} 或 {number} 占位符",
    });
  }
  if (getLineElementById(format, format.numbering.targetElementId) === undefined) {
    issues.push({
      path: "numbering.targetElementId",
      message: `编号目标元素不存在：${format.numbering.targetElementId}`,
    });
  }

  const mappingEntries: Array<[string, Record<string, string>]> = [
    ["exportMapping.fountainElementName", format.exportMapping.fountainElementName],
    ["exportMapping.fdxParagraphType", format.exportMapping.fdxParagraphType],
  ];
  for (const [mappingPath, mapping] of mappingEntries) {
    for (const elementId of Object.keys(mapping)) {
      if (!knownElementIds.has(elementId)) {
        issues.push({ path: mappingPath, message: `导出映射引用未知元素 ${elementId}` });
      }
    }
  }
  for (const column of format.exportMapping.csvColumns) {
    if (!knownElementIds.has(column.sourceElementId)) {
      issues.push({
        path: "exportMapping.csvColumns",
        message: `CSV 列「${column.columnName}」引用未知元素 ${column.sourceElementId}`,
      });
    }
  }
}

export function validateCustomFormat(input: unknown): CustomFormatValidationResult {
  const parsed = CustomFormatSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      format: null,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }

  const format = parsed.data;
  const issues: CustomFormatValidationIssue[] = [];
  const elementIds = format.lineElements.map((element) => element.elementId);
  if (new Set(elementIds).size !== elementIds.length) {
    issues.push({ path: "lineElements", message: "存在重复 elementId" });
  }

  validateRecognitionRegexes(format, issues);
  validateReferences(format, issues);

  const graph = analyzeTransitionGraph(format);
  for (const deadEnd of graph.deadEnds) {
    issues.push({
      path: `transitions.${deadEnd.key}`,
      message: `${deadEnd.key} 流转存在死路元素 ${deadEnd.elementId}`,
    });
  }
  for (const elementId of graph.unreachableElementIds) {
    issues.push({
      path: "transitions",
      message: `元素 ${elementId} 从首元素不可达`,
    });
  }
  for (const cycle of graph.cycles) {
    issues.push({
      path: `transitions.${cycle.key}`,
      message: `${cycle.key} 流转成环 ${cycle.elementIds.join(" -> ")}`,
    });
  }

  return {
    success: issues.length === 0,
    format: issues.length === 0 ? format : null,
    issues,
  };
}

export function assertValidCustomFormat(input: unknown): CustomFormat {
  const result = validateCustomFormat(input);
  if (!result.success || result.format === null) {
    throw new Error(`自定义格式校验失败: ${result.issues.map((issue) => issue.message).join("; ")}`);
  }
  return result.format;
}

export function toFormatPreset(format: CustomFormat): FormatPreset {
  return FormatPresetSchema.parse({
    presetId: format.presetId,
    displayName: format.displayName,
    mode: format.mode,
    lineElements: format.lineElements,
    transitions: format.transitions,
    numbering: format.numbering,
    duration: format.duration,
    levelLabels: format.levelLabels,
    exportMapping: format.exportMapping,
  });
}
