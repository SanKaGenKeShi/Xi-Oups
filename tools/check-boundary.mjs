#!/usr/bin/env node
// 静态边界守卫按导入与定义判定，避免误伤领域词（如 reactionUnderPressure 含 react）。


import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TextDecoder } from "node:util";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
const replacementDecoder = new TextDecoder("utf-8");

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".rs", ".json", ".css", ".html", ".toml", ".md"]);
const excludedDirectories = new Set(["node_modules", "target", "dist", "gen", ".git", ".vscode", ".cache", ".scratch"]);

export function listSourceFiles(relativeDirectory = ".") {
  const absoluteDirectory = join(projectRoot, relativeDirectory);
  if (!existsSync(absoluteDirectory)) {
    return [];
  }
  const discovered = [];
  function visit(currentDirectory) {
    const entries = readdirSync(currentDirectory, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        if (!excludedDirectories.has(entry.name)) {
          visit(entryPath);
        }
      } else if (entry.isFile() && sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf(".")))) {
        discovered.push(relative(projectRoot, entryPath).split("\\").join("/"));
      }
    }
  }
  visit(absoluteDirectory);
  return discovered.sort();
}
// 用致命解码器拦截 GBK 等非 UTF-8 字节；失败时用替换字符估算首个非法字节所在行。

export function checkUtf8Buffer(filePath, buffer) {
  try {
    utf8Decoder.decode(buffer);
    return null;
  } catch {
    const replacedText = replacementDecoder.decode(buffer);
    const replacementOffset = replacedText.indexOf("\uFFFD");
    const lineNumber = replacementOffset >= 0
      ? replacedText.slice(0, replacementOffset).split(/\r?\n/).length
      : 0;
    return {
      filePath,
      lineNumber,
      text: "文件含非法 UTF-8 字节（可能为 GBK 或其他非 UTF-8 编码）",
      rule: "所有源码文件必须为合法 UTF-8",
      category: "encoding",
    };
  }
}

function isCommentOrBlank(line) {
  const trimmed = line.trim();
  return trimmed.length === 0 || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*");
}
// 注释只陈述当前约束与因果；回溯或展望性措辞会造成文档与代码脱节。

const temporalCommentPhrases = [
  "以后\u53ef能要",
  "\u65b0\u589e时记得",
  "\u539f\u672c",
  "\u4ee5\u524d",
  "\u66fe\u7ecf",
  "\u672a\u6765\u53ef能",
  "\u5c06\u6765要",
  "\u539f\u5148",
];
// Rust 原始字符串字面量中的 // 不是注释起点，需先剔除字面量内容。

function stripStringLiterals(line) {
  let result = "";
  let quote = null;
  let rawHashes = 0;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quote === null) {
      if (character === '"') {
        const rawMatch = /^r(#+)"/.exec(line.slice(index));
        if (rawMatch !== null) {
          rawHashes = rawMatch[1].length;
          quote = "raw";
          result += " ".repeat(index + rawMatch[0].length);
          index += rawMatch[0].length - 1;
        } else {
          quote = '"';
          result += " ";
        }
      } else if (character === "'" && /'[a-zA-Z_][a-zA-Z0-9_]*'/.test(line.slice(index)) === false) {
        quote = "'";
        result += " ";
      } else {
        result += character;
      }
      continue;
    }
    if (quote === "raw") {
      if (character === '"' && line.slice(index + 1, index + 1 + rawHashes) === "#".repeat(rawHashes)) {
        result += " ".repeat(rawHashes + 1);
        index += rawHashes;
        quote = null;
      } else {
        result += character === "\n" ? "\n" : " ";
      }
      continue;
    }
    if (character === "\\") {
      result += "  ";
      index += 1;
      continue;
    }
    if (character === quote) {
      quote = null;
    }
    result += " ";
  }
  return result;
}

export function checkTemporalCommentLines(filePath, lines, collector) {
  let insideBlockComment = false;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const withoutStrings = stripStringLiterals(line);
    const trimmed = withoutStrings.trim();
    const isLineComment = trimmed.startsWith("//");
    const isBlockComment = insideBlockComment || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("*/");
    if (trimmed.includes("/*") && !trimmed.includes("*/")) {
      insideBlockComment = true;
    } else if (insideBlockComment && trimmed.includes("*/")) {
      insideBlockComment = false;
    }
    if (!isLineComment && !isBlockComment) {
      continue;
    }
    for (const phrase of temporalCommentPhrases) {
      if (withoutStrings.includes(phrase)) {
        collector.add(filePath, lineIndex + 1, line, `注释含时间性表述 "${phrase}"，只写当前约束与因果`);
      }
    }
  }
}

const coreForbiddenModules = [
  /^tauri($|\/)/,
  /^@tauri-apps($|\/)/,
  /^react($|\/)/,
  /^react-dom($|\/)/,
  /^(node:)?fs($|\/)/,
  /^(node:)?path($|\/)/,
  /^(node:)?child_process($|\/)/,
  /^rusqlite($|\/)/,
  /^sqlite($|\/)/,
  /^better-sqlite3($|\/)/,
  /^keyring($|\/)/,
];

const featureForbiddenModules = [
  /^@tauri-apps\/api\/core($|\/)/,
  /^@tauri-apps\/api\//,
  /^keyring($|\/)/,
  /^better-sqlite3($|\/)/,
  /^rusqlite($|\/)/,
  /^sqlite($|\/)/,
  /^(node:)?fs($|\/)/,
];
// 基线白名单按「文件::规则」登记存量命中，仅阻断新增违规；收敛后逐条删除。

const baselineBoundaryFindings = new Set([
  "src/features/app-shell/app-shell.test.ts::node-fs-import",
  "src/features/app-shell/app-shell.test.ts::feature-fs-call",
  "src/features/theme/design-tokens.test.ts::node-fs-import",
  "src/features/theme/design-tokens.test.ts::feature-fs-call",
  "src/features/visualization/level-label-mapping.test.ts::node-fs-import",
  "src/features/visualization/level-label-mapping.test.ts::feature-fs-call",
]);
// 多行 import 的模块名在结束行，按 import 语句起始行定位报告。

export function collectModuleReferences(lines) {
  const references = [];
  let statementStartLine = null;
  let statementText = "";
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (statementStartLine === null) {
      if (/^\s*(?:import|export)\b/.test(line)) {
        statementStartLine = lineIndex + 1;
        statementText = line;
        if (!/["']/.test(line) && !/\{/.test(line)) {
          statementStartLine = null;
          continue;
        }
      } else {
        continue;
      }
    } else {
      statementText += ` ${line}`;
    }
    if (/\bfrom\s*["'][^"']+["']/.test(statementText) || /^import\s*["'][^"']+["']/.test(statementText.trim())) {
      const fromPattern = /\bfrom\s*["']([^"']+)["']/g;
      const directPattern = /\bimport\s*["']([^"']+)["']/g;
      let match = fromPattern.exec(statementText);
      while (match !== null) {
        references.push({ lineNumber: statementStartLine, moduleName: match[1], line: lines[statementStartLine - 1] });
        match = fromPattern.exec(statementText);
      }
      match = directPattern.exec(statementText);
      while (match !== null) {
        references.push({ lineNumber: statementStartLine, moduleName: match[1], line: lines[statementStartLine - 1] });
        match = directPattern.exec(statementText);
      }
      statementStartLine = null;
      statementText = "";
    }
  }
  return references;
}

function createViolationCollector() {
  const violations = [];
  return {
    violations,
    add(filePath, lineNumber, text, rule) {
      violations.push({ filePath, lineNumber, text: text.trim(), rule });
    },
  };
}

function addBoundaryFinding(filePath, lineNumber, text, rule, findingKey, collector) {
  if (baselineBoundaryFindings.has(`${filePath}::${findingKey}`)) {
    return;
  }
  collector.add(filePath, lineNumber, text, rule);
}

export function checkCoreFileContent(filePath, lines, collector) {
  for (const reference of collectModuleReferences(lines)) {
    if (coreForbiddenModules.some((forbidden) => forbidden.test(reference.moduleName))) {
      addBoundaryFinding(
        filePath,
        reference.lineNumber,
        reference.line,
        `src/core 禁止平台依赖模块 "${reference.moduleName}"`,
        "core-forbidden-module",
        collector,
      );
    }
  }
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isCommentOrBlank(line)) {
      continue;
    }
    if (/\bReact\.[A-Za-z_$]/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/core 禁止 React 命名空间调用",
        "core-react-namespace",
        collector,
      );
    }
    if (/\b(?:require|import)\s*\(\s*["'](?:tauri|@tauri-apps\/|react|react-dom|fs|node:fs|rusqlite|sqlite|better-sqlite3|keyring)/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/core 禁止动态加载平台依赖模块",
        "core-dynamic-import",
        collector,
      );
    }
    if (/\b(?:readFileSync|writeFileSync|readdirSync|mkdirSync|existsSync|openSync|createReadStream|createWriteStream)\s*\(/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/core 禁止直接调用文件系统 API",
        "core-fs-call",
        collector,
      );
    }
    if (/\b(?:execute|prepare|query|queryRow)\s*\(/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/core 禁止直接调用 SQLite API",
        "core-sqlite-call",
        collector,
      );
    }
  }
}

export function checkFeatureFileContent(filePath, lines, collector) {
  for (const reference of collectModuleReferences(lines)) {
    if (featureForbiddenModules.some((forbidden) => forbidden.test(reference.moduleName))) {
      addBoundaryFinding(
        filePath,
        reference.lineNumber,
        reference.line,
        `src/features 禁止直接导入 "${reference.moduleName}"，必须经 src/platform/`,
        "node-fs-import",
        collector,
      );
    }
  }
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isCommentOrBlank(line)) {
      continue;
    }
    if (/\binvoke\s*\(/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/features 禁止直接调用 invoke()，必须经 src/platform/",
        "feature-direct-invoke",
        collector,
      );
    }
    if (/\b(?:readFileSync|writeFileSync|readdirSync|mkdirSync|existsSync|openSync|createReadStream|createWriteStream)\s*\(/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/features 禁止直接调用文件系统 API",
        "feature-fs-call",
        collector,
      );
    }
    if (/\b(?:execute|prepare|query|queryRow)\s*\(/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/features 禁止直接执行 SQL",
        "feature-sql-call",
        collector,
      );
    }
    if (/\b(?:getPassword|setPassword|deletePassword|findCredentials)\s*\(/.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/features 禁止接触系统凭据库",
        "feature-keyring-call",
        collector,
      );
    }
    if (/\b(?:SELECT\s+.+\bFROM|INSERT\s+INTO|UPDATE\s+.+\bSET|DELETE\s+FROM)\b/i.test(line)) {
      addBoundaryFinding(
        filePath,
        lineIndex + 1,
        line,
        "src/features 禁止内联 SQL 语句",
        "feature-sql-literal",
        collector,
      );
    }
  }
}
// Rust 主进程只提供存储与调度；领域求值若在 Rust 侧重复定义会产生双份语义。

const duplicatedDomainFunctions = [
  "evaluateEffectiveState",
  "classifyScreenplayLine",
  "task_slot_parameters",
  "select_model_for_provider",
  "neutralize_role_markers",
  "wrap_prompt_for_transport",
  "generate_prompt_boundary",
];

// 现存 7 处 Rust 侧重复规则由独立任务收敛；按文件与函数登记基线数量，超过基线即拦截。
const baselineDuplicatedDomainDefinitions = new Map([
  ["src-tauri/src/commands/ai.rs::neutralize_role_markers", 1],
  ["src-tauri/src/commands/ai.rs::generate_prompt_boundary", 1],
  ["src-tauri/src/commands/ai.rs::wrap_prompt_for_transport", 1],
  ["src-tauri/src/commands/ai.rs::task_slot_parameters", 1],
  ["src-tauri/src/commands/ai.rs::select_model_for_provider", 1],
  ["src-tauri/src/provider_runtime.rs::task_slot_parameters", 1],
  ["src-tauri/src/provider_runtime.rs::select_model_for_provider", 1],
]);

export function checkRustFileContent(filePath, lines, collector) {
  const definitionsByFunction = new Map();
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isCommentOrBlank(line)) {
      continue;
    }
    for (const functionName of duplicatedDomainFunctions) {
      if (new RegExp(`\\bfn\\s+${functionName}\\s*\\(`).test(line)) {
        const found = definitionsByFunction.get(functionName) ?? [];
        found.push({ lineNumber: lineIndex + 1, text: line });
        definitionsByFunction.set(functionName, found);
      }
    }
  }
  for (const [functionName, definitions] of definitionsByFunction) {
    const allowedCount = baselineDuplicatedDomainDefinitions.get(`${filePath}::${functionName}`) ?? 0;
    for (const definition of definitions.slice(allowedCount)) {
      collector.add(filePath, definition.lineNumber, definition.text, `src-tauri/src 禁止重复定义领域函数 ${functionName}`);
    }
  }
}

const protectedPaths = new Set(["Docs/", "CLAUDE.md", "AGENTS.md"]);

export function findStagedProtectedPaths(stagedOutput) {
  return stagedOutput.split(/\r?\n/).filter(Boolean).map((stagedPath) => stagedPath.split("\\").join("/"))
    .filter((normalizedPath) => protectedPaths.has(normalizedPath) || normalizedPath.startsWith("Docs/"));
}

const forbiddenVariableNames = new Set(["u", "e", "cm", "ctx", "tmp", "temp", "data", "util", "handler", "probe"]);

export function checkVagueVariableDeclarations(filePath, lines, collector) {
  const declarationPattern = /\b(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=;\n]+)?\s*=/g;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isCommentOrBlank(line)) {
      continue;
    }
    declarationPattern.lastIndex = 0;
    let match = declarationPattern.exec(line);
    while (match !== null) {
      const variableName = match[2];
      if (forbiddenVariableNames.has(variableName)) {
        collector.add(filePath, lineIndex + 1, line, `命名不规范：变量 "${variableName}" 语义模糊`);
      }
      match = declarationPattern.exec(line);
    }
  }
}

// 跨目录引用必须经目标领域目录的 index.ts；同层基元模块与循环依赖桥接需显式登记。
const allowedCoreDeepImportTargets = new Set([
  "ai/automation-rule",
  "automation/autonomy-policy",
  "character/address-context",
  "character/state-event-stream",
  "consistency/incremental-fact-validator",
  "context/context-snapshot",
]);

export function checkCoreDeepImportLines(filePath, lines, collector) {
  const deepImportPattern = /\bfrom\s*["']\.\.\/([a-z][a-z0-9-]*)\/([^"']+)["']/g;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isCommentOrBlank(line)) {
      continue;
    }
    deepImportPattern.lastIndex = 0;
    let match = deepImportPattern.exec(line);
    while (match !== null) {
      const targetDomain = match[1];
      const targetFile = match[2];
      const targetKey = `${targetDomain}/${targetFile}`;
      if (targetFile !== "index" && targetFile !== "index.ts" && !allowedCoreDeepImportTargets.has(targetKey)) {
        collector.add(filePath, lineIndex + 1, line, `src/core 禁止跨目录深层引用 "../${targetKey}"，须经 "../${targetDomain}"`);
      }
      match = deepImportPattern.exec(line);
    }
  }
}

export function formatViolation(violation) {
  const location = violation.lineNumber > 0
    ? `${violation.filePath}:${violation.lineNumber}`
    : violation.filePath;
  return `${location} — ${violation.rule}\n  ${violation.text}`;
}

// 禁用清单来自 CLAUDE.md §4.1 与 Docs/ARCHITECTURE.md §11；版本下限按 semver 主次版本比较。
const bannedDependencyNames = new Set([
  "stronghold",
  "tauri-plugin-stronghold",
  "tauri-plugin-store",
  "refinery",
  "pdf-lib",
]);

// 守卫与自身单测必须写出禁用包名，扫描源码引用时跳过这些文件，避免规则命中自身。
const boundaryGuardPath = fileURLToPath(import.meta.url);
const boundaryToolDirectory = resolve(projectRoot, "tools");

const minimumDependencyVersions = new Map([
  ["@codemirror/view", "6.39.10"],
  ["diff", "8.0.3"],
]);

export function parseSemverVersion(versionText) {
  const match = /^[\^~>=<v\s]*([0-9]+)\.([0-9]+)\.([0-9]+)/.exec(String(versionText).trim());
  if (match === null) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemverVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

export function collectBannedSourceReferences(filePath, lines, collector) {
  const bannedPattern = new RegExp(`\\b(?:${[...bannedDependencyNames].join("|")})\\b`, "g");
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (isCommentOrBlank(line)) {
      continue;
    }
    bannedPattern.lastIndex = 0;
    let match = bannedPattern.exec(line);
    while (match !== null) {
      collector.add(filePath, lineIndex + 1, line, `源码禁止引用禁用依赖 "${match[0]}"（CLAUDE.md §4.1、Docs/ARCHITECTURE.md §11）`);
      match = bannedPattern.exec(line);
    }
  }
}

export function checkBannedDependencyEntry(filePath, lineNumber, packageName, specification, collector) {
  const normalizedName = String(packageName).toLowerCase();
  if (bannedDependencyNames.has(normalizedName)) {
    collector.add(
      filePath,
      lineNumber,
      `${packageName} = ${specification}`,
      `禁用依赖 "${packageName}"（CLAUDE.md §4.1、Docs/ARCHITECTURE.md §11）`,
    );
    return;
  }
  if (!minimumDependencyVersions.has(normalizedName)) {
    return;
  }
  const requiredVersion = minimumDependencyVersions.get(normalizedName);
  const declaredVersion = parseSemverVersion(specification);
  if (declaredVersion === null) {
    collector.add(
      filePath,
      lineNumber,
      `${packageName}: ${specification}`,
      `依赖 "${packageName}" 版本 "${specification}" 无法解析，无法确认 ≥${requiredVersion}`,
    );
    return;
  }
  if (compareSemverVersions(declaredVersion, parseSemverVersion(requiredVersion)) < 0) {
    collector.add(
      filePath,
      lineNumber,
      `${packageName}: ${specification}`,
      `禁用依赖 "${packageName}" ${specification}，要求 ≥${requiredVersion}（CLAUDE.md §4.1、Docs/ARCHITECTURE.md §11）`,
    );
  }
}

export function checkBannedManifestContent(manifestFilePath, manifestText) {
  const collector = createViolationCollector();
  if (manifestFilePath.endsWith("Cargo.toml")) {
    let currentSection = null;
    for (let lineIndex = 0; lineIndex < manifestText.split(/\r?\n/).length; lineIndex += 1) {
      const line = manifestText.split(/\r?\n/)[lineIndex];
      const sectionMatch = /^\[([^\]]+)\]$/.exec(line.trim());
      if (sectionMatch !== null) {
        currentSection = sectionMatch[1];
        continue;
      }
      if (currentSection !== "dependencies" && currentSection !== "build-dependencies" && currentSection !== "dev-dependencies") {
        continue;
      }
      const entryMatch = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line.trim());
      if (entryMatch !== null) {
        checkBannedDependencyEntry(manifestFilePath, lineIndex + 1, entryMatch[1], entryMatch[2].trim(), collector);
      }
    }
    return collector.violations;
  }
  try {
    const manifest = JSON.parse(manifestText);
    for (const sectionName of ["dependencies", "devDependencies"]) {
      if (!Object.hasOwn(manifest, sectionName)) {
        continue;
      }
      const lines = manifestText.split(/\r?\n/);
      for (const [packageName, specification] of Object.entries(manifest[sectionName])) {
        const escapedName = packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const lineIndex = lines.findIndex((line) => new RegExp(`^\\s*"${escapedName}"\\s*:|^\\s*${escapedName}\\s*:`).test(line));
        checkBannedDependencyEntry(manifestFilePath, lineIndex + 1, packageName, specification, collector);
      }
    }
  } catch (error) {
    collector.add(manifestFilePath, 0, error.message, "清单文件解析失败");
  }
  return collector.violations;
}

export function collectAllBannedDependencyViolations() {
  const collector = createViolationCollector();
  for (const manifestPath of ["package.json", "src-tauri/Cargo.toml"]) {
    const absolutePath = join(projectRoot, manifestPath);
    if (!existsSync(absolutePath)) {
      continue;
    }
    for (const violation of checkBannedManifestContent(manifestPath, readFileSync(absolutePath, "utf8"))) {
      collector.violations.push(violation);
    }
  }
  for (const filePath of listSourceFiles()) {
    if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|rs|toml)$/.test(filePath)) {
      continue;
    }
    const absolutePath = resolve(projectRoot, filePath);
    if (
      absolutePath === boundaryGuardPath ||
      (absolutePath.startsWith(boundaryToolDirectory + "\\") && filePath.endsWith(".test.mjs"))
    ) {
      continue;
    }
    collectBannedSourceReferences(filePath, readFileSync(join(projectRoot, filePath), "utf8").split(/\r?\n/), collector);
  }
  return collector.violations;
}

export function runBoundaryChecks() {
  const collector = createViolationCollector();
  const sourceFilePaths = new Set(listSourceFiles());

  for (const filePath of sourceFilePaths) {
    const buffer = readFileSync(join(projectRoot, filePath));
    const encodingViolation = checkUtf8Buffer(filePath, buffer);
    if (encodingViolation !== null) {
      collector.violations.push(encodingViolation);
      continue;
    }
    const lines = buffer.toString("utf8").split(/\r?\n/);
    checkTemporalCommentLines(filePath, lines, collector);
    if (filePath.startsWith("src/core/")) {
      checkCoreFileContent(filePath, lines, collector);
      checkCoreDeepImportLines(filePath, lines, collector);
    }
    if (filePath.startsWith("src/features/")) {
      checkFeatureFileContent(filePath, lines, collector);
    }
    if (filePath.startsWith("src-tauri/src/") && filePath.endsWith(".rs")) {
      checkRustFileContent(filePath, lines, collector);
    }
    if ((filePath.startsWith("src/core/") || filePath.startsWith("src-tauri/src/")) && /\.(?:ts|tsx|js|jsx|mjs|cjs|rs)$/.test(filePath)) {
      checkVagueVariableDeclarations(filePath, lines, collector);
    }
  }

  let stagedOutput;
  try {
    stagedOutput = execFileSync("git", ["diff", "--cached", "--name-only"], {
      cwd: projectRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = typeof error.stderr === "string" ? error.stderr : "";
    throw new Error(`无法检查 git 暂存区（git diff --cached --name-only）：${stderr.trim() || error.message}`);
  }
  for (const stagedPath of findStagedProtectedPaths(stagedOutput)) {
    collector.add(stagedPath, 0, "已出现在 git 暂存区", "Docs/、CLAUDE.md、AGENTS.md 禁止加入暂存区");
  }
  for (const violation of collectAllBannedDependencyViolations()) {
    collector.violations.push(violation);
  }
  return collector.violations;
}

function main() {
  let foundViolations;
  try {
    foundViolations = runBoundaryChecks();
  } catch (error) {
    console.error(`边界守卫执行失败：${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (foundViolations.length > 0) {
    console.error(`边界守卫未通过，发现 ${foundViolations.length} 处违规：`);
    for (const violation of foundViolations) {
      console.error(`  ${formatViolation(violation)}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log("边界守卫通过：UTF-8 编码、注释时间性表述、src/core、src/features、src-tauri/src、暂存区、命名规范与禁用依赖均无违规。");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
