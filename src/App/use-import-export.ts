import { useCallback } from 'react';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { platformClient } from '../platform';
import { planImportStructureRefresh } from '../core/workspace/import-structure-refresh';
import {
  exportStoryboardCsv, exportToDocxHtml, exportToEpubHtml, exportToFountain,
  exportToMarkdown, exportToTxt, resolveExportOptions,
  type ExportManuscript, type ExportOptions,
} from '../core/export';
import { exportToFdx } from '../core/export/fdx-exporter';
import { exportDocx } from '../core/export/docx-exporter';
import { exportEpub } from '../core/export/epub-exporter';
import { buildPrintableDocument } from '../core/export/pdf-print-flow';
import { splitManuscriptForWebNovel } from '../core/export/web-novel-adapter';
import type { FormatPreset } from '../core/manuscript/format-preset';
import type { StructureNode } from '../core/workspace/project-model';
import type { ExportFormatId, ExportLayoutOptions, WebNovelExportOptions } from '../features/export/ExportPanel';
import type { WordCountReport } from '../features/stats/StatsPanel';
import type { WordCountBucket } from '../platform/commands';
import { DEFAULT_EXPORT_TARGET_EXTENSIONS, type ExternalImportState, type WorkspaceProject } from './shared';

export function buildExportManuscript(
  projectTitle: string,
  nodes: readonly StructureNode[],
  sceneTextByNode: Readonly<Record<string, string>>,
): ExportManuscript {
  const ordered = [...nodes].sort((left, right) => left.narrativeOrder - right.narrativeOrder);
  const sceneEntries = ordered
    .filter((node) => node.levelKind === 'scene')
    .map((node) => ({
      sceneId: node.nodeId,
      title: node.displayTitle,
      relativePath: node.sceneFileRelativePath ?? undefined,
      text: sceneTextByNode[node.nodeId] ?? '',
    }));
  return {
    volumes: [{
      volumeId: 'default-volume',
      title: projectTitle,
      chapters: [{
        chapterId: 'default-chapter',
        title: projectTitle,
        scenes: sceneEntries,
      }],
    }],
  };
}

export function renderExportContent(
  format: ExportFormatId,
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: ExportOptions,
): string | null {
  switch (format) {
    case 'txt': return exportToTxt(manuscript, options);
    case 'markdown': return exportToMarkdown(manuscript, options);
    case 'fountain': return exportToFountain(manuscript, preset, options);
    case 'storyboard-csv': return exportStoryboardCsv(manuscript, preset, options);
    case 'docx': return exportToDocxHtml(manuscript, options);
    case 'epub': return exportToEpubHtml(manuscript, options);
    case 'pdf': return buildPrintableDocument(manuscript, preset, options).html;
    case 'fdx': return exportToFdx(manuscript, preset, options);
  }
}

// 分块编码避免大字节数组展开为参数时触发栈溢出；不依赖 Node Buffer。
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(''));
}

export function suggestedExportTargetPath(projectDirectory: string, format: ExportFormatId): string {
  const directoryName = projectDirectory.split(/[\\/]/).filter(Boolean).pop() ?? 'manuscript';
  return `${projectDirectory}/exports/${directoryName}.${DEFAULT_EXPORT_TARGET_EXTENSIONS[format]}`;
}

export interface ImportExportDeps {
  readonly project: WorkspaceProject | null;
  readonly projectRef: RefObject<WorkspaceProject | null>;
  readonly nodes: readonly StructureNode[];
  readonly sceneTextByNodeRef: RefObject<Record<string, string>>;
  readonly activeFormatPreset: FormatPreset;
  readonly importState: ExternalImportState;
  readonly exportLayoutOptions: ExportLayoutOptions;
  readonly exportTargetPath: string;
  readonly backupTargetPath: string;
  readonly flushPendingSaveRefCallback: () => void;
  readonly openProject: (target: WorkspaceProject & { readonly updatedAt: string | null }) => Promise<void>;
  readonly setImportState: Dispatch<SetStateAction<ExternalImportState>>;
  readonly setSaveErrorText: Dispatch<SetStateAction<string | null>>;
  readonly setWordCountResult: Dispatch<SetStateAction<WordCountBucket[] | null>>;
  readonly setWordCountStatusText: Dispatch<SetStateAction<string | null>>;
  readonly setExportTargetPath: Dispatch<SetStateAction<string>>;
  readonly setBackupTargetPath: Dispatch<SetStateAction<string>>;
  readonly setExportStatusText: Dispatch<SetStateAction<string | null>>;
}

export function useImportExport(deps: ImportExportDeps) {
  const {
    project, projectRef, nodes, sceneTextByNodeRef, activeFormatPreset,
    importState, exportLayoutOptions, exportTargetPath, backupTargetPath,
    flushPendingSaveRefCallback, openProject,
    setImportState, setSaveErrorText, setWordCountResult, setWordCountStatusText,
    setExportTargetPath, setBackupTargetPath, setExportStatusText,
  } = deps;

  const handleExportWordCountReport = useCallback((report: WordCountReport) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    const targetPath = `${currentProject.projectDirectory}/exports/字数报告.txt`;
    void platformClient.exportManuscriptFile({ targetPath, content: report.reportText })
      .then((writtenPath) => setWordCountStatusText(`字数报告已落盘至 ${writtenPath}`))
      .catch((error: unknown) => setWordCountStatusText(`字数报告落盘失败：${String(error)}`));
  }, [projectRef, setWordCountStatusText]);

  const handleWebNovelExport = useCallback((
    result: ReturnType<typeof splitManuscriptForWebNovel>,
    options: WebNovelExportOptions,
  ) => {
    const currentProject = projectRef.current;
    if (currentProject === null) return;
    void Promise.all(result.files.map((chapter) =>
      platformClient.exportManuscriptFile({
        targetPath: `${currentProject.projectDirectory}/exports/web-novel/${options.platformId}/${chapter.fileName}`,
        content: chapter.content,
      }),
    )).then((paths) => {
      setExportStatusText(`网文分段导出完成：${paths.length} 个章节文件（${options.platformId}）`);
    }).catch((error: unknown) => {
      setExportStatusText(`网文分段导出失败：${String(error)}`);
    });
  }, [projectRef, setExportStatusText]);

  const handlePreviewImport = useCallback(() => {
    if (project === null || importState.sourcePath.trim().length === 0) {
      setImportState((previous) => ({ ...previous, statusText: '请填写项目目录内的外部正文路径' }));
      return;
    }
    void platformClient.importExternalManuscript({
      projectId: project.projectId,
      sourcePath: importState.sourcePath.trim(),
      format: importState.format,
      encoding: importState.encoding,
      previewOnly: true,
    }).then((result) => {
      setImportState((previous) => ({
        ...previous,
        preview: {
          importPreviewId: result.importPreviewId,
          detectedEncoding: result.detectedEncoding,
          nodes: result.nodes,
        },
        statusText: `预览 ${result.nodes.length} 个结构节点（编码 ${result.detectedEncoding}，尚未写入真源）`,
      }));
    }).catch((error: unknown) => {
      setImportState((previous) => ({ ...previous, preview: null, statusText: `导入预览失败：${String(error)}` }));
    });
  }, [importState, project, setImportState]);

  const handleApplyImport = useCallback(() => {
    if (project === null || importState.preview === null) {
      setImportState((previous) => ({ ...previous, statusText: '请先执行导入预览' }));
      return;
    }
    flushPendingSaveRefCallback();
    const previewPlan = planImportStructureRefresh({
      currentNodes: nodes,
      previewNodes: importState.preview.nodes.map((node, index) => ({
        previewId: `${importState.preview?.importPreviewId ?? 'preview'}-${index}`,
        parentPreviewId: null,
        levelKind: node.levelKind,
        displayTitle: node.displayTitle,
        summary: '',
        status: 'concept' as const,
        storyTimeKey: null,
        tags: [],
        sceneFileRelativePath: node.sourcePathHint ?? null,
      })),
      provideNewNodeId: () => uuidv7(),
    });
    const blockingCount = previewPlan.issues.length;
    void platformClient.importExternalManuscript({
      projectId: project.projectId,
      sourcePath: importState.sourcePath.trim(),
      format: importState.format,
      encoding: importState.encoding,
      previewOnly: false,
      importPreviewId: importState.preview.importPreviewId,
    }).then((result) => {
      setImportState((previous) => ({
        ...previous,
        preview: null,
        statusText: `已应用导入 ${result.nodes.length} 个场景节点，结构树已自动刷新${blockingCount > 0 ? `；差异预览仍有 ${blockingCount} 条 blocking issues 须人工核对` : ''}`,
      }));
      void openProject(project).catch((error: unknown) => {
        setSaveErrorText(`导入后刷新作品失败：${String(error)}`);
      });
    }).catch((error: unknown) => {
      setImportState((previous) => ({ ...previous, statusText: `应用导入失败：${String(error)}` }));
    });
  }, [flushPendingSaveRefCallback, importState, nodes, openProject, project, setImportState, setSaveErrorText]);

  const handleFetchWordCount = useCallback(() => {
    if (project === null) {
      setWordCountStatusText('作品尚未创建，无法统计字数');
      return;
    }
    void platformClient.fetchWordCount({ projectId: project.projectId, granularity: 'book' })
      .then((result) => {
        setWordCountResult(result.buckets);
        setWordCountStatusText(`主进程字数统计：总计 ${result.totalCount} 字`);
      })
      .catch((error: unknown) => {
        setWordCountStatusText(`字数统计失败：${String(error)}`);
      });
  }, [project, setWordCountResult, setWordCountStatusText]);

  const handleExportRequested = useCallback((format: ExportFormatId, options: ExportLayoutOptions) => {
    if (project === null) {
      setExportStatusText('请先打开或创建作品再导出');
      return;
    }
    const targetPath = exportTargetPath.trim() || suggestedExportTargetPath(project.projectDirectory, format);
    setExportTargetPath(targetPath);
    const manuscript = buildExportManuscript(project.title, nodes, sceneTextByNodeRef.current);
    const exportOptions = resolveExportOptions({
      ...exportLayoutOptions,
      format: format === 'txt' ? 'txt' : format === 'markdown' ? 'markdown' : format === 'docx' ? 'docx-html' : format === 'epub' ? 'epub-html' : format === 'pdf' ? 'pdf-html' : 'markdown',
      includeToc: options.includeToc,
      includePageNumbers: options.includePageNumbers,
      includeAppendix: options.includeAppendix,
      title: project.title,
      lineBreakStyle: options.lineBreakStyle,
    }) as ExportOptions;
    if (format === 'docx' || format === 'epub') {
      void (async () => {
        const bytes = format === 'docx'
          ? await exportDocx(manuscript, exportOptions)
          : await exportEpub(manuscript, activeFormatPreset, exportOptions);
        return platformClient.exportManuscriptFileBytes({
          targetPath,
          contentBase64: bytesToBase64(bytes),
        });
      })().then((writtenPath) => {
        setExportStatusText(
          `已生成真 ${format.toUpperCase()} 文件至 ${writtenPath}；真机阅读器兼容性未实测`,
        );
      }).catch((error: unknown) => {
        setExportStatusText(`${format.toUpperCase()} 导出失败：${String(error)}`);
      });
      return;
    }
    if (format === 'pdf') {
      const printable = buildPrintableDocument(manuscript, activeFormatPreset, exportOptions);
      void platformClient.printPrintableHtml({ html: printable.html })
        .then(() => {
          setExportStatusText(
            `已打开系统打印对话框另存为 PDF（标题 ${printable.documentTitle}；真机另存结果未实测）`,
          );
        })
        .catch((error: unknown) => {
          setExportStatusText(`打开系统打印对话框失败：${String(error)}`);
        });
      return;
    }
    const content = renderExportContent(format, manuscript, activeFormatPreset, exportOptions);
    if (content === null) {
      setExportStatusText('暂不可导出：当前格式尚未提供对应渲染器');
      return;
    }
    void platformClient.exportManuscriptFile({ targetPath, content })
      .then((writtenPath) => {
        setExportStatusText(`已${options.chinesePunctuationRules ? '按中文标点规则' : '按原始标点'}导出 ${format} 至 ${writtenPath}`);
      })
      .catch((error: unknown) => {
        setExportStatusText(`导出失败：${String(error)}`);
      });
  }, [activeFormatPreset, exportLayoutOptions, exportTargetPath, nodes, project, sceneTextByNodeRef, setExportStatusText, setExportTargetPath]);

  const handleProjectArchiveRequested = useCallback(() => {
    if (project === null) {
      setExportStatusText('请先打开或创建作品再备份');
      return;
    }
    const targetPath = backupTargetPath.trim()
      || `${project.projectDirectory}/exports/${project.title.replace(/[\\/:*?"<>|]/g, '_')}-backup.zip`;
    setBackupTargetPath(targetPath);
    void platformClient.archiveProjectBackup({ projectId: project.projectId, targetPath })
      .then((archivedPath) => {
        setExportStatusText(`全项目备份已写入 ${archivedPath}（不含密钥与凭据）`);
      })
      .catch((error: unknown) => {
        setExportStatusText(`备份失败：${String(error)}`);
      });
  }, [backupTargetPath, project, setBackupTargetPath, setExportStatusText]);

  return {
    handleExportWordCountReport,
    handleWebNovelExport,
    handlePreviewImport,
    handleApplyImport,
    handleFetchWordCount,
    handleExportRequested,
    handleProjectArchiveRequested,
  };
}
