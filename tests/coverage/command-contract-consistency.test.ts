import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMMAND_ARGS_SCHEMAS,
  PLATFORM_COMMAND_NAMES,
  type PlatformCommandName,
} from "../../src/platform/commands";

const projectRoot = resolve(import.meta.dirname, "../..");
const commandsSourcePath = resolve(projectRoot, "src/platform/commands.ts");
const rustLibSourcePath = resolve(projectRoot, "src-tauri/src/lib.rs");

interface RustCommandDefinition {
  readonly commandName: string;
  readonly parameterNames: readonly string[];
  readonly argumentCase: "camelCase" | "snake_case";
  readonly definitionLineNumber: number;
  readonly registeredInHandler: boolean;
}

interface FieldMismatch {
  readonly commandName: string;
  readonly side: "contract_only" | "rust_only";
  readonly fieldName: string;
  readonly definitionLineNumber: number;
}

function collectContractCommandNames(sourceText: string): PlatformCommandName[] {
  const arrayStartIndex = sourceText.indexOf("export const PLATFORM_COMMAND_NAMES");
  expect(arrayStartIndex).toBeGreaterThanOrEqual(0);
  const arrayEndIndex = sourceText.indexOf("];", arrayStartIndex);
  expect(arrayEndIndex).toBeGreaterThan(arrayStartIndex);

  const declaredNames = [...sourceText.slice(arrayStartIndex, arrayEndIndex).matchAll(/'([a-z][a-z0-9_]*)'/g)]
    .map((match) => match[1]);
  expect(new Set(declaredNames).size).toBe(declaredNames.length);
  expect([...declaredNames].sort()).toEqual([...PLATFORM_COMMAND_NAMES].sort());
  return declaredNames as PlatformCommandName[];
}

function collectRegisteredHandlerNames(sourceText: string): string[] {
  const handlerStartIndex = sourceText.indexOf("tauri::generate_handler![");
  expect(handlerStartIndex).toBeGreaterThanOrEqual(0);
  const handlerEndIndex = sourceText.indexOf("]", handlerStartIndex);
  expect(handlerEndIndex).toBeGreaterThan(handlerStartIndex);
  return [...sourceText.slice(handlerStartIndex, handlerEndIndex).matchAll(/\b([a-z][a-z0-9_]*)(?:::[a-z][a-z0-9_]*)*\b/g)]
    .map((match) => match[1]);
}

function collectRustCommandDefinitions(sourceText: string): RustCommandDefinition[] {
  const lines = sourceText.split(/\r?\n/);
  const registeredNames = new Set(collectRegisteredHandlerNames(sourceText));
  const definitions: RustCommandDefinition[] = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const attributeMatch = lines[lineIndex].match(/^\s*#\[tauri::command(?:\(([^)]*)\))?\]\s*$/);
    if (attributeMatch === null) {
      continue;
    }
    // tauri-macros 的 rename_all 选项只接受 camelCase 与 snake_case；
    // 结构体上的 #[serde(rename_all = ...)] 只影响 JSON 字段，不改变命令入参折算。
    const attributeOptions = attributeMatch[1] ?? "";
    const caseOptionMatch = /\brename_all\s*=\s*"([A-Za-z_-]+)"/.exec(attributeOptions);
    const argumentCase =
      caseOptionMatch !== null && ["camelCase", "snake_case"].includes(caseOptionMatch[1])
        ? (caseOptionMatch[1] as "camelCase" | "snake_case")
        : "camelCase";
    let signatureLineIndex = lineIndex + 1;
    while (
      signatureLineIndex < lines.length &&
      /^\s*(?:\/\/|#\[|\s*$)/.test(lines[signatureLineIndex])
    ) {
      signatureLineIndex += 1;
    }
    const signatureMatch = lines[signatureLineIndex]?.match(
      /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([a-z][a-z0-9_]*)\s*\(/,
    );
    expect(signatureMatch, `第 ${lineIndex + 1} 行的 #[tauri::command] 后未找到命令函数签名`).not.toBeNull();
    if (signatureMatch === null) continue;

    const commandName = signatureMatch[1];
    let parameterText = lines[signatureLineIndex].slice(signatureMatch[0].length);
    let closingParenthesisIndex = parameterText.indexOf(")");
    while (closingParenthesisIndex === -1 && signatureLineIndex + 1 < lines.length) {
      signatureLineIndex += 1;
      parameterText += ` ${lines[signatureLineIndex]}`;
      closingParenthesisIndex = parameterText.indexOf(")");
    }
    const parameterSection = parameterText.slice(0, closingParenthesisIndex);
    // 限定行首或逗号后的参数名，避免把 `crate::module::Type` 的路径段当成参数。
    const parameterNames = [...parameterSection.matchAll(/(?:^|,)\s*([a-z][a-z0-9_]*)\s*:/g)]
      .map((match) => match[1])
      .filter((name) => name !== "app_handle" && name !== "state" && name !== "commands" && name !== "window" && name !== "std");

    definitions.push({
      commandName,
      parameterNames,
      argumentCase,
      definitionLineNumber: signatureLineIndex + 1,
      registeredInHandler: registeredNames.has(commandName),
    });
  }
  return definitions;
}

function toCamelCase(snakeCaseName: string): string {
  return snakeCaseName.replace(/_([a-z0-9])/g, (_, lowerLetter: string) => lowerLetter.toUpperCase());
}

function exposedRustFieldNames(rustDefinition: RustCommandDefinition): string[] {
  return rustDefinition.argumentCase === "camelCase"
    ? rustDefinition.parameterNames.map(toCamelCase)
    : [...rustDefinition.parameterNames];
}

function compareArgumentFields(
  commandName: PlatformCommandName,
  rustDefinition: RustCommandDefinition,
): FieldMismatch[] {
  const argsSchema = COMMAND_ARGS_SCHEMAS[commandName];
  const contractFieldNames = Object.keys(argsSchema.shape);
  const rustFieldNames = exposedRustFieldNames(rustDefinition);
  const mismatches: FieldMismatch[] = [];

  for (const fieldName of contractFieldNames) {
    if (!rustFieldNames.includes(fieldName)) {
      mismatches.push({
        commandName,
        side: "contract_only",
        fieldName,
        definitionLineNumber: rustDefinition.definitionLineNumber,
      });
    }
  }
  for (const fieldName of rustFieldNames) {
    if (!contractFieldNames.includes(fieldName)) {
      mismatches.push({
        commandName,
        side: "rust_only",
        fieldName,
        definitionLineNumber: rustDefinition.definitionLineNumber,
      });
    }
  }
  return mismatches;
}

function formatMismatchList(mismatches: readonly FieldMismatch[]): string {
  return mismatches
    .map((item) => {
      const direction = item.side === "contract_only" ? "契约有而 Rust 缺" : "Rust 有而契约缺";
      return `  - ${item.commandName} 字段 ${item.fieldName}（${direction}，src-tauri/src/lib.rs:${item.definitionLineNumber}）`;
    })
    .join("\n");
}

const commandsSource = readFileSync(commandsSourcePath, "utf8");
const rustLibSource = readFileSync(rustLibSourcePath, "utf8");
const contractCommandNames = collectContractCommandNames(commandsSource);
const rustDefinitions = collectRustCommandDefinitions(rustLibSource);
const wiredDefinitions = rustDefinitions.filter((definition) => definition.registeredInHandler);
const wiredCommandNames = new Set(wiredDefinitions.map((definition) => definition.commandName));

const wiredList = contractCommandNames.filter((commandName) => wiredCommandNames.has(commandName));
const pendingList = contractCommandNames.filter((commandName) => !wiredCommandNames.has(commandName));

describe("IPC 契约与 Rust 命令注册一致性", () => {
  it("列出已接线与契约先行待接线命令，且 Rust 声明的命令必须在 generate_handler 中注册", () => {
    const handlerOnlyNames = [...wiredCommandNames].filter(
      (name) => !contractCommandNames.includes(name as PlatformCommandName),
    );
    const unregisteredDefinitions = rustDefinitions
      .filter((definition) => !definition.registeredInHandler)
      .map((definition) => definition.commandName);

    expect(handlerOnlyNames, "generate_handler 中存在契约未声明的命令").toEqual([]);
    expect(unregisteredDefinitions, "#[tauri::command] 函数未加入 generate_handler").toEqual([]);
    expect(
      wiredList.length + pendingList.length,
      "所有契约命令必须归入已接线或待接线清单",
    ).toBe(contractCommandNames.length);

    console.info(
      `IPC 已接线（${wiredList.length}）：\n${wiredList.map((name) => `  - ${name}`).join("\n")}\n` +
      `IPC 契约先行待接线（${pendingList.length}，有意不收敛，仅报告）：\n${pendingList.map((name) => `  - ${name}`).join("\n")}`,
    );
    expect(Array.isArray(pendingList)).toBe(true);
    expect(wiredList.length).toBeGreaterThan(0);
  });

  it("已接线命令的 TS 入参字段名与 Rust 命令参数名完全一致", () => {
    const mismatches: FieldMismatch[] = [];
    for (const definition of wiredDefinitions) {
      if (!contractCommandNames.includes(definition.commandName as PlatformCommandName)) {
        continue;
      }
      mismatches.push(
        ...compareArgumentFields(definition.commandName as PlatformCommandName, definition),
      );
    }

    expect(
      mismatches,
      `已接线命令入参字段名冲突清单：\n${formatMismatchList(mismatches) || "  （无）"}`,
    ).toEqual([]);
  });
});
