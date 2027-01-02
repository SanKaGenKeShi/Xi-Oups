import assert from "node:assert/strict";
import test from "node:test";

import { checkCoreFileContent, checkFeatureFileContent, checkRustFileContent } from "./check-boundary.mjs";

function createCollector() {
  const violations = [];
  return {
    violations,
    add(filePath, lineNumber, text, rule) {
      violations.push({ filePath, lineNumber, text: text.trim(), rule });
    },
  };
}

const baselineDefinitions = [
  ["src-tauri/src/commands/ai.rs", "neutralize_role_markers"],
  ["src-tauri/src/commands/ai.rs", "generate_prompt_boundary"],
  ["src-tauri/src/commands/ai.rs", "wrap_prompt_for_transport"],
  ["src-tauri/src/commands/ai.rs", "task_slot_parameters"],
  ["src-tauri/src/commands/ai.rs", "select_model_for_provider"],
  ["src-tauri/src/provider_runtime.rs", "task_slot_parameters"],
  ["src-tauri/src/provider_runtime.rs", "select_model_for_provider"],
];

test("既有 7 处 Rust 侧重复领域函数不阻断，同文件新增重复函数与注释不计入", () => {
  const linesByFile = new Map();
  for (const [filePath, functionName] of baselineDefinitions) {
    const lines = linesByFile.get(filePath) ?? [];
    lines.push(`pub(crate) fn ${functionName}(input: &str) {}`);
    lines.push(`// fn ${functionName}(input: &str) {}`);
    lines.push(`    let result = ${functionName}(input);`);
    linesByFile.set(filePath, lines);
  }
  for (const [filePath, lines] of linesByFile) {
    const collector = createCollector();
    checkRustFileContent(filePath, lines, collector);
    assert.deepEqual(collector.violations, [], `${filePath} 基线函数不应阻断`);
    lines.push(`fn neutralize_role_markers(input: &str) {}`);
    checkRustFileContent(filePath, lines, collector);
    assert.equal(collector.violations.length, 1, `${filePath} 新增重复函数应被拦截`);
    assert.equal(collector.violations[0].lineNumber, lines.length);
    assert.match(collector.violations[0].rule, /neutralize_role_markers/);
  }
});

test("未登记基线的 Rust 文件定义重复领域函数立即阻断", () => {
  const collector = createCollector();
  checkRustFileContent("src-tauri/src/new_domain.rs", [
    "pub fn evaluateEffectiveState(input: &str) {}",
    "fn generate_prompt_boundary() -> String {",
    "let result = evaluateEffectiveState(input);",
  ], collector);
  assert.equal(collector.violations.length, 2);
  assert.equal(collector.violations[0].lineNumber, 1);
  assert.equal(collector.violations[1].lineNumber, 2);
});

test("src/core 新增 tauri/react/fs/SQLite 调用被拦截，存量白名单不误伤", () => {
  const collector = createCollector();
  checkCoreFileContent("src/core/manuscript/scene.ts", [
    'import { invoke } from "@tauri-apps/api/core";',
    "readFileSync('night.md', 'utf8');",
    "connection.prepare('SELECT 1');",
    "React.useState();",
    "const reactionUnderPressure = '停顿三息';",
  ], collector);
  assert.equal(collector.violations.length, 4);
  assert.equal(collector.violations[0].lineNumber, 1);
  assert.equal(collector.violations[1].lineNumber, 2);
  assert.equal(collector.violations[2].lineNumber, 3);
  assert.equal(collector.violations[3].lineNumber, 4);

  const baselineCollector = createCollector();
  checkCoreFileContent("src/features/app-shell/app-shell.test.ts", [
    "import { readFileSync } from 'node:fs';",
    "readFileSync('AppShell.tsx', 'utf8');",
  ], baselineCollector);
  assert.equal(baselineCollector.violations.length, 2);
  assert.equal(baselineCollector.violations[0].lineNumber, 1);
  assert.equal(baselineCollector.violations[1].lineNumber, 2);
});

test("src/features 新增直接 SQL、凭据库、fs 与 invoke 被拦截，基线测试文件不阻断", () => {
  const collector = createCollector();
  checkFeatureFileContent("src/features/editor/EditorPanel.tsx", [
    "const text = readFileSync('scene.md', 'utf8');",
    "connection.execute('DELETE FROM scenes');",
    "SELECT * FROM scenes;",
    "getPassword('anthropic');",
    "await invoke('read_scene');",
  ], collector);
  assert.equal(collector.violations.length, 6);
  assert.deepEqual(collector.violations.map((violation) => violation.lineNumber), [1, 2, 2, 3, 4, 5]);
  assert.match(collector.violations[0].rule, /文件系统/);
  assert.match(collector.violations[1].rule, /SQL/);
  assert.match(collector.violations[3].rule, /SQL/);
  assert.match(collector.violations[4].rule, /凭据库/);
  assert.match(collector.violations[5].rule, /invoke/);

  const baselineCollector = createCollector();
  checkFeatureFileContent("src/features/theme/design-tokens.test.ts", [
    'import { readFileSync } from "node:fs";',
    'readFileSync("theme.css", "utf8");',
  ], baselineCollector);
  assert.equal(baselineCollector.violations.length, 0);
});
