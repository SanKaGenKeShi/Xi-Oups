import type { LevelLabels } from '../../core/manuscript/format-preset';
import type { StructureLevelKind } from '../../core/workspace/project-model';

/** 预设只声明 act/sequence/scene 三层；branch 为互动叙事的分支节点，始终沿用「分支节点」。 */
export const BRANCH_LEVEL_LABEL = "分支节点";

const FALLBACK_LEVEL_LABELS: LevelLabels = {
  act: "卷/幕",
  sequence: "章/集/场次",
  scene: "场景",
};

export interface StructureDisplayLabel {
  levelKind: StructureLevelKind;
  levelLabel: string;
  displayName: string;
}

export function getLevelLabel(
  levelKind: StructureLevelKind,
  levelLabels?: Partial<LevelLabels> | null,
): string {
  if (levelKind === "branch") {
    return BRANCH_LEVEL_LABEL;
  }
  const candidate = levelLabels?.[levelKind]?.trim();
  if (candidate !== undefined && candidate !== "") {
    return candidate;
  }
  return FALLBACK_LEVEL_LABELS[levelKind];
}

export function formatStructureDisplayName(
  displayTitle: string,
  levelKind: StructureLevelKind,
  levelLabels?: Partial<LevelLabels> | null,
): string {
  const levelLabel = getLevelLabel(levelKind, levelLabels);
  const title = displayTitle.trim();
  if (title === "") {
    return levelLabel;
  }
  return title.startsWith(levelLabel) ? title : `${levelLabel} · ${title}`;
}

export function describeStructureNode(
  displayTitle: string,
  levelKind: StructureLevelKind,
  levelLabels?: Partial<LevelLabels> | null,
): StructureDisplayLabel {
  return {
    levelKind,
    levelLabel: getLevelLabel(levelKind, levelLabels),
    displayName: formatStructureDisplayName(displayTitle, levelKind, levelLabels),
  };
}

export function buildLevelLabelMap(
  levelLabels?: Partial<LevelLabels> | null,
): Record<StructureLevelKind, string> {
  return {
    act: getLevelLabel("act", levelLabels),
    sequence: getLevelLabel("sequence", levelLabels),
    scene: getLevelLabel("scene", levelLabels),
    branch: BRANCH_LEVEL_LABEL,
  };
}
