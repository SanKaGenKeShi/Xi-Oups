import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildHealthReport,
  findLargestBlock,
  formatHealthReport,
  inspectCoreBoundary,
  inspectFeatureTiers,
  listHealthSourceFiles,
  parseHealthArguments,
} from "./check-architecture-health.mjs";

function createFixtureRoot() {
  const rootDirectory = mkdtempSync(join(tmpdir(), "xiopus-health-"));
  return {
    rootDirectory,
    addFile(relativePath, content) {
      const absolutePath = join(rootDirectory, relativePath);
      mkdirSync(join(absolutePath, ".."), { recursive: true });
      writeFileSync(absolutePath, content, "utf8");
    },
    cleanup() {
      rmSync(rootDirectory, { recursive: true, force: true });
    },
  };
}

test("参数解析：默认阈值 800，支持 --json 与 --max-lines=N", () => {
  assert.deepEqual(parseHealthArguments([]), {
    jsonOutput: false,
    maxLines: 800,
    errorMessage: null,
  });
  assert.deepEqual(parseHealthArguments(["--json", "--max-lines=1200"]), {
    jsonOutput: true,
    maxLines: 1200,
    errorMessage: null,
  });
});

test("参数解析：非法参数与非法阈值给出清晰中文错误", () => {
  assert.match(parseHealthArguments(["--verbose"]).errorMessage, /无法识别的参数/);
  assert.match(parseHealthArguments(["--max-lines=0"]).errorMessage, /须为正整数/);
  assert.match(parseHealthArguments(["--max-lines=abc"]).errorMessage, /无法识别的参数/);
});

test("src/core 边界摘要按导入判定，不误伤合法领域标识符", () => {
  const hits = inspectCoreBoundary([
    "// 禁止 tauri/react/fs 的说明注释",
    "const reactionUnderPressure = '停顿三息';",
    'import { readFileSync } from "node:fs";',
    'import { invoke } from "@tauri-apps/api/core";',
  ]);
  assert.equal(hits.length, 2);
  assert.deepEqual(hits.map((item) => item.lineNumber), [3, 4]);
});

test("最大函数近似行数：超过阈值时文件清单与退出判定均报告", () => {
  const fixture = createFixtureRoot();
  try {
    const oversizedLines = ["export function 场景计算() {", ...Array.from({ length: 12 }, () => "  return 1;"), "}"];
    fixture.addFile("src/core/第一卷/夜雨.ts", oversizedLines.join("\n"));
    fixture.addFile("src-tauri/src/small.rs", ["fn read_scene() {", "    let 场景 = 1;", "}"].join("\n"));
    assert.deepEqual(listHealthSourceFiles(fixture.rootDirectory), [
      "src-tauri/src/small.rs",
      "src/core/第一卷/夜雨.ts",
    ]);

    const report = buildHealthReport(fixture.rootDirectory, 10);
    assert.equal(report.totalFiles, 2);
    assert.equal(report.overThresholdFiles.length, 1);
    assert.equal(report.overThresholdFiles[0].filePath, "src/core/第一卷/夜雨.ts");
    assert.equal(report.passed, false);
    assert.ok(report.largestBlock.approximateLines >= 10);
    assert.equal(report.moduleSummary.coreFiles, 1);
    assert.equal(report.moduleSummary.rustFiles, 1);

    const relaxed = buildHealthReport(fixture.rootDirectory, 20);
    assert.equal(relaxed.passed, true);
    assert.match(formatHealthReport(report), /src\/core\/第一卷\/夜雨\.ts/);
  } finally {
    fixture.cleanup();
  }
});

test("最大函数近似行数：取同一文件中最长的函数而非最后一个", () => {
  const content = [
    "export function longFunction() {",
    ...Array.from({ length: 8 }, () => "  const line = 1;"),
    "}",
    "export function shortFunction() {",
    "  return 0;",
    "}",
  ].join("\n");
  const block = findLargestBlock("src/core/example.ts", content);
  assert.equal(block.header, "export function longFunction() {");
  assert.equal(block.startLine, 1);
  assert.ok(block.approximateLines >= 8);
});

test("src/core 边界命中时报告不通过", () => {
  const fixture = createFixtureRoot();
  try {
    fixture.addFile("src/core/bad.ts", 'import { useState } from "react";\n');
    const report = buildHealthReport(fixture.rootDirectory, 800);
    assert.equal(report.passed, false);
    assert.equal(report.moduleSummary.coreBoundaryClean, false);
    assert.equal(report.coreBoundaryHits[0].lineNumber, 1);
  } finally {
    fixture.cleanup();
  }
});

test("功能档位统计按 F 编号去重并计入文本报告与 JSON 报告", () => {
  const fixture = createFixtureRoot();
  try {
    fixture.addFile("Docs/EXECUTION.md", [
      "| 编号 | 功能 | 分期 | 档位 |",
      "|---|---|---|---|",
      "| F1.1 | 作品管理 | P0 | ✅ |",
      "| F1.1 | 重复行 | P0 | ✗ |",
      "| F2.1 | 角色卡 | P1 | ◐ |",
      "| F3.1 | 导出 | P2 | ✗ |",
      "| 高 | F1.1 | ✅ 已闭合 | 非功能行 |",
    ].join("\n"));
    const report = buildHealthReport(fixture.rootDirectory, 800);
    assert.deepEqual(report.featureTiers, {
      total: 3,
      tiers: { complete: 1, partial: 1, missing: 1 },
      phases: {
        P0: { complete: 1, partial: 0, missing: 0 },
        P1: { complete: 0, partial: 1, missing: 0 },
        P2: { complete: 0, partial: 0, missing: 1 },
      },
    });
    assert.match(formatHealthReport(report), /功能档位统计（Docs\/EXECUTION\.md）：共 3 条 · ✅ 1 · ◐ 1 · ✗ 1/);
  } finally {
    fixture.cleanup();
  }
});

test("docs 文档缺失时功能档位统计为空", () => {
  assert.deepEqual(inspectFeatureTiers("没有功能表的文本"), {
    total: 0,
    tiers: { complete: 0, partial: 0, missing: 0 },
    phases: {},
  });
});
