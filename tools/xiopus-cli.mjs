#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { formatViolation, runBoundaryChecks } from "./check-boundary.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

const commandDescriptions = {
  check: "运行边界守卫（等价于 node tools/check-boundary.mjs）",
  audit: "检查禁用依赖与版本下限，并汇总边界守卫、UTF-8、注释与 cargo/npm 依赖清单",
  test: "依次运行 Vitest、cargo test -j 2 与前端构建，限 2 路并行",
  e2e: "检查调试版二进制后执行 npm run test:e2e 并汇总结果",
  s0: "打印 S0 验收清单路径与当前环境探测结果",
  doctor: "检查项目目录结构与关键配置文件是否齐备",
  help: "显示可用子命令",
};

export function parseArguments(argumentsList) {
  if (argumentsList.length === 0) {
    return { commandName: "help", errorMessage: null };
  }
  const commandName = argumentsList[0];
  if (!Object.hasOwn(commandDescriptions, commandName)) {
    const allowedNames = Object.keys(commandDescriptions).join("、");
    return {
      commandName: null,
      errorMessage: `未知子命令 "${commandName}"。可用子命令：${allowedNames}。运行 node tools/xiopus-cli.mjs help 查看说明。`,
    };
  }
  if (argumentsList.length > 1) {
    return {
      commandName: null,
      errorMessage: `子命令 "${commandName}" 不接受额外参数：${argumentsList.slice(1).join(" ")}。`,
    };
  }
  return { commandName, errorMessage: null };
}

export function formatHelp() {
  const lines = ["XiOpus 开发期命令行工具", "", "用法：node tools/xiopus-cli.mjs <子命令>", ""];
  for (const [commandName, description] of Object.entries(commandDescriptions)) {
    lines.push(`  ${commandName.padEnd(8)} ${description}`);
  }
  return lines.join("\n");
}

function runCommand(executable, argumentsList, label) {
  console.log(`\n[${label}] ${executable} ${argumentsList.join(" ")}`);
  const result = spawnSync(executable, argumentsList, {
    cwd: projectRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) {
    console.error(`[${label}] 启动失败：${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`[${label}] 失败（退出码 ${result.status}）。`);
    return false;
  }
  console.log(`[${label}] 通过。`);
  return true;
}

function reportBoundaryViolations(violations) {
  const grouped = new Map();
  for (const violation of violations) {
    const category = violation.rule.includes("UTF-8")
      ? "UTF-8 编码"
      : violation.rule.includes("时间性表述")
        ? "注释时间性表述"
        : violation.rule.includes("禁用依赖")
          ? "禁用依赖与版本下限"
          : "分层与命名边界";
    if (!grouped.has(category)) {
      grouped.set(category, []);
    }
    grouped.get(category).push(violation);
  }
  for (const [category, items] of grouped.entries()) {
    console.error(`  ${category}：${items.length} 处`);
    for (const item of items) {
      console.error(`    ${formatViolation(item)}`);
    }
  }
  return grouped;
}

export function runCheck() {
  const violations = runBoundaryChecks();
  if (violations.length > 0) {
    console.error(`边界守卫未通过，发现 ${violations.length} 处违规：`);
    reportBoundaryViolations(violations);
    return false;
  }
  console.log("边界守卫通过：UTF-8 编码、注释时间性表述、src/core、src/features、src-tauri/src、暂存区、命名规范与禁用依赖均无违规。");
  return true;
}

export function inspectCargoDependencies() {
  const manifestPath = join(projectRoot, "src-tauri", "Cargo.toml");
  if (!existsSync(manifestPath)) {
    return { manifestPath, sections: [], error: "src-tauri/Cargo.toml 不存在" };
  }
  const sections = [];
  let currentSection = null;
  for (const line of readFileSync(manifestPath, "utf8").split(/\r?\n/)) {
    const sectionMatch = /^\[([^\]]+)\]$/.exec(line.trim());
    if (sectionMatch !== null) {
      currentSection = sectionMatch[1];
      if (currentSection === "dependencies" || currentSection === "build-dependencies" || currentSection === "dev-dependencies") {
        sections.push({ sectionName: currentSection, entries: [] });
      }
      continue;
    }
    const dependencySection = sections.at(-1);
    if (dependencySection === undefined || currentSection !== dependencySection.sectionName) {
      continue;
    }
    const entryMatch = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line.trim());
    if (entryMatch !== null) {
      dependencySection.entries.push({ name: entryMatch[1], specification: entryMatch[2].trim() });
    }
  }
  return { manifestPath, sections, error: null };
}

export function inspectNpmDependencies() {
  const manifestPath = join(projectRoot, "package.json");
  if (!existsSync(manifestPath)) {
    return { manifestPath, sections: [], error: "package.json 不存在" };
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const sections = ["dependencies", "devDependencies"]
      .filter((key) => Object.hasOwn(manifest, key))
      .map((key) => ({
        sectionName: key,
        entries: Object.entries(manifest[key]).map(([name, specification]) => ({ name, specification })),
      }));
    return { manifestPath, sections, error: null };
  } catch (error) {
    return { manifestPath, sections: [], error: `package.json 解析失败：${error.message}` };
  }
}

export function runAudit() {
  let violations;
  try {
    violations = runBoundaryChecks();
  } catch (error) {
    console.error(`审计失败：${error.message}`);
    return false;
  }
  console.log("=== XiOpus 边界与依赖审计 ===");
  const encodingCount = violations.filter((item) => item.rule.includes("UTF-8")).length;
  const commentCount = violations.filter((item) => item.rule.includes("时间性表述")).length;
  const dependencyCount = violations.filter((item) => item.rule.includes("禁用依赖") || item.rule.includes("版本")).length;
  const boundaryCount = violations.length - encodingCount - commentCount - dependencyCount;
  console.log("边界守卫汇总：");
  console.log(`  UTF-8 编码违规：${encodingCount}`);
  console.log(`  注释时间性表述违规：${commentCount}`);
  console.log(`  禁用依赖与版本下限违规：${dependencyCount}`);
  console.log(`  其他分层与命名违规：${boundaryCount}`);
  if (violations.length > 0) {
    reportBoundaryViolations(violations);
  }

  const cargoManifest = inspectCargoDependencies();
  console.log(`\nCargo 依赖清单：${cargoManifest.manifestPath}`);
  if (cargoManifest.error !== null) {
    console.error(`  ${cargoManifest.error}`);
  } else {
    for (const section of cargoManifest.sections) {
      console.log(`  [${section.sectionName}] ${section.entries.length} 项`);
      for (const entry of section.entries) {
        console.log(`    ${entry.name} = ${entry.specification}`);
      }
    }
  }

  const npmManifest = inspectNpmDependencies();
  console.log(`\nnpm 依赖清单：${npmManifest.manifestPath}`);
  if (npmManifest.error !== null) {
    console.error(`  ${npmManifest.error}`);
  } else {
    for (const section of npmManifest.sections) {
      console.log(`  ${section.sectionName}：${section.entries.length} 项`);
      for (const entry of section.entries) {
        console.log(`    ${entry.name}: ${entry.specification}`);
      }
    }
  }
  return violations.length === 0 && cargoManifest.error === null && npmManifest.error === null;
}

export function runTestSuite() {
  const steps = [
    { label: "单元测试", executable: "npx", argumentsList: ["vitest", "run"] },
    { label: "Rust 测试", executable: "cargo", argumentsList: ["test", "-j", "2", "--manifest-path", "src-tauri/Cargo.toml"] },
    { label: "前端构建", executable: "npm", argumentsList: ["run", "build"] },
  ];
  const results = [];
  for (const step of steps) {
    results.push({ label: step.label, passed: runCommand(step.executable, step.argumentsList, step.label) });
  }
  console.log("\n=== 门禁汇总 ===");
  for (const result of results) {
    console.log(`  ${result.passed ? "通过" : "失败"}  ${result.label}`);
  }
  return results.every((result) => result.passed);
}

export function inspectDebugBinary() {
  const binaryPath = join(projectRoot, "src-tauri", "target", "debug", "xiopus.exe");
  return { binaryPath, exists: existsSync(binaryPath) };
}

export function runE2ESuite() {
  const debugBinary = inspectDebugBinary();
  if (!debugBinary.exists) {
    console.error("错误：未找到调试版二进制 src-tauri/target/debug/xiopus.exe。请先运行 npm run tauri build -- --debug 再执行 E2E");
    return false;
  }
  const passed = runCommand("npm", ["run", "test:e2e"], "E2E 测试");
  console.log(`\n=== E2E 汇总 ===\n  ${passed ? "通过" : "失败"}  npm run test:e2e`);
  return passed;
}

function probeVersion(executable, versionArguments) {
  const commandLine = [executable, ...versionArguments].join(" ");
  try {
    const output = execFileSync(commandLine, {
      cwd: projectRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
      windowsHide: true,
    });
    return output.split(/\r?\n/).find((line) => line.trim().length > 0)?.trim() ?? "已安装（无版本输出）";
  } catch (error) {
    return `未就绪（${error.message.split("\n")[0]}）`;
  }
}

function detectWebView2Runtime() {
  const candidates = process.platform === "win32"
    ? [
        join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Microsoft", "EdgeWebView", "Application"),
        join(process.env.ProgramFiles ?? "C:\\Program Files", "Microsoft", "EdgeWebView", "Application"),
      ]
    : [];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const versions = readdirSync(candidate).filter((entry) => /^\d+\.\d+\.\d+\.\d+$/.test(entry));
      return `存在：${candidate}${versions.length > 0 ? `（已见版本 ${versions.join("、")}）` : ""}`;
    }
  }
  return process.platform === "win32" ? "未检测到 WebView2 Runtime 目录" : "非 Windows 平台，跳过 WebView2 Runtime 目录检测";
}

const requiredDocumentation = ["GOAL.md", "ARCHITECTURE.md", "EXECUTION.md", "CONTEXT.md"];

export function inspectDocumentation() {
  const missing = [];
  const present = [];
  for (const fileName of requiredDocumentation) {
    const filePath = join(projectRoot, "Docs", fileName);
    if (existsSync(filePath)) {
      present.push(`Docs/${fileName}`);
    } else {
      missing.push(`Docs/${fileName}`);
    }
  }
  return { present, missing };
}

export function printS0Checklist() {
  const checklistPath = join(projectRoot, "tests", "s0-checklist.md");
  const documentation = inspectDocumentation();
  const lines = [
    "S0 验收清单与当前环境探测",
    "",
    `验收清单：${checklistPath}${existsSync(checklistPath) ? "" : "（文件缺失）"}`,
    `验证脚手架：${join(projectRoot, "tests", "fixtures", "chinese-manuscript.ts")}`,
    "",
    "环境探测：",
    `  Node.js：${probeVersion("node", ["--version"])}`,
    `  npm：${probeVersion("npm", ["--version"])}`,
    `  Cargo：${probeVersion("cargo", ["--version"])}`,
    `  WebView2 Runtime：${detectWebView2Runtime()}`,
    `  Docs 文档：${documentation.present.length}/${requiredDocumentation.length} 齐备`,
  ];
  if (documentation.missing.length > 0) {
    lines.push(`  缺失文档：${documentation.missing.join("、")}`);
  }
  lines.push("", "说明：中文 IME 6 组矩阵与 FTS5 两字中文检索须真机实测，环境版本探测不替代实测结论。");
  console.log(lines.join("\n"));
  return true;
}

const requiredDirectories = [
  "Docs",
  "presets/formats",
  "src/core",
  "src/platform",
  "src/features",
  "src-tauri/src",
  "tests",
  "tools",
];

const requiredFiles = [
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "vitest.config.ts",
  "index.html",
  ".gitignore",
  "CLAUDE.md",
  "Docs/GOAL.md",
  "Docs/ARCHITECTURE.md",
  "Docs/EXECUTION.md",
  "Docs/CONTEXT.md",
  "src-tauri/Cargo.toml",
  "src-tauri/tauri.conf.json",
  "src-tauri/capabilities/default.json",
  "src/platform/tauri.ts",
  "tests/s0-checklist.md",
];

export function inspectProjectStructure() {
  const missingDirectories = requiredDirectories.filter((directory) => !existsSync(join(projectRoot, directory)));
  const missingFiles = requiredFiles.filter((file) => !existsSync(join(projectRoot, file)));
  let packageManifestErrorMessage = null;
  const manifestPath = join(projectRoot, "package.json");
  if (existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (manifest.name !== "xiopus") {
        packageManifestErrorMessage = `package.json 的 name 应为 "xiopus"，当前为 "${manifest.name}"`;
      }
    } catch (error) {
      packageManifestErrorMessage = `package.json 解析失败：${error.message}`;
    }
  }
  return { missingDirectories, missingFiles, packageManifestErrorMessage };
}

export function printDoctorReport() {
  const report = inspectProjectStructure();
  console.log("XiOpus 项目结构检查");
  console.log(`  项目根目录：${projectRoot}`);
  console.log(`  必需目录：${requiredDirectories.length - report.missingDirectories.length}/${requiredDirectories.length} 齐备`);
  console.log(`  必需文件：${requiredFiles.length - report.missingFiles.length}/${requiredFiles.length} 齐备`);
  if (report.packageManifestErrorMessage !== null) {
    console.error(`  配置文件异常：${report.packageManifestErrorMessage}`);
  }
  if (report.missingDirectories.length > 0) {
    console.error(`  缺失目录：${report.missingDirectories.join("、")}`);
  }
  if (report.missingFiles.length > 0) {
    console.error(`  缺失文件：${report.missingFiles.join("、")}`);
  }
  const healthy = report.missingDirectories.length === 0
    && report.missingFiles.length === 0
    && report.packageManifestErrorMessage === null;
  console.log(healthy ? "项目结构检查通过。" : "项目结构检查未通过，请补齐上述条目。");
  return healthy;
}

function main() {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed.errorMessage !== null) {
    console.error(`错误：${parsed.errorMessage}`);
    process.exitCode = 1;
    return;
  }
  let passed;
  switch (parsed.commandName) {
    case "check":
      passed = runCheck();
      break;
    case "audit":
      passed = runAudit();
      break;
    case "test":
      passed = runTestSuite();
      break;
    case "e2e":
      passed = runE2ESuite();
      break;
    case "s0":
      passed = printS0Checklist();
      break;
    case "doctor":
      passed = printDoctorReport();
      break;
    default:
      console.log(formatHelp());
      passed = true;
      break;
  }
  if (!passed) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
