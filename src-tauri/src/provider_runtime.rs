//! 自定义 Base URL 与连通性测试的纯逻辑；凭据只在请求装配的栈帧内存在。

use std::net::IpAddr;

use reqwest::{Client, Method, Request, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::ai::ProviderProtocol;
use crate::logging::redact_sensitive_text;
use crate::secrets::{build_authorization_header, redact_secret_occurrences, validate_provider_id};

const ANTHROPIC_API_VERSION: &str = "2023-06-01";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderProtocolKind {
    OpenAICompatible,
    AnthropicMessages,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderEndpoint {
    pub provider_id: String,
    pub protocol: ProviderProtocolKind,
    pub base_url: String,
    pub model_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TaskSlotParameters {
    pub slot_id: &'static str,
    pub model_id: &'static str,
    pub max_output_tokens: u32,
    pub temperature: f32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConnectivityRequestSpec {
    pub endpoint_url: String,
    pub method: &'static str,
    pub body: Value,
    pub headers: Vec<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConnectivityResult {
    pub connected: bool,
    pub status_code: Option<u16>,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskKind {
    ContinueWriting,
    ConsistencyReview,
    IncrementalFactExtraction,
    Summary,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CustomBaseUrlPolicy {
    pub allow_private_network: bool,
}

pub fn validate_provider_whitelist(provider_id: &str) -> Result<String, String> {
    validate_provider_id(provider_id)?;
    let normalized = provider_id.trim().to_ascii_lowercase();
    // 未知 provider 绝不回退外部端点，避免把该 provider 的凭据发往第三方。
    match normalized.as_str() {
        "anthropic"
        | "openai"
        | "deepseek"
        | "qwen"
        | "moonshot"
        | "zhipu" => Ok(normalized),
        _ => Err("unsupported provider id".to_string()),
    }
}

pub fn normalize_custom_base_url(
    base_url: &str,
    policy: CustomBaseUrlPolicy,
) -> Result<String, String> {
    let trimmed = base_url.trim();
    let lower = trimmed.to_ascii_lowercase();
    // 用 scheme 前缀先拦一次，避免 reqwest::Url 对 "https://user:pass@host" 之类做宽容解析。
    if !lower.starts_with("https://") {
        return Err("custom provider base url must use https".to_string());
    }
    let mut parsed = Url::parse(trimmed).map_err(|_| "invalid custom provider base url".to_string())?;
    if parsed.scheme() != "https" {
        return Err("custom provider base url must use https".to_string());
    }
    // query/fragment 易被网关用来夹带凭据或改变路由，直接拒绝。
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("custom provider base url must not contain query or fragment".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("custom provider base url must not embed credentials".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "custom provider base url must have a host".to_string())?;
    let port = parsed.port().unwrap_or(443);
    // 默认禁止环回与内网，防止配置错误或诱导把密钥发往本机服务。
    if !policy.allow_private_network && is_restricted_host(host, port) {
        return Err("custom provider base url must not target loopback or private network".to_string());
    }
    let mut segments: Vec<String> = parsed
        .path_segments()
        .map(|parts| parts.filter(|part| !part.is_empty()).map(str::to_string).collect())
        .unwrap_or_default();
    let mut sanitized = Vec::new();
    for segment in segments.drain(..) {
        if segment == "." || segment == ".." {
            continue;
        }
        sanitized.push(segment);
    }
    let path = if sanitized.is_empty() {
        String::new()
    } else {
        format!("/{}", sanitized.join("/"))
    };
    parsed.set_path(&path);
    let mut normalized = parsed.to_string();
    if normalized.ends_with('/') {
        normalized.pop();
    }
    Ok(normalized)
}

fn is_restricted_host(host: &str, port: u16) -> bool {
    // url::Url::host_str 保留 IPv6 字面量的方括号，且 DNS 解析会去掉尾点，
    // 二者都必须标准化后再判定，否则 localhost. 与 [::1] 都会绕过限制。
    let normalized = host.trim_end_matches('.');
    if normalized.eq_ignore_ascii_case("localhost") || normalized.ends_with(".localhost") {
        return true;
    }
    let ip_literal = normalized.strip_prefix('[').and_then(|value| value.strip_suffix(']')).unwrap_or(normalized);
    let Ok(ip_address) = ip_literal.parse::<IpAddr>() else {
        return port == 0;
    };
    let is_restricted_ip = match ip_address {
        IpAddr::V4(address) => is_restricted_ip_v4(address),
        IpAddr::V6(address) => {
            address.is_loopback()
                || address.is_unique_local()
                || address.is_unicast_link_local()
                || address.is_unspecified()
                || address.is_multicast()
                || match address.to_ipv4_mapped() {
                    Some(mapped) => is_restricted_ip_v4(mapped),
                    None => false,
                }
        }
    };
    is_restricted_ip || port == 0
}

fn is_restricted_ip_v4(address: std::net::Ipv4Addr) -> bool {
    address.is_loopback()
        || address.is_private()
        || address.is_link_local()
        || address.is_unspecified()
        || address.is_broadcast()
        || address.is_documentation()
        || address.octets()[0] == 0
}

pub fn default_base_url_for_provider(provider_id: &str) -> Result<&'static str, String> {
    match validate_provider_whitelist(provider_id)?.as_str() {
        "anthropic" => Ok("https://api.anthropic.com/v1"),
        "openai" => Ok("https://api.openai.com/v1"),
        "deepseek" => Ok("https://api.deepseek.com/v1"),
        "qwen" => Ok("https://dashscope.aliyuncs.com/compatible-mode/v1"),
        "moonshot" => Ok("https://api.moonshot.cn/v1"),
        "zhipu" => Ok("https://open.bigmodel.cn/api/paas/v4"),
        _ => Err("unsupported provider id".to_string()),
    }
}

pub fn protocol_for_provider(provider_id: &str) -> Result<ProviderProtocolKind, String> {
    match validate_provider_whitelist(provider_id)?.as_str() {
        "anthropic" => Ok(ProviderProtocolKind::AnthropicMessages),
        _ => Ok(ProviderProtocolKind::OpenAICompatible),
    }
}

pub fn resolve_provider_endpoint(
    provider_id: &str,
    slot_id: Option<&str>,
    task_kind: TaskKind,
    custom_base_url: Option<&str>,
    policy: CustomBaseUrlPolicy,
) -> Result<ProviderEndpoint, String> {
    let provider_id = validate_provider_whitelist(provider_id)?;
    let protocol = protocol_for_provider(&provider_id)?;
    let base_url = match custom_base_url {
        Some(custom) if !custom.trim().is_empty() => normalize_custom_base_url(custom, policy)?,
        _ => default_base_url_for_provider(&provider_id)?.to_string(),
    };
    let slot = task_slot_parameters(slot_id, task_kind);
    let model_id = select_model_for_provider(&provider_id, &slot);
    Ok(ProviderEndpoint {
        provider_id,
        protocol,
        base_url,
        model_id,
    })
}

pub fn task_slot_parameters(slot_id: Option<&str>, task_kind: TaskKind) -> TaskSlotParameters {
    let requested = slot_id.unwrap_or_else(|| match task_kind {
        TaskKind::ContinueWriting => "continue-prose",
        TaskKind::ConsistencyReview => "long-form-review",
        TaskKind::IncrementalFactExtraction => "card-fact-extraction",
        TaskKind::Summary => "summary-extraction",
    });
    // 静态表与 src/core/ai/task-slots.ts 的 DEFAULT_TASK_SLOTS 保持一致。
    match requested {
        "long-form-review" => TaskSlotParameters {
            slot_id: "long-form-review",
            model_id: "claude-sonnet-4-6",
            max_output_tokens: 4096,
            temperature: 0.2,
        },
        "continue-prose" => TaskSlotParameters {
            slot_id: "continue-prose",
            model_id: "claude-sonnet-4-6",
            max_output_tokens: 2048,
            temperature: 0.8,
        },
        "polish-prose" => TaskSlotParameters {
            slot_id: "polish-prose",
            model_id: "claude-sonnet-4-6",
            max_output_tokens: 2048,
            temperature: 0.4,
        },
        "summary-extraction" => TaskSlotParameters {
            slot_id: "summary-extraction",
            model_id: "claude-haiku-4-5-20251001",
            max_output_tokens: 1024,
            temperature: 0.1,
        },
        "card-fact-extraction" => TaskSlotParameters {
            slot_id: "card-fact-extraction",
            model_id: "claude-haiku-4-5-20251001",
            max_output_tokens: 1536,
            temperature: 0.0,
        },
        "dialogue-polish" => TaskSlotParameters {
            slot_id: "dialogue-polish",
            model_id: "claude-sonnet-4-6",
            max_output_tokens: 1536,
            temperature: 0.6,
        },
        _ => task_slot_parameters(Some("continue-prose"), TaskKind::ContinueWriting),
    }
}

pub fn select_model_for_provider(provider_id: &str, slot: &TaskSlotParameters) -> String {
    // 槽位只给出模型偏好；provider 白名单决定真正可用的模型名。
    let normalized = provider_id.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "anthropic" => slot.model_id.to_string(),
        "openai" => "gpt-4.1".to_string(),
        "deepseek" => "deepseek-chat".to_string(),
        "qwen" => "qwen-plus".to_string(),
        "moonshot" => "moonshot-v1-8k".to_string(),
        "zhipu" => "glm-4-plus".to_string(),
        _ => String::new(),
    }
}

fn connectivity_endpoint_url(base_url: &str, protocol: ProviderProtocolKind) -> Result<String, String> {
    let mut parsed = Url::parse(base_url).map_err(|_| "invalid provider base url".to_string())?;
    let mut segments: Vec<String> = parsed
        .path_segments()
        .map(|parts| parts.filter(|part| !part.is_empty()).map(str::to_string).collect())
        .unwrap_or_default();
    match protocol {
        ProviderProtocolKind::OpenAICompatible => {
            if !segments.iter().any(|segment| segment == "models") {
                segments.push("models".to_string());
            }
        }
        ProviderProtocolKind::AnthropicMessages => {
            // Anthropic 没有独立的 models 端点，用最小 message 探测凭据与连通性。
            if !segments.iter().any(|segment| segment == "messages") {
                if segments.last().map(String::as_str) != Some("v1") {
                    segments.push("v1".to_string());
                }
                segments.push("messages".to_string());
            }
            segments.retain(|segment| segment != "models");
        }
    }
    parsed.set_path(&format!("/{}", segments.join("/")));
    Ok(parsed.to_string())
}

pub fn build_connectivity_request_spec(
    endpoint: &ProviderEndpoint,
) -> Result<ConnectivityRequestSpec, String> {
    let endpoint_url = connectivity_endpoint_url(&endpoint.base_url, endpoint.protocol)?;
    let mut headers = vec![("Accept".to_string(), "application/json".to_string())];
    let (method, body) = match endpoint.protocol {
        ProviderProtocolKind::OpenAICompatible => ("GET", Value::Null),
        ProviderProtocolKind::AnthropicMessages => {
            headers.push(("anthropic-version".to_string(), ANTHROPIC_API_VERSION.to_string()));
            (
                "POST",
                json!({
                    "model": endpoint.model_id,
                    "max_tokens": 1,
                    "messages": [{"role": "user", "content": "ping"}]
                }),
            )
        }
    };
    Ok(ConnectivityRequestSpec {
        endpoint_url,
        method,
        body,
        headers,
    })
}

/// Authorization 头只在栈帧内出现，返回值不含密钥。
pub fn build_connectivity_request(
    client: &Client,
    endpoint: &ProviderEndpoint,
    authorization_header: &str,
) -> Result<Request, String> {
    let spec = build_connectivity_request_spec(endpoint)?;
    let method = Method::from_bytes(spec.method.as_bytes())
        .map_err(|_| "invalid connectivity request method".to_string())?;
    let mut builder = client.request(method, &spec.endpoint_url);
    for (name, value) in spec.headers {
        builder = builder.header(name, value);
    }
    builder = builder.header("Authorization", authorization_header);
    if !spec.body.is_null() {
        builder = builder.json(&spec.body);
    }
    builder
        .build()
        .map_err(|cause| redact_sensitive_text(&cause.to_string()))
}

pub fn sanitize_connectivity_error(message: &str, authorization_header: &str) -> String {
    let secret = authorization_header
        .strip_prefix("Bearer ")
        .unwrap_or(authorization_header);
    let without_secret = redact_secret_occurrences(message, secret);
    redact_sensitive_text(&without_secret)
}

pub async fn test_provider_connectivity(
    client: &Client,
    endpoint: &ProviderEndpoint,
) -> ConnectivityResult {
    let authorization_header = match build_authorization_header(&endpoint.provider_id) {
        Ok(header) => header,
        Err(message) => {
            return ConnectivityResult {
                connected: false,
                status_code: None,
                message: sanitize_connectivity_error(&message, ""),
            };
        }
    };
    let request = match build_connectivity_request(client, endpoint, &authorization_header) {
        Ok(request) => request,
        Err(message) => {
            return ConnectivityResult {
                connected: false,
                status_code: None,
                message: sanitize_connectivity_error(&message, &authorization_header),
            };
        }
    };
    let response = match client.execute(request).await {
        Ok(response) => response,
        Err(cause) => {
            return ConnectivityResult {
                connected: false,
                status_code: None,
                message: sanitize_connectivity_error(&cause.to_string(), &authorization_header),
            };
        }
    };
    let status_code = response.status().as_u16();
    let connected = response.status().is_success();
    let message = if connected {
        "provider reachable".to_string()
    } else {
        let body = response.text().await.unwrap_or_default();
        sanitize_connectivity_error(
            &format!("provider returned {status_code}: {body}"),
            &authorization_header,
        )
    };
    ConnectivityResult {
        connected,
        status_code: Some(status_code),
        message,
    }
}

pub fn to_ai_protocol(protocol: ProviderProtocolKind) -> ProviderProtocol {
    match protocol {
        ProviderProtocolKind::OpenAICompatible => ProviderProtocol::OpenAICompatible,
        ProviderProtocolKind::AnthropicMessages => ProviderProtocol::AnthropicMessages,
    }
}

pub fn to_ai_adapter(endpoint: &ProviderEndpoint) -> Result<crate::ai::ProviderAdapter, String> {
    crate::ai::ProviderAdapter::new(to_ai_protocol(endpoint.protocol), &endpoint.base_url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_whitelist_accepts_known_ids_and_rejects_unknown() {
        assert_eq!(validate_provider_whitelist("Anthropic").as_deref(), Ok("anthropic"));
        assert_eq!(validate_provider_whitelist("deepseek").as_deref(), Ok("deepseek"));
        assert!(validate_provider_whitelist("unknown-vendor").is_err());
        assert!(validate_provider_whitelist("../admin").is_err());
    }

    #[test]
    fn custom_base_url_requires_https_without_credentials_query_or_fragment() {
        let policy = CustomBaseUrlPolicy::default();
        assert!(normalize_custom_base_url("http://gateway.example.com/v1", policy).is_err());
        assert!(normalize_custom_base_url("https://gateway.example.com/v1?api_key=sk-1234567890", policy).is_err());
        assert!(normalize_custom_base_url("https://gateway.example.com/v1#section", policy).is_err());
        assert!(normalize_custom_base_url("https://user:pass@gateway.example.com/v1", policy).is_err());
        assert!(normalize_custom_base_url("https://127.0.0.1:11434/v1", policy).is_err());
        assert!(normalize_custom_base_url("https://localhost/v1", policy).is_err());
        assert_eq!(
            normalize_custom_base_url("https://gateway.example.com:8443/a/../v1///", policy).as_deref(),
            Ok("https://gateway.example.com:8443/v1")
        );
    }

    #[test]
    fn restricted_host_rejects_trailing_dot_localhost_and_all_ipv6_literals() {
        let policy = CustomBaseUrlPolicy::default();
        for blocked in [
            "https://localhost./v1",
            "https://LOCALHOST/v1",
            "https://api.localhost/v1",
            "https://[::1]/v1",
            "https://[::]/v1",
            "https://[fc00::1]/v1",
            "https://[fd12:3456::1]/v1",
            "https://[fe80::1]/v1",
            "https://[::ffff:127.0.0.1]/v1",
            "https://[::ffff:10.0.0.1]/v1",
            "https://[::ffff:192.168.1.1]/v1",
            "https://[ff02::1]/v1",
            "https://127.0.0.1./v1",
            "https://10.0.0.1/v1",
            "https://192.168.1.1/v1",
        ] {
            assert!(
                normalize_custom_base_url(blocked, policy).is_err(),
                "restricted host must be rejected: {blocked}"
            );
        }
    }

    #[test]
    fn private_network_is_allowed_only_when_explicitly_enabled() {
        let policy = CustomBaseUrlPolicy { allow_private_network: true };
        assert_eq!(
            normalize_custom_base_url("https://127.0.0.1:11434/v1", policy).as_deref(),
            Ok("https://127.0.0.1:11434/v1")
        );
    }

    #[test]
    fn task_slots_match_default_table_and_provider_model_selection() {
        let summary = task_slot_parameters(Some("summary-extraction"), TaskKind::Summary);
        assert_eq!(summary.max_output_tokens, 1024);
        assert!((summary.temperature - 0.1).abs() < 1e-6);
        assert_eq!(summary.model_id, "claude-haiku-4-5-20251001");
        assert_eq!(select_model_for_provider("anthropic", &summary), "claude-haiku-4-5-20251001");
        assert_eq!(select_model_for_provider("openai", &summary), "gpt-4.1");
        assert_eq!(select_model_for_provider("deepseek", &summary), "deepseek-chat");
        let fallback = task_slot_parameters(Some("nonexistent-slot"), TaskKind::ContinueWriting);
        assert_eq!(fallback.slot_id, "continue-prose");
    }

    #[test]
    fn connectivity_spec_never_contains_secret_material() {
        let endpoint = resolve_provider_endpoint(
            "anthropic",
            Some("continue-prose"),
            TaskKind::ContinueWriting,
            Some("https://gateway.example.com/v1"),
            CustomBaseUrlPolicy::default(),
        )
        .expect("endpoint must resolve");
        let spec = build_connectivity_request_spec(&endpoint).expect("spec must build");
        assert_eq!(spec.method, "POST");
        assert_eq!(spec.endpoint_url, "https://gateway.example.com/v1/messages");
        let serialized = serde_json::to_string(&spec).expect("spec must serialize");
        assert!(!serialized.contains("Bearer"));
        assert!(!serialized.contains("sk-"));
        assert_eq!(spec.body["model"], "claude-sonnet-4-6");
        assert_eq!(spec.body["max_tokens"], 1);

        let openai_endpoint = resolve_provider_endpoint(
            "openai",
            None,
            TaskKind::ContinueWriting,
            None,
            CustomBaseUrlPolicy::default(),
        )
        .expect("endpoint must resolve");
        let openai_spec = build_connectivity_request_spec(&openai_endpoint).expect("spec must build");
        assert_eq!(openai_spec.method, "GET");
        assert_eq!(openai_spec.endpoint_url, "https://api.openai.com/v1/models");
        assert!(openai_spec.body.is_null());
    }

    #[test]
    fn connectivity_request_header_stays_in_stack_and_errors_are_sanitized() {
        let client = Client::new();
        let endpoint = resolve_provider_endpoint(
            "openai",
            None,
            TaskKind::ContinueWriting,
            None,
            CustomBaseUrlPolicy::default(),
        )
        .expect("endpoint must resolve");
        let secret = "sk-proj-abcdefghij1234567890";
        let header = format!("Bearer {secret}");
        let request = build_connectivity_request(&client, &endpoint, &header)
            .expect("request must build");
        assert_eq!(
            request.headers().get("Authorization").expect("header present"),
            header.as_str()
        );
        let sanitized = sanitize_connectivity_error(
            &format!("request failed with {secret} and Authorization: Bearer {secret}"),
            &header,
        );
        assert!(!sanitized.contains(secret));
        assert!(sanitized.contains("[REDACTED]"));
    }
}
