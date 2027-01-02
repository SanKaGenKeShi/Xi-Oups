import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { assertValidFormatPreset } from '../../core/manuscript/format-preset';
import filmScreenplayPreset from '../../../presets/formats/film-screenplay.json';
import {
  buildCallSheet,
  buildCallSheetPrintPreview,
  buildDialogueStats,
  buildSceneList,
} from '../../core/export/production-outputs';
import type { ExportManuscript } from '../../core/export/export-options';
import { CHINESE_SCENE_RELATIVE_PATH } from '../../../tests/fixtures/chinese-manuscript';
import {
  PRINT_PREVIEW_ACTIONS,
  PRINT_PREVIEW_HINT,
  ProductionOutputsPanel,
} from './ProductionOutputsPanel';
import {
  DEFAULT_EXPORT_LAYOUT_OPTIONS,
  EXPORT_PAGE_NUMBER_POSITION_OPTIONS,
  EXPORT_TOC_DEPTH_OPTIONS,
  ExportPanel,
  describeFormatSupport,
} from './ExportPanel';

const preset = assertValidFormatPreset(filmScreenplayPreset);

const manuscript: ExportManuscript = {
  volumes: [
    {
      volumeId: '019a0000-0000-7000-8000-000000000001',
      title: '第一卷·夜雨',
      chapters: [
        {
          chapterId: '019a0000-0000-7000-8000-000000000002',
          title: '第三章',
          scenes: [
            {
              sceneId: '019a0000-0000-7000-8000-000000000003',
              title: '夜谈',
              relativePath: CHINESE_SCENE_RELATIVE_PATH,
              text: ['INT. 茶寮 - 夜', '', '@沈砚', '今夜雨大，林清别走。', '', '@林清', '茶放这边。'].join('\n'),
            },
          ],
        },
      ],
    },
  ],
};

describe('制片输出面板只读预览依赖的 core 载荷', () => {
  it('场景清单包含中文路径场景与预设时长估算', () => {
    const result = buildSceneList(manuscript, preset, {
      title: '雨夜渡口',
      sceneMeta: {
        [CHINESE_SCENE_RELATIVE_PATH]: {
          sceneId: CHINESE_SCENE_RELATIVE_PATH,
          viewpoint: '沈砚',
          shootDay: '第 1 拍摄日',
        },
      },
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].viewpoint).toBe('沈砚');
    expect(result.rows[0].estimatedSeconds).toBeGreaterThan(0);
  });

  it('台词统计按 2 字中文人名汇总', () => {
    const stats = buildDialogueStats(manuscript, preset);
    expect(stats.rows.map((row) => row.characterName).sort((left, right) =>
      left.localeCompare(right, 'zh-CN'),
    )).toEqual(['林清', '沈砚']);
    expect(stats.totalDialogueLines).toBe(2);
  });

  it('拍摄通告单同时产出纯文本与可打印 HTML 载荷，不生成 PDF', () => {
    const callSheet = buildCallSheet(manuscript, preset, {
      title: '雨夜渡口',
      sceneMeta: {
        [CHINESE_SCENE_RELATIVE_PATH]: {
          sceneId: CHINESE_SCENE_RELATIVE_PATH,
          shootDay: '第 1 拍摄日',
        },
      },
    });
    expect(callSheet.plainText).toContain('拍摄日：第 1 拍摄日');
    expect(callSheet.printableHtml).toContain('拍摄日：第 1 拍摄日');
    expect(callSheet.printableHtml).not.toContain('<script');
  });

  it('拍摄日预览覆盖仅改变通告单分组，不改写传入 options 或正文真源', () => {
    const originalText = manuscript.volumes[0].chapters[0].scenes[0].text;
    const options = {
      title: '雨夜渡口',
      sceneMeta: {
        [CHINESE_SCENE_RELATIVE_PATH]: { sceneId: CHINESE_SCENE_RELATIVE_PATH, shootDay: '第 1 拍摄日' },
      },
    };
    const overrides = { [CHINESE_SCENE_RELATIVE_PATH]: '第 2 拍摄日' };
    const previewOptions = {
      ...options,
      sceneMeta: {
        ...options.sceneMeta,
        [CHINESE_SCENE_RELATIVE_PATH]: {
          ...options.sceneMeta[CHINESE_SCENE_RELATIVE_PATH],
          shootDay: overrides[CHINESE_SCENE_RELATIVE_PATH],
        },
      },
    };
    const callSheet = buildCallSheet(manuscript, preset, previewOptions);
    expect(callSheet.groups.map((group) => group.shootDay)).toEqual(['第 2 拍摄日']);
    expect(options.sceneMeta[CHINESE_SCENE_RELATIVE_PATH].shootDay).toBe('第 1 拍摄日');
    expect(manuscript.volumes[0].chapters[0].scenes[0].text).toBe(originalText);
  });

  it('标准 PDF 打印预览入口产出 HTML 与 A4 系统打印约定', () => {
    const preview = buildCallSheetPrintPreview(manuscript, preset, {
      title: '雨夜渡口',
      sceneMeta: {
        [CHINESE_SCENE_RELATIVE_PATH]: { sceneId: CHINESE_SCENE_RELATIVE_PATH, shootDay: '第 1 拍摄日' },
      },
    });
    expect(preview.documentTitle).toBe('拍摄通告单：雨夜渡口');
    expect(preview.html).toContain('拍摄日：第 1 拍摄日');
    expect(preview.callContract.pageSettings.paperSize).toBe('A4');
    expect(preview.callContract.deliveryMode).toBe('system_print_save_as_pdf');
    expect(preview.callContract.outputProducedByCore).toBe(false);
  });

  it('标准 PDF 打印预览旁提供保存 HTML 载荷与打开系统打印对话框按钮及明确文案', () => {
    const onSavePrintableHtml = vi.fn();
    const onPrintPrintableHtml = vi.fn();
    const html = renderToStaticMarkup(createElement(ProductionOutputsPanel, {
      manuscript,
      preset,
      options: {
        title: '雨夜渡口',
        sceneMeta: {
          [CHINESE_SCENE_RELATIVE_PATH]: { sceneId: CHINESE_SCENE_RELATIVE_PATH, shootDay: '第 1 拍摄日' },
        },
      },
      onSavePrintableHtml,
      onPrintPrintableHtml,
      initialTab: 'call-sheet',
      initialPayloadFormat: 'pdfPrintPreview',
    }));
    expect(html).toContain(PRINT_PREVIEW_ACTIONS.saveHtml);
    expect(html).toContain(PRINT_PREVIEW_ACTIONS.openSystemPrint);
    expect(html).toContain(PRINT_PREVIEW_HINT);
    expect(html).toContain('系统打印对话框可手动另存为 PDF，不生成 PDF 二进制');
    expect(`data-action="${PRINT_PREVIEW_ACTIONS.saveHtmlAction}"`).toBe('data-action="save-printable-html"');
    expect(`data-action="${PRINT_PREVIEW_ACTIONS.printHtmlAction}"`).toBe('data-action="print-printable-html"');
    expect(onSavePrintableHtml).not.toHaveBeenCalled();
    expect(onPrintPrintableHtml).not.toHaveBeenCalled();
  });

  it('导出面板呈现目录层级、页码位置、字号行距、正文字体与附录分区选项', () => {
    const html = renderToStaticMarkup(createElement(ExportPanel, {
      projectTitle: '雨夜渡口',
      selectedFormat: 'pdf',
      layoutOptions: DEFAULT_EXPORT_LAYOUT_OPTIONS,
      onFormatChange: vi.fn(),
      onLayoutOptionsChange: vi.fn(),
      onExportRequested: vi.fn(),
      onProjectArchiveRequested: vi.fn(),
    }));
    for (const id of [
      'xi-export-toc-depth',
      'xi-export-page-number-position',
      'xi-export-font-size',
      'xi-export-line-height',
      'xi-export-body-font',
      'xi-export-heading-font',
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('附录含总字数');
    expect(html).toContain('附录含分卷分章字数');
    expect(html).toContain('附录含人物提及次数');
    expect(EXPORT_TOC_DEPTH_OPTIONS.map((option) => option.id)).toEqual(['volume', 'chapter', 'scene']);
    expect(EXPORT_PAGE_NUMBER_POSITION_OPTIONS.map((option) => option.id)).toEqual([
      'bottom-center', 'bottom-right', 'top-right',
    ]);
    expect(describeFormatSupport('pdf', DEFAULT_EXPORT_LAYOUT_OPTIONS)).toContain('目录层级');
    expect(describeFormatSupport('txt', DEFAULT_EXPORT_LAYOUT_OPTIONS)).not.toContain('目录层级');
  });

  it('制片输出面板提供分镜表页签与标准 PDF 打印就绪信息', () => {
    const html = renderToStaticMarkup(createElement(ProductionOutputsPanel, {
      manuscript,
      preset,
      options: { title: '雨夜渡口' },
      onSavePrintableHtml: vi.fn(),
      onPrintPrintableHtml: vi.fn(),
      initialTab: 'storyboard',
    }));
    expect(html).toContain('分镜表');
    expect(html).toContain('分镜表标准 PDF 打印就绪信息');
    expect(html).toContain(PRINT_PREVIEW_ACTIONS.openSystemPrint);
    expect(html).toContain(PRINT_PREVIEW_HINT);
    expect(html).not.toContain('window.print');
  });
});
