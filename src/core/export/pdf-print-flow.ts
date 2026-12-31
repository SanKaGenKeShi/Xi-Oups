import type { FormatPreset } from "../manuscript/format-preset";
import { exportPrintHtml, type PrintHtmlOptions } from "./print-html-exporter";
import { resolveExportOptions, type ExportManuscript, type ExportOptions } from "./export-options";
import { flattenExportEntries } from "./export-manuscript";

export const PRINT_PAPER_SIZE = "A4" as const;
export const PRINT_MARGIN_MM = { top: 22, right: 18, bottom: 22, left: 18 } as const;
export const PRINT_COMMAND_NAME = "print_html_to_pdf" as const;

/**
 * 系统打印另存 PDF 由隐藏 WebView 渲染自包含 HTML（Windows WebView2 PrintToPdf / macOS WKWebView NSPrintOperation），
 * 本层只产出文档载荷与调用约定，不生成 PDF 二进制，也不提供 .pdf 文件字节。
 */
export type PdfDeliveryMode = "system_print_save_as_pdf";

export interface PrintPageSettings {
  paperSize: typeof PRINT_PAPER_SIZE;
  marginMm: Readonly<{ top: number; right: number; bottom: number; left: number }>;
  displayHeaderFooter: boolean;
  printBackground: boolean;
  prefersLowInk: boolean;
}

export interface SystemPrintCallContract {
  commandName: typeof PRINT_COMMAND_NAME;
  deliveryMode: PdfDeliveryMode;
  htmlDocument: string;
  documentTitle: string;
  pageSettings: PrintPageSettings;
  includeToc: boolean;
  includePageNumbers: boolean;
  outputExtension: ".pdf";
  outputProducedByCore: false;
  printApiAvailableInFrontend: false;
}

export interface PrintableDocument {
  html: string;
  documentTitle: string;
  presetId: string;
  sceneCount: number;
  callContract: SystemPrintCallContract;
}

export interface PdfPrintFlowOptions extends PrintHtmlOptions {
  documentTitle?: string;
}

/** 构造交给系统打印 API 的文档载荷；paperSize 固定 A4，front-end 不调用 window.print()。 */
export function buildPrintableDocument(
  manuscript: ExportManuscript,
  preset: FormatPreset,
  options: PdfPrintFlowOptions = {},
): PrintableDocument {
  const resolved: ExportOptions = resolveExportOptions({
    ...options,
    format: "pdf-html",
    includePageNumbers: options.includePageNumbers ?? true,
    includeToc: options.includeToc ?? true,
    lineBreakStyle: options.lineBreakStyle ?? "strict",
  });
  const documentTitle = options.documentTitle ?? resolved.title;
  const html = exportPrintHtml(manuscript, {
    ...options,
    format: "pdf-html",
    documentTitle,
    pageSize: PRINT_PAPER_SIZE,
    includePageNumbers: resolved.includePageNumbers,
    includeToc: resolved.includeToc,
    lineBreakStyle: resolved.lineBreakStyle,
  });
  const sceneCount = flattenExportEntries(manuscript, resolved.chapterTitleTemplate).filter(
    (entry) => entry.level === "scene",
  ).length;

  const callContract: SystemPrintCallContract = {
    commandName: PRINT_COMMAND_NAME,
    deliveryMode: "system_print_save_as_pdf",
    htmlDocument: html,
    documentTitle,
    pageSettings: {
      paperSize: PRINT_PAPER_SIZE,
      marginMm: PRINT_MARGIN_MM,
      displayHeaderFooter: false,
      printBackground: false,
      prefersLowInk: options.lowInk ?? false,
    },
    includeToc: resolved.includeToc,
    includePageNumbers: resolved.includePageNumbers,
    outputExtension: ".pdf",
    outputProducedByCore: false,
    printApiAvailableInFrontend: false,
  };

  return {
    html,
    documentTitle,
    presetId: preset.presetId,
    sceneCount,
    callContract,
  };
}
