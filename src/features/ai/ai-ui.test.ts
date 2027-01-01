import { describe, expect, it } from 'vitest';
import { assembleContextSnapshot } from '../../core/context/context-assembler';
import type { ContextSegment } from '../../core/context/context-snapshot';
import type { ConsistencyIssue } from '../../core/consistency/rule-engine';
import { DEFAULT_PANEL_VISIBILITY } from '../app-state/store-types';
import { deduplicateSuppressionKeys } from '../review/consistency-ui';
import { sortContextSegmentsForPreview, totalSnapshotTokens } from './context-preview-ui';
import { listDefaultTaskSlots } from '../../core/ai/task-slots';
import {
  NO_MODEL_AUTONOMY_NOTICE,
  buildAutonomyGuidance,
  isSidebarVisibleUnderLevel,
  shutdownAiState,
} from './task-slot-ui';

describe('自主度降级到 L0 关闭侧栏', () => {
  it('一键关闭 AI 后回到 L0 且关停 AI 侧栏与待确认队列', () => {
    const shutdown = shutdownAiState(DEFAULT_PANEL_VISIBILITY);
    expect(shutdown.level).toBe('L0');
    expect(shutdown.panels.aiAssistant).toBe(false);
    expect(shutdown.panels.reviewQueue).toBe(false);
    expect(shutdown.panels.characterCard).toBe(true);
    expect(isSidebarVisibleUnderLevel(shutdown.level, shutdown.panels)).toBe(false);
  });

  it('L0 下即使面板标记仍为开启，AI 侧栏也不显示', () => {
    expect(isSidebarVisibleUnderLevel('L0', DEFAULT_PANEL_VISIBILITY)).toBe(false);
    expect(isSidebarVisibleUnderLevel('L1', DEFAULT_PANEL_VISIBILITY)).toBe(true);
  });

  it('无模型时仅允许 L0 并给出明确提示', () => {
    const guidance = buildAutonomyGuidance(listDefaultTaskSlots(), [], 'L3', DEFAULT_PANEL_VISIBILITY);
    expect(guidance.selectableLevels).toEqual(['L0']);
    expect(guidance.noModelOnlyL0).toBe(true);
    expect(guidance.notice).toBe(NO_MODEL_AUTONOMY_NOTICE);
    expect(guidance.downgradeTargets).toEqual(['L0', 'L1', 'L2']);
    expect(guidance.canShutdown).toBe(true);
  });

  it('有模型时按槽位上限开放档位，并列出当前档位以下的降级目标', () => {
    const slots = listDefaultTaskSlots();
    const guidance = buildAutonomyGuidance(
      slots,
      ['deepseek', 'anthropic'],
      'L3',
      DEFAULT_PANEL_VISIBILITY,
    );
    expect(guidance.selectableLevels).toEqual(['L0', 'L1', 'L2', 'L3', 'L4']);
    expect(guidance.downgradeTargets).toEqual(['L0', 'L1', 'L2']);
    expect(guidance.notice).toBeNull();
    expect(guidance.humanDuty).toContain('批量审阅');
    expect(guidance.currentLabel).toBe('自动流水线');
  });

  it('已关闭 AI 时不再提供一键关闭，但保留升档入口', () => {
    const closedPanels = shutdownAiState(DEFAULT_PANEL_VISIBILITY).panels;
    const guidance = buildAutonomyGuidance(
      listDefaultTaskSlots(),
      ['deepseek'],
      'L0',
      closedPanels,
    );
    expect(guidance.canShutdown).toBe(false);
    expect(guidance.selectableLevels).toContain('L1');
    expect(guidance.downgradeTargets).toEqual([]);
  });
});

describe('上下文预览与真实发送顺序一致', () => {
  const segments: ContextSegment[] = [
    { segmentId: 'context', sourceLabel: '前后文', priority: 30, text: '沈砚推门而入', indivisible: false },
    { segmentId: 'card', sourceLabel: '视点角色卡', priority: 95, text: '沈砚，镇抚司录事', indivisible: true },
    { segmentId: 'scene-card', sourceLabel: '场景卡', priority: 70, text: '夜雨，茶肆', indivisible: false },
    { segmentId: 'instruction', sourceLabel: '任务指令', priority: 100, text: '续写下一幕', indivisible: true },
  ];

  it('预览严格按 assembler 输出的稳定前缀顺序展示', () => {
    const snapshot = assembleContextSnapshot({
      snapshotId: 'snapshot-preview',
      modelId: 'claude-sonnet-4-6',
      tokenBudget: 1000,
      segments,
    });
    const ordered = sortContextSegmentsForPreview(snapshot);
    expect(ordered.map((entry) => entry.segment.segmentId)).toEqual(
      snapshot.includedSegments.map((segment) => segment.segmentId),
    );
    expect(ordered[0].segment.segmentId).toBe('instruction');
    expect(ordered.every((entry) => entry.isIncluded)).toBe(true);
    expect(totalSnapshotTokens(ordered)).toBeGreaterThan(0);
  });

  it('按预算裁剪出去的段保留原始优先级与文本，并标为未包含', () => {
    const snapshot = assembleContextSnapshot({
      snapshotId: 'snapshot-trimmed',
      modelId: 'claude-sonnet-4-6',
      tokenBudget: 20,
      reservedOutputTokens: 5,
      segments,
    });
    const ordered = sortContextSegmentsForPreview(snapshot, segments);
    expect(ordered.slice(0, snapshot.includedSegments.length).map((entry) => entry.segment.segmentId)).toEqual(
      snapshot.includedSegments.map((segment) => segment.segmentId),
    );
    const excludedEntries = ordered.filter((entry) => !entry.isIncluded);
    expect(excludedEntries.length).toBeGreaterThan(0);
    expect(excludedEntries.map((entry) => entry.segment.segmentId)).toEqual(
      snapshot.excludedSegmentIds,
    );
    expect(excludedEntries.every((entry) => entry.segment.text.length > 0 && entry.segment.priority > 0)).toBe(true);
    expect(totalSnapshotTokens(ordered)).toBeLessThanOrEqual(15);
  });
});

describe('抑制键去重', () => {
  const issue: ConsistencyIssue = {
    ruleId: 'f7.1.deceased-appearance',
    severity: 'error',
    title: '已故角色在之后叙事位置出场',
    message: '沈砚在叙事顺序 3 已故，却在 4 出场',
    narrativeOrder: 4,
    sceneId: 'scene-four',
    characterId: 'character-shen-yan',
    suppressionKey: 'deceased-appearance:character-shen-yan:scene-four:4',
    evidence: {},
  };

  it('重复抑制键只保留一份，并保留既有抑制列表', () => {
    const existing = ['name-spelling:沈研:沈砚:character-shen-yan'];
    expect(
      deduplicateSuppressionKeys(
        [issue.suppressionKey, issue.suppressionKey, ...existing],
        existing,
      ),
    ).toEqual([issue.suppressionKey]);
  });
});
