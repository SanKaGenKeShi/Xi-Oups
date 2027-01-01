import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCHEDULED_CHECKPOINT_POLICY } from '../../core/workspace/scheduled-checkpoint';
import {
  SCHEDULED_CHECKPOINT_STATE_LABELS,
  ScheduledCheckpointPanel,
  type ScheduledCheckpointPanelProps,
} from './ScheduledCheckpointPanel';

const LAST_AT = '2027-01-01T08:00:00.000Z';
const NOW = '2027-01-01T08:10:00.000Z';

function createProps(overrides: Partial<ScheduledCheckpointPanelProps> = {}): ScheduledCheckpointPanelProps {
  return {
    policy: DEFAULT_SCHEDULED_CHECKPOINT_POLICY,
    lastCheckpointAt: LAST_AT,
    now: NOW,
    sceneDirty: true,
    lockedCount: 2,
    enabled: true,
    onPolicyChange: vi.fn(),
    onEnabledChange: vi.fn(),
    ...overrides,
  };
}

function render(props: ScheduledCheckpointPanelProps): string {
  return renderToStaticMarkup(createElement(ScheduledCheckpointPanel, props));
}

describe('ScheduledCheckpointPanel', () => {
  it('按 evaluateScheduledCheckpointStatus 展示剩余时间及下次打点时间', () => {
    const html = render(createProps());
    expect(html).toContain('data-checkpoint-state="waiting_for_interval"');
    expect(html).toContain(SCHEDULED_CHECKPOINT_STATE_LABELS.waiting_for_interval);
    expect(html).toContain('05:00');
    expect(html).toContain('2027-01-01T08:15:00.000Z');
    expect(html).toContain('aria-label="定时打点间隔分钟"');
    expect(html).toContain('aria-label="仅场景脏时打点"');
    expect(html).toContain('aria-label="启用定时打点"');
  });

  it('场景干净、禁用与到期状态分别展示对应文案', () => {
    expect(render(createProps({ sceneDirty: false }))).toContain(
      'data-checkpoint-state="scene_clean"',
    );
    expect(render(createProps({ enabled: false }))).toContain(
      'data-checkpoint-state="disabled"',
    );
    expect(render(createProps({ now: '2027-01-01T08:15:00.000Z' }))).toContain(
      'data-checkpoint-state="due"',
    );
  });

  it('禁用时全部策略控件只读，且通过回调把策略变更交给父层', () => {
    const disabledHtml = render(createProps({ disabled: true }));
    expect(disabledHtml.match(/disabled=""/g)?.length).toBe(3);

    const onPolicyChange = vi.fn();
    const onEnabledChange = vi.fn();
    const props = createProps({ onPolicyChange, onEnabledChange });
    render(props);
    expect(onPolicyChange).not.toHaveBeenCalled();
    expect(onEnabledChange).not.toHaveBeenCalled();
  });
});
