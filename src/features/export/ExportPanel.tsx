import { useState } from 'react';
import {
  WEB_NOVEL_PLATFORM_PROFILES,
  splitManuscriptForWebNovel,
  type AppendixSections,
  type ExportManuscript,
  type LineBreakStyle,
  type PageNumberPosition,
  type TocDepth,
  type WebNovelPlatform,
  type WebNovelSplitOptions,
  type WebNovelSplitResult,
} from '../../core/export';
import '../editor/feature-ui.css';

export type ExportFormatId =
  | 'txt'
  | 'markdown'
  | 'docx'
  | 'epub'
  | 'pdf'
  | 'fountain'
  | 'fdx'
  | 'storyboard-csv';

export interface ExportFormatOption {
  readonly id: ExportFormatId;
  readonly label: string;
  readonly category: 'document' | 'screenplay';
}

export const EXPORT_FORMAT_OPTIONS: readonly ExportFormatOption[] = [
  { id: 'txt', label: 'TXT', category: 'document' },
  { id: 'markdown', label: 'Markdown', category: 'document' },
  { id: 'docx', label: 'DOCX', category: 'document' },
  { id: 'epub', label: 'EPUB', category: 'document' },
  { id: 'pdf', label: 'PDF', category: 'document' },
  { id: 'fountain', label: 'Fountain', category: 'screenplay' },
  { id: 'fdx', label: 'FDX', category: 'screenplay' },
  { id: 'storyboard-csv', label: '分镜表 CSV', category: 'screenplay' },
];

export const EXPORT_TOC_DEPTH_OPTIONS: ReadonlyArray<{ id: TocDepth; label: string }> = [
  { id: 'volume', label: '仅卷' },
  { id: 'chapter', label: '卷与章' },
  { id: 'scene', label: '卷、章与场景' },
];

export const EXPORT_PAGE_NUMBER_POSITION_OPTIONS: ReadonlyArray<{ id: PageNumberPosition; label: string }> = [
  { id: 'bottom-center', label: '页脚居中' },
  { id: 'bottom-right', label: '页脚右侧' },
  { id: 'top-right', label: '页眉右侧' },
];

export const DEFAULT_APPENDIX_SECTION_FLAGS: AppendixSections = {
  wordCount: true,
  chapterBreakdown: true,
  characterMentions: true,
};

export interface ExportLayoutOptions {
  readonly includeToc: boolean;
  readonly includePageNumbers: boolean;
  readonly includeAppendix: boolean;
  readonly chinesePunctuationRules: boolean;
  readonly lineBreakStyle: LineBreakStyle;
  readonly fontFamily?: string;
  readonly chapterTitleTemplate?: string;
  readonly fontSizePt?: number;
  readonly lineHeight?: number;
  readonly bodyFontFamily?: string;
  readonly headingFontFamily?: string;
  readonly tocDepth?: TocDepth;
  readonly pageNumberPosition?: PageNumberPosition;
  readonly appendixSections?: AppendixSections;
}

export const DEFAULT_EXPORT_LAYOUT_OPTIONS: ExportLayoutOptions = {
  includeToc: true,
  includePageNumbers: false,
  includeAppendix: false,
  chinesePunctuationRules: true,
  lineBreakStyle: 'strict',
  fontFamily: 'Noto Sans CJK SC, Microsoft YaHei, sans-serif',
  chapterTitleTemplate: '{act}/{sequence}/{scene}',
  fontSizePt: 11,
  lineHeight: 1.85,
  bodyFontFamily: 'Noto Serif CJK SC, Source Han Serif SC, Songti SC, SimSun',
  headingFontFamily: 'Noto Sans CJK SC, Microsoft YaHei, sans-serif',
  tocDepth: 'scene',
  pageNumberPosition: 'bottom-center',
  appendixSections: DEFAULT_APPENDIX_SECTION_FLAGS,
};

export interface WebNovelExportOptions {
  readonly platformId: WebNovelPlatform;
  readonly maxWordsPerChapter?: number;
  readonly chapterTitleTemplate?: string;
  readonly batchSplit: boolean;
  readonly removeSensitiveFormatting: boolean;
  readonly lineBreakStyle: LineBreakStyle;
  readonly includeToc: boolean;
}

export const DEFAULT_WEB_NOVEL_EXPORT_OPTIONS: WebNovelExportOptions = {
  platformId: 'generic',
  batchSplit: true,
  removeSensitiveFormatting: true,
  lineBreakStyle: 'strict',
  includeToc: false,
};

export interface ExportFormatSupport {
  readonly includeToc: boolean;
  readonly includePageNumbers: boolean;
  readonly includeAppendix: boolean;
  readonly fontFamily: boolean;
  readonly typography: boolean;
}

const FORMAT_SUPPORT: Readonly<Record<ExportFormatId, ExportFormatSupport>> = {
  txt: { includeToc: true, includePageNumbers: false, includeAppendix: true, fontFamily: false, typography: false },
  markdown: { includeToc: true, includePageNumbers: false, includeAppendix: true, fontFamily: false, typography: false },
  docx: { includeToc: true, includePageNumbers: true, includeAppendix: true, fontFamily: true, typography: true },
  epub: { includeToc: true, includePageNumbers: true, includeAppendix: true, fontFamily: true, typography: true },
  pdf: { includeToc: true, includePageNumbers: true, includeAppendix: true, fontFamily: true, typography: true },
  fountain: { includeToc: true, includePageNumbers: false, includeAppendix: true, fontFamily: false, typography: false },
  fdx: { includeToc: true, includePageNumbers: false, includeAppendix: false, fontFamily: false, typography: false },
  'storyboard-csv': { includeToc: false, includePageNumbers: false, includeAppendix: false, fontFamily: false, typography: false },
};

/** 排版选项只暴露当前格式渲染器真正消费的项，避免开关看似生效却未进入内容。 */
export function describeFormatSupport(
  format: ExportFormatId,
  options: ExportLayoutOptions,
): readonly string[] {
  const support = FORMAT_SUPPORT[format];
  const activeOptions: string[] = [];
  if (support.includeToc && options.includeToc) activeOptions.push('目录');
  if (support.includePageNumbers && options.includePageNumbers) activeOptions.push('页码');
  if (support.includeAppendix && options.includeAppendix) activeOptions.push('附录');
  if (support.fontFamily && options.fontFamily !== undefined) activeOptions.push('字体排版');
  if (support.typography) {
    if (options.fontSizePt !== undefined) activeOptions.push('字号');
    if (options.lineHeight !== undefined) activeOptions.push('行距');
    if (options.tocDepth !== undefined) activeOptions.push('目录层级');
    if (options.pageNumberPosition !== undefined) activeOptions.push('页码位置');
    if (options.appendixSections !== undefined) activeOptions.push('附录分区');
  }
  return activeOptions;
}

export interface ExportPanelProps {
  readonly projectTitle: string;
  readonly selectedFormat: ExportFormatId;
  readonly layoutOptions: ExportLayoutOptions;
  readonly isExporting?: boolean;
  readonly isBackingUp?: boolean;
  readonly onFormatChange: (format: ExportFormatId) => void;
  readonly onLayoutOptionsChange: (options: ExportLayoutOptions) => void;
  readonly onExportRequested: (format: ExportFormatId, options: ExportLayoutOptions) => void;
  readonly onProjectArchiveRequested: () => void;
  readonly manuscript?: ExportManuscript;
  readonly webNovelOptions?: WebNovelExportOptions;
  readonly onWebNovelOptionsChange?: (options: WebNovelExportOptions) => void;
  readonly onWebNovelExport?: (result: WebNovelSplitResult, options: WebNovelExportOptions) => void;
}

export function ExportPanel({
  projectTitle,
  selectedFormat,
  layoutOptions,
  isExporting = false,
  isBackingUp = false,
  onFormatChange,
  onLayoutOptionsChange,
  onExportRequested,
  onProjectArchiveRequested,
  manuscript,
  webNovelOptions = DEFAULT_WEB_NOVEL_EXPORT_OPTIONS,
  onWebNovelOptionsChange,
  onWebNovelExport,
}: ExportPanelProps) {
  const [isFormatExpanded, setIsFormatExpanded] = useState(false);
  const [isWebNovelExpanded, setIsWebNovelExpanded] = useState(false);
  const [webNovelPlatformId, setWebNovelPlatformId] = useState<WebNovelPlatform>(
    webNovelOptions.platformId,
  );
  const [maxWordsInput, setMaxWordsInput] = useState(
    String(webNovelOptions.maxWordsPerChapter ?? WEB_NOVEL_PLATFORM_PROFILES[webNovelOptions.platformId].maxWordsPerChapter),
  );
  const [titleTemplateInput, setTitleTemplateInput] = useState(
    webNovelOptions.chapterTitleTemplate
      ?? WEB_NOVEL_PLATFORM_PROFILES[webNovelOptions.platformId].defaultChapterTitleTemplate,
  );

  const updateLayout = (patch: Partial<ExportLayoutOptions>) => {
    onLayoutOptionsChange({ ...layoutOptions, ...patch });
  };

  const updateWebNovel = (patch: Partial<WebNovelExportOptions>) => {
    onWebNovelOptionsChange?.({ ...webNovelOptions, ...patch });
  };

  const resolveWebNovelOptions = (): WebNovelExportOptions => {
    const profile = WEB_NOVEL_PLATFORM_PROFILES[webNovelPlatformId];
    const parsedMaxWords = Number(maxWordsInput);
    return {
      ...webNovelOptions,
      platformId: webNovelPlatformId,
      maxWordsPerChapter: Number.isFinite(parsedMaxWords) && parsedMaxWords > 0
        ? Math.round(parsedMaxWords)
        : profile.maxWordsPerChapter,
      chapterTitleTemplate: titleTemplateInput.trim().length > 0
        ? titleTemplateInput.trim()
        : profile.defaultChapterTitleTemplate,
    };
  };

  const handleWebNovelPlatformChange = (platformId: WebNovelPlatform) => {
    const profile = WEB_NOVEL_PLATFORM_PROFILES[platformId];
    setWebNovelPlatformId(platformId);
    setMaxWordsInput(String(profile.maxWordsPerChapter));
    setTitleTemplateInput(profile.defaultChapterTitleTemplate);
    updateWebNovel({
      platformId,
      maxWordsPerChapter: profile.maxWordsPerChapter,
      chapterTitleTemplate: profile.defaultChapterTitleTemplate,
      removeSensitiveFormatting: profile.removesSensitiveFormatting,
    });
  };

  const handleWebNovelExport = () => {
    if (manuscript === undefined || onWebNovelExport === undefined) {
      return;
    }
    const resolvedOptions = resolveWebNovelOptions();
    const splitOptions: WebNovelSplitOptions = {
      platformId: resolvedOptions.platformId,
      maxWordsPerChapter: resolvedOptions.maxWordsPerChapter,
      chapterTitleTemplate: resolvedOptions.chapterTitleTemplate,
      lineBreakStyle: resolvedOptions.lineBreakStyle,
      includeToc: resolvedOptions.includeToc,
    };
    const result = splitManuscriptForWebNovel(manuscript, splitOptions);
    onWebNovelExport(result, resolvedOptions);
  };

  const support = FORMAT_SUPPORT[selectedFormat];
  const activeLayoutLabels = describeFormatSupport(selectedFormat, layoutOptions);

  return (
    <section
      className="xi-feature-panel"
      aria-label="导入与导出"
      data-web-novel-export-enabled={onWebNovelExport === undefined ? 'false' : 'true'}
      data-manuscript-provided={manuscript === undefined ? 'false' : 'true'}
    >
      <header className="xi-feature-panel__header">
        <h2 className="xi-feature-panel__title">导入与导出</h2>
        <p className="xi-feature-panel__scope">F11 导入导出 · {projectTitle}</p>
      </header>

      <section className="xi-feature-section" aria-label="导出格式选择">
        <h3 className="xi-feature-section__title">导出格式</h3>
        <div className="xi-feature-toolbar">
          <label htmlFor="xi-export-format">目标格式</label>
          <select
            id="xi-export-format"
            className="xi-feature-select"
            value={selectedFormat}
            onChange={(event) => onFormatChange(event.target.value as ExportFormatId)}
          >
            <optgroup label="文档导出">
              {EXPORT_FORMAT_OPTIONS.filter((option) => option.category === 'document').map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </optgroup>
            <optgroup label="剧本与制片输出">
              {EXPORT_FORMAT_OPTIONS.filter((option) => option.category === 'screenplay').map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </optgroup>
          </select>
          <button
            className="xi-feature-button"
            type="button"
            aria-expanded={isFormatExpanded}
            onClick={() => setIsFormatExpanded(!isFormatExpanded)}
          >
            {isFormatExpanded ? '收起格式说明' : '全部格式'}
          </button>
        </div>
        {isFormatExpanded && (
          <div className="xi-feature-grid">
            {EXPORT_FORMAT_OPTIONS.map((option) => (
              <button
                key={option.id}
                className={`xi-feature-button${selectedFormat === option.id ? ' xi-feature-button--active' : ''}`}
                type="button"
                aria-pressed={selectedFormat === option.id}
                onClick={() => onFormatChange(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="xi-feature-section" aria-label="排版选项">
        <h3 className="xi-feature-section__title">排版选项</h3>
        <div className="xi-feature-toolbar">
          <label>
            <input
              type="checkbox"
              disabled={!support.includeToc}
              checked={support.includeToc && layoutOptions.includeToc}
              onChange={(event) => updateLayout({ includeToc: event.target.checked })}
            />
            目录
          </label>
          <label>
            <input
              type="checkbox"
              disabled={!support.includePageNumbers}
              checked={support.includePageNumbers && layoutOptions.includePageNumbers}
              onChange={(event) => updateLayout({ includePageNumbers: event.target.checked })}
            />
            页码
          </label>
          <label>
            <input
              type="checkbox"
              disabled={!support.includeAppendix}
              checked={support.includeAppendix && layoutOptions.includeAppendix}
              onChange={(event) => updateLayout({ includeAppendix: event.target.checked })}
            />
            附录
          </label>
          <label>
            <input
              type="checkbox"
              checked={layoutOptions.chinesePunctuationRules}
              onChange={(event) => updateLayout({ chinesePunctuationRules: event.target.checked })}
            />
            中文标点规则
          </label>
          <label htmlFor="xi-export-line-break">换行禁则</label>
          <select
            id="xi-export-line-break"
            className="xi-feature-select"
            value={layoutOptions.lineBreakStyle}
            onChange={(event) => updateLayout({ lineBreakStyle: event.target.value as LineBreakStyle })}
          >
            <option value="strict">严格避头尾</option>
            <option value="normal">常规换行</option>
          </select>
          <label htmlFor="xi-export-font-family">字体排版</label>
          <input
            id="xi-export-font-family"
            className="xi-feature-input"
            type="text"
            disabled={!support.fontFamily}
            value={support.fontFamily ? (layoutOptions.fontFamily ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.fontFamily ?? '') : ''}
            onChange={(event) => updateLayout({ fontFamily: event.target.value })}
          />
          <label htmlFor="xi-export-chapter-title-template">章节标题模板</label>
          <input
            id="xi-export-chapter-title-template"
            className="xi-feature-input"
            type="text"
            value={layoutOptions.chapterTitleTemplate ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.chapterTitleTemplate ?? ''}
            onChange={(event) => updateLayout({ chapterTitleTemplate: event.target.value })}
          />
          <label htmlFor="xi-export-toc-depth">目录层级</label>
          <select
            id="xi-export-toc-depth"
            className="xi-feature-select"
            disabled={!support.includeToc}
            value={layoutOptions.tocDepth ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.tocDepth ?? 'scene'}
            onChange={(event) => updateLayout({ tocDepth: event.target.value as TocDepth })}
          >
            {EXPORT_TOC_DEPTH_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          <label htmlFor="xi-export-page-number-position">页码位置</label>
          <select
            id="xi-export-page-number-position"
            className="xi-feature-select"
            disabled={!support.includePageNumbers}
            value={layoutOptions.pageNumberPosition ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.pageNumberPosition ?? 'bottom-center'}
            onChange={(event) => updateLayout({ pageNumberPosition: event.target.value as PageNumberPosition })}
          >
            {EXPORT_PAGE_NUMBER_POSITION_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          <label htmlFor="xi-export-font-size">正文字号（磅）</label>
          <input
            id="xi-export-font-size"
            className="xi-feature-input xi-numeric"
            type="number"
            min={8}
            max={18}
            step={0.5}
            disabled={!support.typography}
            value={layoutOptions.fontSizePt ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.fontSizePt ?? 11}
            onChange={(event) => {
              const parsed = Number(event.target.value);
              if (Number.isFinite(parsed) && parsed >= 8 && parsed <= 18) {
                updateLayout({ fontSizePt: parsed });
              }
            }}
          />
          <label htmlFor="xi-export-line-height">行距倍数</label>
          <input
            id="xi-export-line-height"
            className="xi-feature-input xi-numeric"
            type="number"
            min={1.2}
            max={2.5}
            step={0.05}
            disabled={!support.typography}
            value={layoutOptions.lineHeight ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.lineHeight ?? 1.85}
            onChange={(event) => {
              const parsed = Number(event.target.value);
              if (Number.isFinite(parsed) && parsed >= 1.2 && parsed <= 2.5) {
                updateLayout({ lineHeight: parsed });
              }
            }}
          />
          <label htmlFor="xi-export-body-font">正文字体</label>
          <input
            id="xi-export-body-font"
            className="xi-feature-input"
            type="text"
            disabled={!support.typography}
            value={layoutOptions.bodyFontFamily ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.bodyFontFamily ?? ''}
            onChange={(event) => updateLayout({ bodyFontFamily: event.target.value })}
          />
          <label htmlFor="xi-export-heading-font">标题字体</label>
          <input
            id="xi-export-heading-font"
            className="xi-feature-input"
            type="text"
            disabled={!support.typography}
            value={layoutOptions.headingFontFamily ?? DEFAULT_EXPORT_LAYOUT_OPTIONS.headingFontFamily ?? ''}
            onChange={(event) => updateLayout({ headingFontFamily: event.target.value })}
          />
        </div>
        <div className="xi-feature-toolbar" aria-label="附录分区选项">
          <label>
            <input
              type="checkbox"
              disabled={!support.includeAppendix}
              checked={(layoutOptions.appendixSections ?? DEFAULT_APPENDIX_SECTION_FLAGS).wordCount}
              onChange={(event) => updateLayout({
                appendixSections: {
                  ...(layoutOptions.appendixSections ?? DEFAULT_APPENDIX_SECTION_FLAGS),
                  wordCount: event.target.checked,
                },
              })}
            />
            附录含总字数
          </label>
          <label>
            <input
              type="checkbox"
              disabled={!support.includeAppendix}
              checked={(layoutOptions.appendixSections ?? DEFAULT_APPENDIX_SECTION_FLAGS).chapterBreakdown}
              onChange={(event) => updateLayout({
                appendixSections: {
                  ...(layoutOptions.appendixSections ?? DEFAULT_APPENDIX_SECTION_FLAGS),
                  chapterBreakdown: event.target.checked,
                },
              })}
            />
            附录含分卷分章字数
          </label>
          <label>
            <input
              type="checkbox"
              disabled={!support.includeAppendix}
              checked={(layoutOptions.appendixSections ?? DEFAULT_APPENDIX_SECTION_FLAGS).characterMentions}
              onChange={(event) => updateLayout({
                appendixSections: {
                  ...(layoutOptions.appendixSections ?? DEFAULT_APPENDIX_SECTION_FLAGS),
                  characterMentions: event.target.checked,
                },
              })}
            />
            附录含人物提及次数
          </label>
        </div>
        <p className="xi-feature-section__hint">
          {activeLayoutLabels.length > 0
            ? `当前格式生效选项：${activeLayoutLabels.join('、')}；其余选项此格式渲染器不支持。`
            : '当前格式不支持目录、页码、附录或字体排版，相关选项已禁用。'}
        </p>
        <button
          className="xi-feature-button"
          type="button"
          disabled={isExporting}
          onClick={() => onExportRequested(selectedFormat, layoutOptions)}
        >
          {isExporting ? '导出中…' : '导出当前作品'}
        </button>
      </section>

      <section className="xi-feature-section" aria-label="网文平台适配">
        <div className="xi-feature-toolbar">
          <h3 className="xi-feature-section__title">网文平台分段输出（F11.2）</h3>
          <button
            className="xi-feature-button"
            type="button"
            aria-expanded={isWebNovelExpanded}
            onClick={() => setIsWebNovelExpanded(!isWebNovelExpanded)}
          >
            {isWebNovelExpanded ? '收起分段选项' : '展开分段选项'}
          </button>
        </div>
        {isWebNovelExpanded && (
          <>
            <div className="xi-feature-toolbar">
              <label htmlFor="xi-export-web-novel-platform">目标平台</label>
              <select
                id="xi-export-web-novel-platform"
                className="xi-feature-select"
                value={webNovelPlatformId}
                onChange={(event) => handleWebNovelPlatformChange(event.target.value as WebNovelPlatform)}
              >
                {Object.values(WEB_NOVEL_PLATFORM_PROFILES).map((profile) => (
                  <option key={profile.platformId} value={profile.platformId}>
                    {profile.displayName}
                  </option>
                ))}
              </select>
              <label htmlFor="xi-export-web-novel-max-words">字数分段上限</label>
              <input
                id="xi-export-web-novel-max-words"
                className="xi-feature-input xi-numeric"
                type="number"
                min={1}
                value={maxWordsInput}
                onChange={(event) => {
                  setMaxWordsInput(event.target.value);
                  const parsed = Number(event.target.value);
                  if (Number.isFinite(parsed) && parsed > 0) {
                    updateWebNovel({ maxWordsPerChapter: Math.round(parsed) });
                  }
                }}
              />
              <label htmlFor="xi-export-web-novel-title-template">标题模板</label>
              <input
                id="xi-export-web-novel-title-template"
                className="xi-feature-input"
                type="text"
                value={titleTemplateInput}
                onChange={(event) => {
                  setTitleTemplateInput(event.target.value);
                  updateWebNovel({ chapterTitleTemplate: event.target.value });
                }}
              />
            </div>
            <div className="xi-feature-toolbar">
              <label>
                <input
                  type="checkbox"
                  checked={webNovelOptions.batchSplit}
                  onChange={(event) => updateWebNovel({ batchSplit: event.target.checked })}
                />
                批量拆分输出
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={webNovelOptions.removeSensitiveFormatting}
                  onChange={(event) => updateWebNovel({ removeSensitiveFormatting: event.target.checked })}
                />
                去除敏感格式（Markdown 标记、批注语法）
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={webNovelOptions.includeToc}
                  onChange={(event) => updateWebNovel({ includeToc: event.target.checked })}
                />
                生成目录
              </label>
              <label htmlFor="xi-export-web-novel-line-break">换行禁则</label>
              <select
                id="xi-export-web-novel-line-break"
                className="xi-feature-select"
                value={webNovelOptions.lineBreakStyle}
                onChange={(event) => updateWebNovel({ lineBreakStyle: event.target.value as LineBreakStyle })}
              >
                <option value="strict">严格避头尾</option>
                <option value="normal">常规换行</option>
              </select>
              <button
                className="xi-feature-button"
                type="button"
                disabled={manuscript === undefined || onWebNovelExport === undefined}
                onClick={handleWebNovelExport}
              >
                {manuscript === undefined || onWebNovelExport === undefined
                  ? '网文分段导出（需接入书稿与落盘回调）'
                  : '生成网文分段输出'}
              </button>
            </div>
            <p className="xi-feature-section__hint">
              分段结果由 core 网文适配器产出；传入书稿与落盘回调后才真正写文件，不静默改动正文真源。
            </p>
          </>
        )}
      </section>

      <section className="xi-feature-section" aria-label="全项目备份">
        <h3 className="xi-feature-section__title">全项目备份</h3>
        <p className="xi-feature-section__hint">一键打包项目目录与版本快照；不含系统凭据库密钥。</p>
        <button
          className="xi-feature-button"
          type="button"
          disabled={isBackingUp}
          onClick={onProjectArchiveRequested}
        >
          {isBackingUp ? '打包中…' : '创建全项目备份'}
        </button>
      </section>

      <p className="xi-feature-note">外部导入（Markdown/TXT、Fountain、.fdx）由父层调度，导入前须预览结构与中文编码。</p>
    </section>
  );
}
