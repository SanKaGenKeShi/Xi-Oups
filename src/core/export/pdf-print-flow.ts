import type { FormatPreset } from "../manuscript";
import { buildDocumentLayoutPlan } from "./document-layout";
import { exportPrintHtml, type PrintHtmlOptions } from "./print-html-exporter";
import {
  resolveExportOptions,
  type AppendixSections,
  type ExportManuscript,
  type ExportOptions,
  type PageNumberPosition,
  type TocDepth,
} from "./export-options";
import { flattenExportEntries } from "./export-manuscript";

export const PRINT_PAPER_SIZE = "A4" as const;
export const PRINT_MARGIN_MM = { top: 22, right: 18, bottom: 22, left: 18 } as const;
export const PRINT_COMMAND_NAME = "print_html_to_pdf" as const;

/** 只产出文档载荷与调用约定，不生成 PDF 二进制或 .pdf 文件字节。 */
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
  platformCommandName: "print_printable_html";
  htmlDocument: string;
  documentTitle: string;
  pageSettings: PrintPageSettings;
  includeToc: boolean;
  includePageNumbers: boolean;
  pageNumberPosition: PageNumberPosition;
  tocDepth: TocDepth;
  appendixSections: AppendixSections;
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
  const layout = buildDocumentLayoutPlan(manuscript, options);
  const html = exportPrintHtml(manuscript, {
    ...options,
    format: "pdf-html",
    documentTitle,
    pageSize: PRINT_PAPER_SIZE,
    includePageNumbers: resolved.includePageNumbers,
    includeToc: resolved.includeToc,
    lineBreakStyle: resolved.lineBreakStyle,
    typography: layout.typography,
  });
  const sceneCount = flattenExportEntries(manuscript, resolved.chapterTitleTemplate).filter(
    (entry) => entry.level === "scene",
  ).length;

  const callContract: SystemPrintCallContract = {
    commandName: PRINT_COMMAND_NAME,
    deliveryMode: "system_print_save_as_pdf",
    platformCommandName: "print_printable_html",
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
    pageNumberPosition: layout.typography.pageNumberPosition,
    tocDepth: layout.typography.tocDepth,
    appendixSections: layout.typography.appendixSections,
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
