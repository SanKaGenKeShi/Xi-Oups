import { describe, expect, it } from "vitest";
import { z } from "zod";
import { inferProviderCapabilities } from "./provider-capabilities";
import {
  buildCommonSubsetJsonSchema,
  buildStructuredRepairPrompt,
  extractLenientJsonObject,
  pruneSchemaForProvider,
  UnsupportedSchemaError,
  validateStructuredOutput,
  validateStructuredOutputWithRepair,
  type CommonSubsetJsonSchema,
} from "./structured-output";

function collectKeywords(value: unknown, found: Set<string>): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectKeywords(entry, found);
    }
    return;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    found.add(key);
    collectKeywords(entry, found);
  }
}

const CardFactOutputSchema = z.object({
  characterName: z.string(),
  factType: z.enum(["identity", "anchored_state", "contradiction"]),
  narrativeAnchor: z.string(),
  factText: z.string(),
  alternatives: z.array(
    z.object({
      label: z.string(),
      weight: z.number(),
    }),
  ),
  note: z.string().nullable(),
  status: z.union([
    z.object({ kind: z.literal("confirmed"), source: z.string() }),
    z.object({ kind: z.literal("pending"), reviewer: z.string() }),
  ]),
});

describe("公共子集 JSON Schema", () => {
  it("不包含 oneOf/not/pattern/数值长度约束/$ref，且全字段 required", () => {
    const schema = buildCommonSubsetJsonSchema(CardFactOutputSchema);
    const keywords = new Set<string>();
    collectKeywords(schema, keywords);

    expect(keywords.has("oneOf")).toBe(false);
    expect(keywords.has("not")).toBe(false);
    expect(keywords.has("pattern")).toBe(false);
    expect(keywords.has("minLength")).toBe(false);
    expect(keywords.has("minItems")).toBe(false);
    expect(keywords.has("$ref")).toBe(false);
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(Object.keys(schema.properties as Record<string, unknown>));
    expect(schema).toHaveProperty("properties.status.anyOf");
    expect((schema.properties as Record<string, Record<string, unknown>>).characterName.minimum).toBeUndefined();
  });

  it("按服务商能力裁剪禁止关键字并保持根对象约束", () => {
    const schema = buildCommonSubsetJsonSchema(CardFactOutputSchema);
    const anthropicPruned = pruneSchemaForProvider(schema, inferProviderCapabilities("anthropic"));
    const ollamaPruned = pruneSchemaForProvider(schema, inferProviderCapabilities("ollama"));

    expect(anthropicPruned.additionalProperties).toBeUndefined();
    expect(ollamaPruned.additionalProperties).toBe(false);
    expect(ollamaPruned.required).toEqual(Object.keys(ollamaPruned.properties as Record<string, unknown>));
    expect(JSON.stringify(ollamaPruned)).not.toContain("anyOf");
  });

  it("剥离 pattern 与数值范围约束，并拒绝递归 schema", () => {
    const withConstraints = z.object({
      name: z.string().regex(/^[\p{Script=Han}]+$/u),
      score: z.number().int().min(1).max(5),
    });
    const schema = buildCommonSubsetJsonSchema(withConstraints);
    const properties = schema.properties as Record<string, Record<string, unknown>>;
    expect(properties.name.pattern).toBeUndefined();
    expect(properties.score.minimum).toBeUndefined();
    expect(properties.score.maximum).toBeUndefined();

    interface RecursiveNode {
      name: string;
      child?: RecursiveNode;
    }
    const recursiveSchema: z.ZodType<RecursiveNode> = z.lazy(() =>
      z.object({ name: z.string(), child: recursiveSchema.optional() }),
    );
    expect(() => buildCommonSubsetJsonSchema(recursiveSchema)).toThrow(UnsupportedSchemaError);
  });
});

describe("结构化输出校验", () => {
  it("2 字中文人名在 JSON Schema 与 Zod 往返校验中保持原样", () => {
    const schema = buildCommonSubsetJsonSchema(CardFactOutputSchema);
    expect(schema).toHaveProperty("properties.characterName.type", "string");

    const payload = {
      characterName: "沈砚",
      factType: "anchored_state",
      narrativeAnchor: "第三章·夜雨",
      factText: "沈砚在第三章左肩受伤",
      alternatives: [{ label: "沈研", weight: 0.4 }],
      note: null,
      status: { kind: "confirmed", source: "正文" },
    };
    const rawJsonText = JSON.stringify(payload);
    const result = validateStructuredOutput(rawJsonText, CardFactOutputSchema);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.characterName).toBe("沈砚");
      expect(result.data.factText).toContain("沈砚");
      expect(result.data.alternatives[0].label).toBe("沈研");
      expect(result.data.status.kind).toBe("confirmed");
    }
  });

  it("非法 JSON 与枚举错误都返回 Zod safeParse 失败结果", () => {
    expect(validateStructuredOutput("{not json", CardFactOutputSchema).success).toBe(false);

    const invalidPayload = {
      characterName: "沈砚",
      factType: "habit_generalization",
      narrativeAnchor: "第三章·夜雨",
      factText: "压力下会摔杯",
      alternatives: [],
      note: null,
      status: { kind: "pending", reviewer: "人工" },
    };
    const result = validateStructuredOutput(JSON.stringify(invalidPayload), CardFactOutputSchema);
    expect(result.success).toBe(false);
  });

  it("裁剪后的 schema 仍是普通对象，可直接交给主进程构造请求", () => {
    const schema: CommonSubsetJsonSchema = buildCommonSubsetJsonSchema(
      z.object({ characterName: z.string(), tags: z.array(z.string()) }),
    );
    const pruned = pruneSchemaForProvider(schema, inferProviderCapabilities("openai"));
    expect(pruned.properties).toHaveProperty("characterName");
    expect(pruned.required).toEqual(["characterName", "tags"]);
  });
});

describe("F8.8 结构化输出校验与修复接入", () => {
  const payload = {
    characterName: "沈砚",
    factType: "anchored_state",
    narrativeAnchor: "第三章·夜雨",
    factText: "沈砚在第三章左肩受伤",
    alternatives: [],
    note: null,
    status: { kind: "confirmed", source: "正文" },
  };

  it("从 Markdown 代码块或前后说明中宽松提取完整 JSON 并通过原 Zod 校验", () => {
    const wrapped = `模型 preamble\n\`\`\`json\n${JSON.stringify(payload)}\n\`\`\`\n尾注`;
    const extracted = extractLenientJsonObject(wrapped);
    expect(extracted).toBe(JSON.stringify(payload));

    const withBracesInString = `说明：${JSON.stringify(payload)} 结束`;
    expect(extractLenientJsonObject(withBracesInString)).toBe(JSON.stringify(payload));

    const result = validateStructuredOutputWithRepair(wrapped, CardFactOutputSchema);
    expect(result.parseResult.success).toBe(true);
    expect(result.extractedJsonText).toBe(JSON.stringify(payload));
    expect(result.repairPromptFields).toEqual([]);
  });

  it("校验失败时返回错误字段列表与修复提示，且不把未通过校验的内容当结果", () => {
    const broken = {
      ...payload,
      factType: "habit_generalization",
      narrativeAnchor: "第三章·夜雨",
      factText: "压力下会摔杯",
    };
    const result = validateStructuredOutputWithRepair(
      `前言\n${JSON.stringify(broken)}\n尾注`,
      CardFactOutputSchema,
    );
    expect(result.parseResult.success).toBe(false);
    expect(result.repairPromptFields).toContain("factType");
    expect(result.extractedJsonText).toBe(JSON.stringify(broken));

    const repairPrompt = buildStructuredRepairPrompt(
      "请输出角色增量事实 JSON",
      result.extractedJsonText ?? "",
      result.repairPromptFields,
    );
    expect(repairPrompt).toContain("请输出角色增量事实 JSON");
    expect(repairPrompt).toContain("factType");
    expect(repairPrompt).toContain("沈砚");
  });

  it("完全无 JSON 时返回严格解析失败与空修复字段", () => {
    const result = validateStructuredOutputWithRepair("模型未输出 JSON", CardFactOutputSchema);
    expect(result.parseResult.success).toBe(false);
    expect(result.extractedJsonText).toBeNull();
    expect(result.repairPromptFields).toEqual(["(root)"]);
  });
});
