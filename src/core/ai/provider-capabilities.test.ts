import { describe, expect, it } from "vitest";
import {
  cachedInputPricingRuleForModel,
  inferProviderCapabilities,
  ProviderCapabilitiesSchema,
} from "./provider-capabilities";

describe("服务商能力推断", () => {
  it("三家缓存计费规则按服务商与模型名正确推断", () => {
    expect(inferProviderCapabilities("anthropic").cachedInputPricingRule).toBe("anthropic-additive");
    expect(inferProviderCapabilities("openai").cachedInputPricingRule).toBe("openai-subset");
    expect(inferProviderCapabilities("deepseek").cachedInputPricingRule).toBe("deepseek-separate-fields");

    expect(cachedInputPricingRuleForModel("claude-sonnet-4-6")).toBe("anthropic-additive");
    expect(cachedInputPricingRuleForModel("gpt-4.1")).toBe("openai-subset");
    expect(cachedInputPricingRuleForModel("deepseek-chat")).toBe("deepseek-separate-fields");
    expect(cachedInputPricingRuleForModel("qwen-plus")).toBe("openai-subset");
  });

  it("Anthropic 能力表禁止 tool_choice any/type:tool 所需的字段并改用安全机制", () => {
    const capabilities = inferProviderCapabilities("anthropic");
    expect(() => ProviderCapabilitiesSchema.parse(capabilities)).not.toThrow();
    expect(capabilities.protocol).toBe("anthropic-messages");
    expect(capabilities.structuredOutputMechanism).toBe("anthropic-output-config-format");
    expect(capabilities.disallowedSchemaKeywords).toContain("additionalProperties");
  });

  it("Ollama /v1 的 response_format 不可靠，降级为原生 GBNF 且不宣称 strict", () => {
    const capabilities = inferProviderCapabilities("ollama");
    expect(capabilities.structuredOutputMechanism).toBe("ollama-native-format-gbnf");
    expect(capabilities.supportsStrictStructuredOutput).toBe(false);
    expect(capabilities.disallowedSchemaKeywords).toContain("anyOf");
    expect(capabilities.disallowedSchemaKeywords).toContain("$ref");
  });

  it("未知自定义端点按 OpenAI 兼容保守推断，不假设支持 strict", () => {
    const capabilities = inferProviderCapabilities("My Local Endpoint");
    expect(capabilities.providerId).toBe("my local endpoint");
    expect(capabilities.protocol).toBe("openai-compatible");
    expect(capabilities.supportsStrictStructuredOutput).toBe(false);
    expect(capabilities.supportsStreaming).toBe(true);
  });
});
