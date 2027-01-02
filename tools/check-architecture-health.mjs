#!/usr/bin/env node
// 架构健康度按行数与模块边界给出可追踪指标，不替代静态边界守卫。

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const defaultMaxLines = 800;
const scanRoots = ["src", "src-tauri/src"];
const sourceExtensions = new Set([".ts", ".tsx", ".rs"]);
const excludedDirectories = new Set(["node_modules", "target", "dist", "gen", ".git"]);

export function parseHealthArguments(argumentsList) {
  const options = {
    jsonOutput: false,
    maxLines: defaultMaxLines,
    errorMessage: null,
  };
  for (const argument of argumentsList) {
    if (argument === "--json") {
      options.jsonOutput = true;
      continue;
    }
    const maxLinesMatch = /^--max-lines=(\d+)$/.exec(argument);
    if (maxLinesMatch !== null) {
      const parsedMaxLines = Number(maxLinesMatch[1]);
      if (parsedMaxLines <= 0) {
        options.errorMessage = `--max-lines 须为正整数，当前为 "${argument}"。`;
        return options;
      }
      options.maxLines = parsedMaxLines;
      continue;
    }
    options.errorMessage = `无法识别的参数 "${argument}"。可用参数：--json、--max-lines=N。`;
    return options;
  }
  return options;
}

export function listHealthSourceFiles(rootDirectory = projectRoot) {
  const discovered = [];
  for (const relativeRoot of scanRoots) {
    const absoluteRoot = join(rootDirectory, relativeRoot);
    if (!existsSync(absoluteRoot)) {
      continue;
    }
    function visit(currentDirectory) {
      for (const entry of readdirSync(currentDirectory, { withFileTypes: true })) {
        const entryPath = join(currentDirectory, entry.name);
        if (entry.isDirectory()) {
          if (!excludedDirectories.has(entry.name)) {
            visit(entryPath);
          }
        } else if (entry.isFile() && sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf(".")))) {
          discovered.push(relative(rootDirectory, entryPath).split("\\").join("/"));
        }
      }
    }
    visit(absoluteRoot);
  }
  return discovered.sort();
}

const forbiddenCoreKeywords = [
  { keyword: "tauri", reason: "src/core 禁止 Tauri 依赖" },
  { keyword: "react", reason: "src/core 禁止 React 依赖" },
  { keyword: "fs", reason: "src/core 禁止文件系统访问" },
];

// 关键词按导入与常见命名空间用法判定，避免误伤 reactionUnderPressure 等合法领域标识符。
export function inspectCoreBoundary(lines) {
  const hits = [];
  const importPattern = /^\s*(?:import|export)\b.*?\bfrom\s*["']([^"']+)["']/;
  let insideBlockComment = false;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const trimmed = line.trim();
    if (trimmed.startsWith("/*") && !trimmed.includes("*/")) {
      insideBlockComment = true;
      continue;
    }
    if (insideBlockComment) {
      if (trimmed.includes("*/")) {
        insideBlockComment = false;
      }
      continue;
    }
    if (trimmed.length === 0 || trimmed.startsWith("//")) {
      continue;
    }
    const importMatch = importPattern.exec(line);
    const hasPlatformImport = importMatch !== null
      && /^(?:tauri|@tauri-apps|react|react-dom|node:fs|fs)(?:\/|$)/.test(importMatch[1]);
    const hasReactNamespace = /\bReact\.[A-Za-z_$]/.test(line);
    if (hasPlatformImport || hasReactNamespace) {
      hits.push({
        lineNumber: lineIndex + 1,
        text: line.trim(),
        reason: "src/core 禁止 Tauri / React / fs 依赖",
      });
    }
  }
  return hits;
}

function isFunctionOrComponentHeader(line, isTypeScript) {
  if (isTypeScript) {
    return /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+[^\s(]+\s*[(<]/.test(line)
      || /^\s*(?:export\s+)?const\s+[A-Z][^\s=]*\s*=\s*(?:async\s*)?\(/.test(line);
  }
  return /^\s*(?:pub(?:\([A-Za-z_]+\))?\s+)?(?:async\s+)?fn\s+[A-Za-z_][A-Za-z0-9_]*\s*[<(]/.test(line);
}

// 按大括号深度近似统计函数体行数；仅作长期维护趋势参考，不做完整语法解析。
export function findLargestBlock(filePath, content) {
  const lines = content.split(/\r?\n/);
  const isTypeScript = filePath.endsWith(".ts") || filePath.endsWith(".tsx");
  let best = null;
  let activeBlock = null;
  let braceDepth = 0;
  let pendingHeaderLine = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (activeBlock === null && pendingHeaderLine === null && isFunctionOrComponentHeader(line, isTypeScript)) {
      pendingHeaderLine = lineIndex + 1;
    }
    if (activeBlock === null && pendingHeaderLine !== null && line.includes("{")) {
      activeBlock = {
        headerLine: pendingHeaderLine,
        header: lines[pendingHeaderLine - 1].trim(),
      };
      braceDepth = 0;
      pendingHeaderLine = null;
    }
    if (activeBlock !== null) {
      for (const character of line) {
        if (character === "{") {
          braceDepth += 1;
        } else if (character === "}") {
          braceDepth -= 1;
        }
      }
      if (braceDepth <= 0) {
        const candidate = {
          filePath,
          startLine: activeBlock.headerLine,
          endLine: lineIndex + 1,
          approximateLines: lineIndex + 2 - activeBlock.headerLine,
          header: activeBlock.header,
        };
        if (best === null || candidate.approximateLines > best.approximateLines) {
          best = candidate;
        }
        activeBlock = null;
        braceDepth = 0;
      }
    }
  }
  return best;
}

export function inspectFeatureTiers(executionDocument) {
  const tiers = { complete: 0, partial: 0, missing: 0 };
  const phases = {};
  const seenFeatureIds = new Set();
  for (const line of executionDocument.split(/\r?\n/)) {
    const rowMatch = /^\|\s*(F\d+\.\d+)\s*\|[^|]*\|\s*([^|]+?)\s*\|\s*(✅|◐|✗)\s*\|/.exec(line);
    if (rowMatch === null || seenFeatureIds.has(rowMatch[1])) {
      continue;
    }
    seenFeatureIds.add(rowMatch[1]);
    const phase = rowMatch[2];
    if (!Object.hasOwn(phases, phase)) {
      phases[phase] = { complete: 0, partial: 0, missing: 0 };
    }
    const tierKey = rowMatch[3] === "✅" ? "complete" : rowMatch[3] === "◐" ? "partial" : "missing";
    tiers[tierKey] += 1;
    phases[phase][tierKey] += 1;
  }
  return { total: seenFeatureIds.size, tiers, phases };
}

export function collectArchitectureHealth(rootDirectory = projectRoot) {
  const fileMetrics = [];
  const coreBoundaryHits = [];
  let largestBlock = null;
  for (const filePath of listHealthSourceFiles(rootDirectory)) {
    const content = readFileSync(join(rootDirectory, filePath), "utf8");
    const lines = content.split(/\r?\n/);
    const lineCount = lines.length;
    fileMetrics.push({ filePath, lineCount });
    if (filePath.startsWith("src/core/")) {
      for (const hit of inspectCoreBoundary(lines)) {
        coreBoundaryHits.push({ filePath, ...hit });
      }
    }
    const candidateBlock = findLargestBlock(filePath, content);
    if (candidateBlock !== null && (largestBlock === null || candidateBlock.approximateLines > largestBlock.approximateLines)) {
      largestBlock = candidateBlock;
    }
  }
  const executionDocumentPath = join(rootDirectory, "Docs", "EXECUTION.md");
  const featureTiers = existsSync(executionDocumentPath)
    ? inspectFeatureTiers(readFileSync(executionDocumentPath, "utf8"))
    : null;
  fileMetrics.sort((left, right) => right.lineCount - left.lineCount || left.filePath.localeCompare(right.filePath));
  return { fileMetrics, coreBoundaryHits, largestBlock, featureTiers };
}

export function buildHealthReport(rootDirectory = projectRoot, maxLines = defaultMaxLines) {
  const collected = collectArchitectureHealth(rootDirectory);
  const overThresholdFiles = collected.fileMetrics.filter((item) => item.lineCount > maxLines);
  const totalLines = collected.fileMetrics.reduce((sum, item) => sum + item.lineCount, 0);
  const moduleSummary = {
    coreFiles: collected.fileMetrics.filter((item) => item.filePath.startsWith("src/core/")).length,
    featureFiles: collected.fileMetrics.filter((item) => item.filePath.startsWith("src/features/")).length,
    platformFiles: collected.fileMetrics.filter((item) => item.filePath.startsWith("src/platform/")).length,
    rustFiles: collected.fileMetrics.filter((item) => item.filePath.startsWith("src-tauri/src/")).length,
    coreBoundaryClean: collected.coreBoundaryHits.length === 0,
  };
  return {
    maxLines,
    totalFiles: collected.fileMetrics.length,
    totalLines,
    overThresholdFiles,
    largestBlock: collected.largestBlock,
    coreBoundaryHits: collected.coreBoundaryHits,
    moduleSummary,
    featureTiers: collected.featureTiers,
    fileMetrics: collected.fileMetrics,
    passed: overThresholdFiles.length === 0 && collected.coreBoundaryHits.length === 0,
    forbiddenCoreKeywords,
  };
}

export function formatHealthReport(report) {
  const lines = [
    "=== XiOpus 架构健康度 ===",
    `扫描文件：${report.totalFiles} · 总行数：${report.totalLines} · 阈值：${report.maxLines} 行`,
    `模块摘要：src/core ${report.moduleSummary.coreFiles} · src/features ${report.moduleSummary.featureFiles} · src/platform ${report.moduleSummary.platformFiles} · src-tauri/src ${report.moduleSummary.rustFiles}`,
    `src/core 边界：${report.moduleSummary.coreBoundaryClean ? "无 tauri/react/fs 命中" : `发现 ${report.coreBoundaryHits.length} 处命中`}`,
  ];
  if (report.featureTiers !== null) {
    const { total, tiers, phases } = report.featureTiers;
    lines.push(`功能档位统计（Docs/EXECUTION.md）：共 ${total} 条 · ✅ ${tiers.complete} · ◐ ${tiers.partial} · ✗ ${tiers.missing}`);
    for (const [phase, counts] of Object.entries(phases).sort(([left], [right]) => left.localeCompare(right))) {
      lines.push(`  ${phase}：✅ ${counts.complete} · ◐ ${counts.partial} · ✗ ${counts.missing}`);
    }
  }
  if (report.largestBlock !== null) {
    lines.push(
      `最大函数/组件近似行数：${report.largestBlock.approximateLines} 行（${report.largestBlock.filePath}:${report.largestBlock.startLine}-${report.largestBlock.endLine}）`,
    );
  }
  lines.push(`超过 ${report.maxLines} 行的文件（${report.overThresholdFiles.length} 个）：`);
  if (report.overThresholdFiles.length === 0) {
    lines.push("  无");
  } else {
    for (const item of report.overThresholdFiles) {
      lines.push(`  ${item.filePath}: ${item.lineCount} 行`);
    }
  }
  for (const hit of report.coreBoundaryHits) {
    lines.push(`  边界命中 ${hit.filePath}:${hit.lineNumber} — ${hit.reason}`);
  }
  lines.push(`结论：${report.passed ? "通过" : "未通过"}`);
  return lines.join("\n");
}

function main() {
  const options = parseHealthArguments(process.argv.slice(2));
  if (options.errorMessage !== null) {
    console.error(`错误：${options.errorMessage}`);
    process.exitCode = 1;
    return;
  }
  const report = buildHealthReport(projectRoot, options.maxLines);
  if (options.jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatHealthReport(report));
  }
  if (!report.passed) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
