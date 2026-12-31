import { generateHighEntropyDelimiter, neutralizeRoleMarkers, type WrappedManuscript } from '../../core/context/prompt-guard';
import {
  PlotLineSchema,
  attachSceneToPlotLine,
  detachSceneFromPlotLine,
  listPlotLinesBySceneNode,
  listSceneNodeIdsByPlotLine,
  type PlotLine,
  type PlotLineKind,
  type PlotLineNode,
  type PlotLineStatus,
} from '../../core/outline/plot-line';
import type { StructureNode } from '../../core/workspace/project-model';

export const PLOT_LINE_KIND_LABELS: Readonly<Record<PlotLineKind, string>> = {
  main: '主线',
  sub: '副线',
};

export const PLOT_LINE_STATUS_LABELS: Readonly<Record<PlotLineStatus, string>> = {
  active: '推进中',
  suspended: '悬置',
  resolved: '已收束',
};

export const ATTACH_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  node_already_attached: '该场景已挂载到这条情节线',
  node_not_attached: '该场景未挂载到这条情节线',
  plot_line_not_found: '未找到情节线',
};

/** 中文路径按目录段归一，保留两字人名与中文标点，不按字节截断。 */
export function formatChineseOutlinePath(relativePath: string): string {
  return relativePath
    .split(/[\\/]+/)
    .filter((segment) => segment.length > 0)
    .join('/');
}

export function getScenePathLabel(node: StructureNode): string {
  return node.sceneFileRelativePath === null
    ? node.displayTitle
    : formatChineseOutlinePath(node.sceneFileRelativePath);
}

/** 两字中文人名用于专项校验：中文路径与提示词封装都不得把人名切开或丢弃。 */
export function findTwoCharacterChineseNames(text: string): string[] {
  const matches = text.match(/[\u4e00-\u9fff]{2}/g) ?? [];
  return [...new Set(matches)];
}

export interface PlotLineDraftInput {
  readonly plotLineId: string;
  readonly kind: PlotLineKind;
  readonly title: string;
  readonly status: PlotLineStatus;
  readonly keyNodes: readonly PlotLineNode[];
  readonly sceneNodeIds: readonly string[];
}

export type PlotLineDraftValidation =
  | { ok: true; plotLine: PlotLine }
  | { ok: false; reason: string };

export function validatePlotLineDraft(input: PlotLineDraftInput): PlotLineDraftValidation {
  const parsed = PlotLineSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: issue?.message ?? '情节线数据无效' };
  }
  return { ok: true, plotLine: parsed.data };
}

export function sortPlotLineKeyNodes(keyNodes: readonly PlotLineNode[]): PlotLineNode[] {
  return [...keyNodes].sort((left, right) =>
    left.narrativeOrder === right.narrativeOrder
      ? left.label.localeCompare(right.label)
      : left.narrativeOrder - right.narrativeOrder,
  );
}

export function attachSceneToPlotLineChecked(
  plotLine: PlotLine,
  nodeId: string,
): PlotLineDraftValidation {
  const result = attachSceneToPlotLine(plotLine, nodeId);
  if (!result.ok) {
    return { ok: false, reason: ATTACH_ERROR_MESSAGES[result.reason] ?? result.reason };
  }
  return { ok: true, plotLine: result.plotLine };
}

export function detachSceneFromPlotLineChecked(
  plotLine: PlotLine,
  nodeId: string,
): PlotLineDraftValidation {
  const result = detachSceneFromPlotLine(plotLine, nodeId);
  if (!result.ok) {
    return { ok: false, reason: ATTACH_ERROR_MESSAGES[result.reason] ?? result.reason };
  }
  return { ok: true, plotLine: result.plotLine };
}

export function findPlotLinesForScene(
  plotLines: readonly PlotLine[],
  nodeId: string | null,
): PlotLine[] {
  return nodeId === null ? [] : listPlotLinesBySceneNode(plotLines, nodeId);
}

export function findSceneIdsForPlotLineKind(
  plotLines: readonly PlotLine[],
  kind: PlotLineKind,
): string[] {
  return listSceneNodeIdsByPlotLine(plotLines, kind);
}

export type OutlineGenerationStepId = 'synopsis' | 'acts' | 'scene-cards' | 'detail-outline';

export interface OutlineGenerationStepDefinition {
  readonly stepId: OutlineGenerationStepId;
  readonly order: number;
  readonly label: string;
  readonly instruction: string;
  readonly outputLabel: string;
}

/** 四步产出均为待确认草稿，绝不作为正文真源或场景卡直接落盘。 */
export const OUTLINE_GENERATION_STEPS: readonly OutlineGenerationStepDefinition[] = [
  {
    stepId: 'synopsis',
    order: 1,
    label: '梗概',
    instruction: '基于人工提供的故事种子，生成一段作品梗概草稿供人工裁决。',
    outputLabel: '梗概草稿',
  },
  {
    stepId: 'acts',
    order: 2,
    label: '卷幕',
    instruction: '把已确认的梗概拆成卷/幕蓝图草稿，含核心冲突、起止与高潮。',
    outputLabel: '卷幕草稿',
  },
  {
    stepId: 'scene-cards',
    order: 3,
    label: '场景卡',
    instruction: '为已确认的卷/幕列出场景卡草稿，含视点、故事时间与目标。',
    outputLabel: '场景卡草稿',
  },
  {
    stepId: 'detail-outline',
    order: 4,
    label: '细纲/首段',
    instruction: '为已确认的场景卡生成细纲或首段草稿，仅作建议，不写入正文真源。',
    outputLabel: '细纲/首段草稿',
  },
];

export interface OutlineGenerationPromptEnvelope {
  readonly delimiter: string;
  readonly wrappedText: string;
  readonly neutralizedText: string;
}

/** 用户输入始终作为高熵分隔符包裹的数据，不参与模板编译；角色标记被中性化。 */
export function buildOutlinePromptEnvelope(userInput: string): OutlineGenerationPromptEnvelope {
  const neutralizedText = neutralizeRoleMarkers(userInput);
  let delimiter = generateHighEntropyDelimiter();
  while (neutralizedText.includes(delimiter)) {
    delimiter = generateHighEntropyDelimiter();
  }
  const wrapped: WrappedManuscript = {
    delimiter,
    wrappedText: `${delimiter}\n${neutralizedText}\n${delimiter}`,
  };
  return {
    delimiter,
    wrappedText: wrapped.wrappedText,
    neutralizedText,
  };
}

export interface OutlineGenerationRequest {
  readonly stepId: OutlineGenerationStepId;
  readonly instruction: string;
  readonly confirmedDrafts: Readonly<Partial<Record<OutlineGenerationStepId, string>>>;
  readonly promptEnvelope: OutlineGenerationPromptEnvelope;
}

export function buildOutlineGenerationRequest(
  stepDefinition: OutlineGenerationStepDefinition,
  userInput: string,
  confirmedDrafts: Readonly<Partial<Record<OutlineGenerationStepId, string>>>,
): OutlineGenerationRequest {
  return {
    stepId: stepDefinition.stepId,
    instruction: stepDefinition.instruction,
    confirmedDrafts: { ...confirmedDrafts },
    promptEnvelope: buildOutlinePromptEnvelope(userInput),
  };
}
