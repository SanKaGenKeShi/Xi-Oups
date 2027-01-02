import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { defaultRuleSettings } from '../../core/consistency/rule-settings';
import { ReviewPanel } from './ReviewPanel';
import { RuleSettingsPanel } from './RuleSettingsPanel';

describe('F7.1 规则配置与 F7.6 全书扫描纯 UI', () => {
  it('规则配置面板渲染开关、严重级别与抑制恢复，不含写入控件', () => {
    const settings = defaultRuleSettings().slice(0, 2);
    const html = renderToStaticMarkup(
      createElement(RuleSettingsPanel, {
        settings: [{ ...settings[0], suppressedKeys: ['name-spelling:沈研'] }, settings[1]],
        onToggleRule: () => undefined,
        onChangeSeverity: () => undefined,
        onRestoreSuppressedKey: () => undefined,
      }),
    );
    expect(html).toContain('规则配置');
    expect(html).toContain('启用规则 f7.1.');
    expect(html).toContain('严重级别 f7.1.');
    expect(html).toContain('name-spelling:沈研');
    expect(html).toContain('恢复此问题');
    expect(html).not.toContain('已自动写入');
  });

  it('审稿面板展示 light/full 扫描入口与扫描进度，并保留规则配置页签', () => {
    const html = renderToStaticMarkup(
      createElement(ReviewPanel, {
        issues: [],
        scenes: [],
        suppressedKeys: [],
        onLocateOriginal: () => undefined,
        onSuppressIssues: () => undefined,
        onScanBook: () => undefined,
        ruleSettings: defaultRuleSettings(),
        onToggleRule: () => undefined,
        bookScanReport: {
          mode: 'full',
          issues: [],
          locatableIssues: [],
          issuesBySeverity: { error: [], warning: [], info: [] },
          counts: { error: 1, warning: 2, info: 3 },
          suppressionKeys: [],
          progress: {
            mode: 'full',
            totalScenes: 12,
            processedBatches: 1,
            totalBatches: 1,
            page: 0,
            pageSize: 50,
            totalIssueCount: 6,
            hasMorePages: false,
          },
        },
      }),
    );
    expect(html).toContain('实时轻量扫描');
    expect(html).toContain('全书批量扫描');
    expect(html).toContain('规则配置');
    expect(html).toContain('全书扫描进度');
    expect(html).toContain('12');
    expect(html).toContain('问题列表由扫描结果传入，正文真源不会被扫描改动。');
  });
});
