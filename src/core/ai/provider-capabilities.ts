import { z } from "zod";

export const ProviderProtocolSchema = z.enum(["openai-compatible", "anthropic-messages"]);
export type ProviderProtocol = z.infer<typeof ProviderProtocolSchema>;

export const CachedInputPricingRuleSchema = z.enum([
  "anthropic-additive",
  "openai-subset",
  "deepseek-separate-fields",
]);
export type CachedInputPricingRule = z.infer<typeof CachedInputPricingRuleSchema>;

export const ProviderCapabilitiesSchema = z.object({
  providerId: z.string().min(1),
  protocol: ProviderProtocolSchema,
  supportsStrictStructuredOutput: z.boolean(),
  supportsStreaming: z.boolean(),
  maxContextWindow: z.number().int().positive(),
  cachedInputPricingRule: CachedInputPricingRuleSchema,
  disallowedSchemaKeywords: z.array(z.string().min(1)),
  structuredOutputMechanism: z.enum([
    "openai-response-format-strict",
    "anthropic-output-config-format",
    "anthropic-strict-tool-auto",
    "ollama-native-format-gbnf",
    "unsupported",
  ]),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const KNOWN_PROVIDER_IDS = [
  "anthropic",
  "openai",
  "deepseek",
  "qwen",
  "moonshot",
  "zhipu",
  "ollama",
  "custom-openai-compatible",
] as const;

const COMMON_DISALLOWED_SCHEMA_KEYWORDS = [
  "oneOf",
  "not",
  "$ref",
  "pattern",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "format",
];

const ANTHROPIC_DISALLOWED_SCHEMA_KEYWORDS = [
  ...COMMON_DISALLOWED_SCHEMA_KEYWORDS,
  "additionalProperties",
];

// Ollama /v1 静默忽略 response_format，结构化输出必须走 /api/chat format 编 GBNF。
const OLLAMA_DISALLOWED_SCHEMA_KEYWORDS = [
  "oneOf",
  "not",
  "$ref",
  "pattern",
  "anyOf",
];

const PROVIDER_CAPABILITY_TABLE: Readonly<Record<string, ProviderCapabilities>> = {
  anthropic: {
    providerId: "anthropic",
    protocol: "anthropic-messages",
    supportsStrictStructuredOutput: true,
    supportsStreaming: true,
    maxContextWindow: 200_000,
    cachedInputPricingRule: "anthropic-additive",
    disallowedSchemaKeywords: ANTHROPIC_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "anthropic-output-config-format",
  },
  openai: {
    providerId: "openai",
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: true,
    supportsStreaming: true,
    maxContextWindow: 400_000,
    cachedInputPricingRule: "openai-subset",
    disallowedSchemaKeywords: COMMON_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "openai-response-format-strict",
  },
  deepseek: {
    providerId: "deepseek",
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: false,
    supportsStreaming: true,
    maxContextWindow: 128_000,
    cachedInputPricingRule: "deepseek-separate-fields",
    disallowedSchemaKeywords: COMMON_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "unsupported",
  },
  qwen: {
    providerId: "qwen",
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: true,
    supportsStreaming: true,
    maxContextWindow: 128_000,
    cachedInputPricingRule: "openai-subset",
    disallowedSchemaKeywords: COMMON_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "openai-response-format-strict",
  },
  moonshot: {
    providerId: "moonshot",
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: true,
    supportsStreaming: true,
    maxContextWindow: 128_000,
    cachedInputPricingRule: "openai-subset",
    disallowedSchemaKeywords: COMMON_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "openai-response-format-strict",
  },
  zhipu: {
    providerId: "zhipu",
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: false,
    supportsStreaming: true,
    maxContextWindow: 128_000,
    cachedInputPricingRule: "openai-subset",
    disallowedSchemaKeywords: COMMON_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "unsupported",
  },
  ollama: {
    providerId: "ollama",
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: false,
    supportsStreaming: true,
    maxContextWindow: 128_000,
    cachedInputPricingRule: "openai-subset",
    disallowedSchemaKeywords: OLLAMA_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "ollama-native-format-gbnf",
  },
};

export function inferProviderCapabilities(providerId: string): ProviderCapabilities {
  const normalizedId = providerId.trim().toLowerCase();
  const knownCapabilities = PROVIDER_CAPABILITY_TABLE[normalizedId];
  if (knownCapabilities !== undefined) {
    return knownCapabilities;
  }
  // 自定义 OpenAI 兼容端点不保证 strict response_format 与缓存命中字段语义。
  return ProviderCapabilitiesSchema.parse({
    providerId: normalizedId,
    protocol: "openai-compatible",
    supportsStrictStructuredOutput: false,
    supportsStreaming: true,
    maxContextWindow: 128_000,
    cachedInputPricingRule: "openai-subset",
    disallowedSchemaKeywords: COMMON_DISALLOWED_SCHEMA_KEYWORDS,
    structuredOutputMechanism: "unsupported",
  });
}

export function cachedInputPricingRuleForModel(modelId: string): CachedInputPricingRule {
  const normalizedModel = modelId.trim().toLowerCase();
  if (normalizedModel.startsWith("claude-")) {
    return "anthropic-additive";
  }
  if (normalizedModel.startsWith("deepseek-")) {
    return "deepseek-separate-fields";
  }
  return "openai-subset";
}
