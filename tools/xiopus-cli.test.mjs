import assert from "node:assert/strict";
import test from "node:test";

import {
  checkBannedDependencyEntry,
  checkBannedManifestContent,
  checkCoreFileContent,
  checkFeatureFileContent,
  checkRustFileContent,
  checkTemporalCommentLines,
  checkUtf8Buffer,
  checkVagueVariableDeclarations,
  collectBannedSourceReferences,
  findStagedProtectedPaths,
  formatViolation,
  parseSemverVersion,
} from "./check-boundary.mjs";
import {
  formatHelp,
  inspectCargoDependencies,
  inspectDebugBinary,
  inspectDocumentation,
  inspectNpmDependencies,
  inspectProjectStructure,
  parseArguments,
  runE2ESuite,
} from "./xiopus-cli.mjs";

function createCollector() {
  const violations = [];
  return {
    violations,
    add(filePath, lineNumber, text, rule) {
      violations.push({ filePath, lineNumber, text: text.trim(), rule });
    },
  };
}

test("参数解析：无参数与 help 命令", () => {
  assert.deepEqual(parseArguments([]), { commandName: "help", errorMessage: null });
  assert.deepEqual(parseArguments(["help"]), { commandName: "help", errorMessage: null });
});

test("参数解析：六个业务子命令均被识别", () => {
  for (const commandName of ["check", "audit", "test", "e2e", "s0", "doctor"]) {
    assert.deepEqual(parseArguments([commandName]), { commandName, errorMessage: null });
  }
});

test("参数解析：未知子命令给出清晰中文错误与可用列表", () => {
  const result = parseArguments(["build"]);
  assert.equal(result.commandName, null);
  assert.match(result.errorMessage, /未知子命令 "build"/);
  assert.match(result.errorMessage, /check/);
  assert.match(result.errorMessage, /doctor/);
});

test("参数解析：含中文路径的额外参数给出清晰错误且不误判为命令", () => {
  const result = parseArguments(["doctor", "第一卷/第三章·夜雨.md"]);
  assert.equal(result.commandName, null);
  assert.match(result.errorMessage, /不接受额外参数/);
  assert.match(result.errorMessage, /第一卷\/第三章·夜雨\.md/);
});

test("帮助文本列出全部子命令且说明 2 路并行约束", () => {
  const helpText = formatHelp();
  for (const commandName of ["check", "audit", "test", "e2e", "s0", "doctor", "help"]) {
    assert.match(helpText, new RegExp(`\\b${commandName}\\b`));
  }
  assert.match(helpText, /限 2 路并行/);
});

test("文档检查：四份 Docs 文档齐备", () => {
  const result = inspectDocumentation();
  assert.equal(result.missing.length, 0);
  assert.equal(result.present.length, 4);
  assert.ok(result.present.includes("Docs/EXECUTION.md"));
});

test("项目结构纯函数返回相对路径清单且不泄漏绝对路径", () => {
  const report = inspectProjectStructure();
  assert.equal(report.packageManifestErrorMessage, null);
  assert.ok(Array.isArray(report.missingDirectories));
  assert.ok(Array.isArray(report.missingFiles));
  assert.equal(report.missingFiles.some((filePath) => filePath.includes("..")), false);
  assert.ok(report.missingFiles.every((filePath) => !filePath.startsWith("C:")));
  assert.ok(report.missingDirectories.every((directoryPath) => !directoryPath.startsWith("C:")));
});

test("边界纯函数：src/core 导入违规报出中文路径与行号，且不误伤领域词", () => {
  const collector = createCollector();
  const filePath = "src/core/第一卷/角色卡.ts";
  checkCoreFileContent(filePath, [
    'import { invoke } from "@tauri-apps/api/core";',
    'import { readFileSync } from "node:fs";',
    "const reactionUnderPressure = '停顿三息';",
  ], collector);
  assert.equal(collector.violations.length, 2);
  assert.equal(collector.violations[0].lineNumber, 1);
  assert.match(collector.violations[0].rule, /@tauri-apps\/api\/core/);
  assert.equal(collector.violations[1].lineNumber, 2);
  assert.match(collector.violations[1].rule, /node:fs/);
  assert.match(formatViolation(collector.violations[0]), /src\/core\/第一卷\/角色卡\.ts:1/);
});

test("边界纯函数：src/core 多行 import 与动态加载被拦截", () => {
  const collector = createCollector();
  checkCoreFileContent("src/core/manuscript/scene.ts", [
    "import {",
    '  readFileSync,',
    '} from "fs";',
    'const plugin = await import("sqlite");',
  ], collector);
  assert.equal(collector.violations.length, 2);
  assert.equal(collector.violations[0].lineNumber, 1);
  assert.equal(collector.violations[1].lineNumber, 4);
});

test("边界纯函数：src/features 直连 invoke 与密钥模块被拦截", () => {
  const collector = createCollector();
  checkFeatureFileContent("src/features/编辑器/场景.ts", [
    'import { invoke } from "@tauri-apps/api/core";',
    "await invoke('read_scene');",
    'import { getPassword } from "keyring";',
  ], collector);
  assert.equal(collector.violations.length, 3);
  assert.ok(collector.violations.some((violation) => /@tauri-apps\/api\/core/.test(violation.rule) && /必须经 src\/platform\//.test(violation.rule)));
  assert.ok(collector.violations.some((violation) => /禁止直接调用 invoke/.test(violation.rule)));
  const keyringViolation = collector.violations.find((violation) => /keyring/.test(violation.rule));
  assert.equal(keyringViolation.lineNumber, 3);
});

test("边界纯函数：Rust 侧仅定义重复领域函数算违规、调用不算", () => {
  const collector = createCollector();
  checkRustFileContent("src-tauri/src/state.rs", [
    "pub fn evaluateEffectiveState(input: &str) {}",
    "fn classifyScreenplayLine(line: &str) {}",
    "let result = evaluateEffectiveState(input);",
  ], collector);
  assert.equal(collector.violations.length, 2);
  assert.equal(collector.violations[0].lineNumber, 1);
  assert.equal(collector.violations[1].lineNumber, 2);
});

test("边界纯函数：暂存区保护路径检查兼容 Windows 反斜杠", () => {
  const staged = "Docs\\ARCHITECTURE.md\nCLAUDE.md\nsrc/core/manuscript/line-classifier.ts\nAGENTS.md\nDocs/CONTEXT.md";
  assert.deepEqual(findStagedProtectedPaths(staged), [
    "Docs/ARCHITECTURE.md",
    "CLAUDE.md",
    "AGENTS.md",
    "Docs/CONTEXT.md",
  ]);
});

test("边界纯函数：模糊单变量声明在中文路径中给出精确行号", () => {
  const collector = createCollector();
  checkVagueVariableDeclarations("src/core/第一卷/计算.ts", [
    "const 场景名 = '夜雨';",
    "let e = new Error('失败');",
    "const cm = 3;",
  ], collector);
  assert.equal(collector.violations.length, 2);
  assert.equal(collector.violations[0].lineNumber, 2);
  assert.match(collector.violations[0].rule, /"e"/);
  assert.equal(collector.violations[1].lineNumber, 3);
  assert.match(collector.violations[1].rule, /"cm"/);
});

test("UTF-8 检查：合法中文与 GBK 字节判定准确并给出行号", () => {
  assert.equal(checkUtf8Buffer("src/core/第一卷/夜雨.ts", Buffer.from("const 场景名 = '夜雨';\n", "utf8")), null);
  const violation = checkUtf8Buffer("src/core/第一卷/夜雨.ts", Buffer.from([0x2f, 0x2f, 0x20, 0xd3, 0xf0, 0xd1, 0xcf, 0x0a]));
  assert.notEqual(violation, null);
  assert.equal(violation.lineNumber, 1);
  assert.match(violation.rule, /UTF-8/);
  assert.equal(violation.category, "encoding");
});

test("注释时间性表述：扫描行注释与块注释并给出精确行号", () => {
  const collector = createCollector();
  checkTemporalCommentLines("src/core/第一卷/角色卡.ts", [
    "// 以后可能要扩展关系图",
    "const 场景名 = '夜雨'; // 当前只写场景",
    "/* 新增时记得同步预设",
    "   曾经在这里处理编码 */",
    "// 注释只陈述当前约束与因果",
  ], collector);
  assert.equal(collector.violations.length, 3);
  assert.deepEqual(collector.violations.map((item) => item.lineNumber), [1, 3, 4]);
  assert.match(collector.violations[0].rule, /以后可能要/);
  assert.match(formatViolation(collector.violations[0]), /src\/core\/第一卷\/角色卡\.ts:1/);
});

test("注释时间性表述：字符串字面量与守卫词表本身不误报", () => {
  const collector = createCollector();
  checkTemporalCommentLines("src-tauri/src/ai.rs", [
    'let payload = r#"{"content":"以前写错的文本","reasoning_content":"曾经"}"#;',
    "// 字面量含 // 但仍属代码行",
  ], collector);
  assert.equal(collector.violations.length, 0);
});

test("审计依赖纯函数：Cargo 与 npm 清单解析出全部依赖段", () => {
  const cargo = inspectCargoDependencies();
  assert.equal(cargo.error, null);
  assert.ok(cargo.sections.some((section) => section.sectionName === "dependencies" && section.entries.some((entry) => entry.name === "rusqlite")));
  assert.ok(cargo.sections.some((section) => section.sectionName === "build-dependencies" && section.entries.some((entry) => entry.name === "tauri-build")));
  const npm = inspectNpmDependencies();
  assert.equal(npm.error, null);
  assert.ok(npm.sections.some((section) => section.sectionName === "dependencies" && section.entries.some((entry) => entry.name === "zod")));
  assert.ok(npm.sections.some((section) => section.sectionName === "devDependencies" && section.entries.some((entry) => entry.name === "vitest")));
});

test("E2E 前置检查：调试版二进制路径指向 wdio.conf.ts 所用文件", () => {
  const debugBinary = inspectDebugBinary();
  assert.match(debugBinary.binaryPath.replaceAll("\\", "/"), /src-tauri\/target\/debug\/xiopus\.exe$/);
  assert.equal(typeof debugBinary.exists, "boolean");
});

test("E2E 子命令：二进制缺失时给出清晰中文构建提示", () => {
  if (inspectDebugBinary().exists) {
    return;
  }
  const originalError = console.error;
  const messages = [];
  console.error = (message) => { messages.push(String(message)); };
  let passed;
  try {
    passed = runE2ESuite();
  } finally {
    console.error = originalError;
  }
  assert.equal(passed, false);
  assert.ok(messages.some((message) => message.includes("请先运行 npm run tauri build -- --debug 再执行 E2E")));
});

test("禁用依赖：Cargo.toml 中 stronghold/refinery 等报文件行号与版本", () => {
  const violations = checkBannedManifestContent("src-tauri/Cargo.toml", [
    "[dependencies]",
    'tauri-plugin-stronghold = "0.1"',
    'refinery = { version = "0.10", features = ["rusqlite"] }',
    'tauri-plugin-store = "2"',
    'pdf-lib = "1"',
  ].join("\n"));
  assert.equal(violations.length, 4);
  assert.deepEqual(violations.map((item) => item.lineNumber), [2, 3, 4, 5]);
  assert.ok(violations.some((item) => item.rule.includes("tauri-plugin-stronghold")));
  assert.match(formatViolation(violations[0]), /src-tauri\/Cargo\.toml:2/);
});

test("禁用依赖：npm 低版本 @codemirror/view 与 diff 报具体版本并接受合规版本", () => {
  const violations = checkBannedManifestContent("package.json", JSON.stringify({
    dependencies: {
      "@codemirror/view": "^6.39.9",
      diff: "^8.0.2",
      "pdf-lib": "^1.17.1",
    },
  }, null, 2));
  assert.equal(violations.length, 3);
  assert.ok(violations.some((item) => item.lineNumber > 0 && item.rule.includes("@codemirror/view") && item.text.includes("6.39.9") && item.rule.includes("6.39.10")));
  assert.ok(violations.some((item) => item.lineNumber > 0 && item.rule.includes("diff") && item.text.includes("8.0.2") && item.rule.includes("8.0.3")));
  assert.ok(violations.some((item) => item.lineNumber > 0 && item.rule.includes("pdf-lib")));

  const cleanCollector = createCollector();
  checkBannedDependencyEntry("package.json", 1, "@codemirror/view", "^6.44.5", cleanCollector);
  checkBannedDependencyEntry("package.json", 2, "diff", "^8.0.4", cleanCollector);
  assert.equal(cleanCollector.violations.length, 0);
  assert.deepEqual(parseSemverVersion("^6.44.5"), [6, 44, 5]);
  assert.deepEqual(parseSemverVersion("~8.0.3"), [8, 0, 3]);
});

test("禁用依赖：源码引用禁用模块名报中文路径与行号", () => {
  const collector = createCollector();
  collectBannedSourceReferences("src/core/第一卷/导出.ts", [
    "const 场景名 = '夜雨';",
    'import { PDFDocument } from "pdf-lib";',
  ], collector);
  assert.equal(collector.violations.length, 1);
  assert.equal(collector.violations[0].lineNumber, 2);
  assert.match(formatViolation(collector.violations[0]), /src\/core\/第一卷\/导出\.ts:2/);
});
