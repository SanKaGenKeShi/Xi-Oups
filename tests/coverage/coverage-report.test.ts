import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = resolve(import.meta.dirname, "../..");
const coreRoot = join(projectRoot, "src", "core");

const coreForbiddenModulePatterns: readonly RegExp[] = [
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

const reactNamespacePattern = /\bReact\.[A-Za-z_$]/;
const commentOrBlankPattern = /^\s*(?:\/\/|\/\*|\*|$)/;

interface DomainCoverage {
  readonly domainName: string;
  readonly testFileNames: string[];
}

interface PlatformViolation {
  readonly relativeFilePath: string;
  readonly lineNumber: number;
  readonly importedModule: string;
  readonly sourceLine: string;
}

function listCoreTsFilePaths(currentDirectory: string): string[] {
  const filePaths: string[] = [];
  for (const entry of readdirSync(currentDirectory, { withFileTypes: true })) {
    const entryPath = join(currentDirectory, entry.name);
    if (entry.isDirectory()) {
      filePaths.push(...listCoreTsFilePaths(entryPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      filePaths.push(entryPath);
    }
  }
  return filePaths.sort();
}

function listDomainNames(): string[] {
  return readdirSync(coreRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && statSync(join(coreRoot, entry.name)).isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function listSharedCoverageTestPaths(): string[] {
  const coverageDirectory = resolve(projectRoot, "tests", "coverage");
  return readdirSync(coverageDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".test.ts"))
    .map((entry) => resolve(coverageDirectory, entry.name));
}

function collectDomainCoverage(): DomainCoverage[] {
  const sharedTestPaths = listSharedCoverageTestPaths();
  return listDomainNames().map((domainName) => {
    const domainTestFileNames = listCoreTsFilePaths(join(coreRoot, domainName))
      .map((filePath) => filePath.slice(filePath.lastIndexOf("\\") + 1))
      .filter((fileName) => fileName.endsWith(".test.ts"));
    const domainImportPrefix = `../../src/core/${domainName}/`;
    const sharedTestFileNames = sharedTestPaths
      .filter((testPath) => readFileSync(testPath, "utf8").includes(domainImportPrefix))
      .map((testPath) => testPath.slice(testPath.lastIndexOf("\\") + 1));
    return {
      domainName,
      testFileNames: [...new Set([...domainTestFileNames, ...sharedTestFileNames])],
    };
  });
}

function collectModuleReferences(lines: readonly string[]): { lineNumber: number; moduleName: string; statementText: string }[] {
  const references: { lineNumber: number; moduleName: string; statementText: string }[] = [];
  let statementStartLine: number | null = null;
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

    if (
      /\bfrom\s*["'][^"']+["']/.test(statementText) ||
      /^import\s*["'][^"']+["']/.test(statementText.trim())
    ) {
      for (const match of statementText.matchAll(/\bfrom\s*["']([^"']+)["']/g)) {
        references.push({ lineNumber: statementStartLine, moduleName: match[1], statementText });
      }
      for (const match of statementText.matchAll(/^import\s*["']([^"']+)["']/g)) {
        references.push({ lineNumber: statementStartLine, moduleName: match[1], statementText });
      }
      statementStartLine = null;
      statementText = "";
    }
  }
  return references;
}

function collectPlatformViolations(): PlatformViolation[] {
  const violations: PlatformViolation[] = [];
  for (const filePath of listCoreTsFilePaths(coreRoot)) {
    const relativeFilePath = filePath.slice(projectRoot.length + 1).split("\\").join("/");
    const lines = readFileSync(filePath, "utf8").split(/\r?\n/);

    for (const reference of collectModuleReferences(lines)) {
      if (coreForbiddenModulePatterns.some((pattern) => pattern.test(reference.moduleName))) {
        violations.push({
          relativeFilePath,
          lineNumber: reference.lineNumber,
          importedModule: reference.moduleName,
          sourceLine: lines[reference.lineNumber - 1]?.trim() ?? "",
        });
      }
    }

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      if (commentOrBlankPattern.test(lines[lineIndex])) {
        continue;
      }
      const dynamicMatch = lines[lineIndex].match(/\b(?:require|import)\s*\(\s*["']([^"']+)["']\s*\)/);
      if (dynamicMatch && coreForbiddenModulePatterns.some((pattern) => pattern.test(dynamicMatch[1]))) {
        violations.push({
          relativeFilePath,
          lineNumber: lineIndex + 1,
          importedModule: dynamicMatch[1],
          sourceLine: lines[lineIndex].trim(),
        });
      }
      if (reactNamespacePattern.test(lines[lineIndex])) {
        violations.push({
          relativeFilePath,
          lineNumber: lineIndex + 1,
          importedModule: "React 命名空间",
          sourceLine: lines[lineIndex].trim(),
        });
      }
    }
  }
  return violations.sort(
    (left, right) =>
      left.relativeFilePath.localeCompare(right.relativeFilePath) ||
      left.lineNumber - right.lineNumber,
  );
}

describe("src/core 测试覆盖与平台边界静态检查", () => {
  it("每个领域目录至少有一个 .test.ts，输出缺失清单", () => {
    const coverage = collectDomainCoverage();
    const missingDomains = coverage
      .filter((domain) => domain.testFileNames.length === 0)
      .map((domain) => domain.domainName);

    expect(coverage.length).toBeGreaterThan(0);
    expect(
      missingDomains,
      `src/core 缺少单测的领域目录：\n${missingDomains.map((name) => `  - src/core/${name}/`).join("\n") || "  （无）"}`,
    ).toEqual([]);
  });

  it("src/core 内无平台依赖导入，输出违规清单", () => {
    const violations = collectPlatformViolations();
    expect(
      violations,
      `src/core 平台依赖违规清单：\n${violations
        .map((item) => `  - ${item.relativeFilePath}:${item.lineNumber} [${item.importedModule}] ${item.sourceLine}`)
        .join("\n") || "  （无）"}`,
    ).toEqual([]);
  });
});
