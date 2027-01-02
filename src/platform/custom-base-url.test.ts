import { describe, expect, it } from 'vitest';
import {
  CustomBaseUrlSchema,
  isRestrictedHost,
  StartAiOperationArgsSchema,
  TestProviderConnectionArgsSchema,
} from './commands';

const operationArgs = {
  operationId: '018f6c24-7b0a-7d31-9c2e-4b8f1a2d3e4f',
  projectId: '018f6c24-7b0a-7d31-9c2e-4b8f1a2d3e4f',
  providerId: 'deepseek',
  taskKind: 'continue_writing',
  prompt: '续写',
  onChunkCallbackId: 7,
};

describe('自定义端点主机限制与 provider_runtime.rs 对齐', () => {
  it('拒绝尾点 localhost、子域与大小写变体', () => {
    for (const blockedUrl of [
      'https://localhost/v1',
      'https://localhost./v1',
      'https://LOCALHOST/v1',
      'https://api.localhost/v1',
      'https://api.localhost./v1',
    ]) {
      expect(CustomBaseUrlSchema.safeParse(blockedUrl).success, blockedUrl).toBe(false);
    }
  });

  it('拒绝 IPv4 环回、私网、链路本地、组播与 WHATWG 短写变体', () => {
    for (const blockedUrl of [
      'https://127.0.0.1/v1',
      'https://127.0.0.1./v1',
      'https://127.1/v1',
      'https://0x7f000001/v1',
      'https://0177.0.0.1/v1',
      'https://10.0.0.1/v1',
      'https://192.168.1.1/v1',
      'https://169.254.169.254/v1',
      'https://172.16.0.1/v1',
      'https://172.31.255.254/v1',
      'https://0.0.0.0/v1',
      'https://224.0.0.1/v1',
      'https://255.255.255.255/v1',
    ]) {
      expect(CustomBaseUrlSchema.safeParse(blockedUrl).success, blockedUrl).toBe(false);
    }
  });

  it('拒绝 IPv6 字面量中的环回、未指定、唯一本地、链路本地、组播与 IPv4 映射', () => {
    for (const blockedUrl of [
      'https://[::1]/v1',
      'https://[::]/v1',
      'https://[fc00::1]/v1',
      'https://[fd12:3456::1]/v1',
      'https://[fe80::1]/v1',
      'https://[febf::1]/v1',
      'https://[::ffff:127.0.0.1]/v1',
      'https://[::ffff:7f00:1]/v1',
      'https://[::ffff:10.0.0.1]/v1',
      'https://[::ffff:192.168.1.1]/v1',
      'https://[::ffff:c0a8:101]/v1',
      'https://[ff02::1]/v1',
      'https://[::ffff:127.0.0.1]:8443/v1',
    ]) {
      expect(CustomBaseUrlSchema.safeParse(blockedUrl).success, blockedUrl).toBe(false);
    }
  });

  it('拒绝端口 0 与 .local 主机，放行公网 https 与公网 IPv6', () => {
    expect(isRestrictedHost('gateway.example.com', 0)).toBe(true);
    expect(CustomBaseUrlSchema.safeParse('https://gateway.example.com:0/v1').success).toBe(false);
    expect(CustomBaseUrlSchema.safeParse('https://printer.local/v1').success).toBe(false);
    expect(CustomBaseUrlSchema.safeParse('https://gateway.example.com/v1').success).toBe(true);
    expect(CustomBaseUrlSchema.safeParse('https://[2606:4700:4700::1111]/v1').success).toBe(true);
    expect(CustomBaseUrlSchema.safeParse('https://[2001:4860:4860::8888]:8443/v1').success).toBe(true);
  });

  it('start_ai_operation.baseUrl 与 test_provider_connection.customBaseUrl 共用严格判定', () => {
    for (const blockedUrl of ['https://localhost./v1', 'https://[::1]/v1', 'https://[::ffff:7f00:1]/v1']) {
      expect(StartAiOperationArgsSchema.safeParse({ ...operationArgs, baseUrl: blockedUrl }).success).toBe(false);
      expect(TestProviderConnectionArgsSchema.safeParse({ providerId: 'deepseek', customBaseUrl: blockedUrl }).success).toBe(false);
    }
    expect(StartAiOperationArgsSchema.safeParse({
      ...operationArgs,
      baseUrl: 'https://gateway.example.com/v1',
    }).success).toBe(true);
    expect(TestProviderConnectionArgsSchema.safeParse({
      providerId: 'deepseek',
      customBaseUrl: 'https://gateway.example.com/v1',
    }).success).toBe(true);
  });
});
