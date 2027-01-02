import assert from "node:assert/strict";
import test from "node:test";

import { checkRustFileContent } from "./check-boundary.mjs";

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
