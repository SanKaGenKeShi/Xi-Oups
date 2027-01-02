//! 请求仅在本模块内装配 Authorization 头，返回前端或日志的文本都经脱敏处理，
//! 且响应体以 `serde_json::Value` 解析以保留国产端点的私有字段（如 `reasoning_content`）。

use std::collections::HashMap;
use std::sync::Mutex;

use eventsource_stream2::Eventsource;
use futures_util::StreamExt;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;

use crate::logging::redact_sensitive_text;
use crate::secrets::{build_authorization_header, redact_secret_occurrences};

pub const STREAM_EVENT_DATA: &str = "xiopus://ai/stream";
pub const STREAM_EVENT_DONE: &str = "xiopus://ai/done";

const DEFAULT_ANTHROPIC_MESSAGES_PATH: &str = "/v1/messages";
const ANTHROPIC_API_VERSION: &str = "2023-06-01";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderProtocol {
    OpenAICompatible,
    AnthropicMessages,
}

#[derive(Debug, Clone)]
pub struct ProviderAdapter {
    protocol: ProviderProtocol,
    base_url: String,
}

#[derive(Debug, Clone)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct ChatRequest {
    pub operation_id: String,
    pub provider_id: String,
    pub model: String,
    pub messages: Vec<ChatMessage>,
    pub max_tokens: u32,
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone)]
pub enum StreamDelta {
    Text(String),
    Reasoning(String),
    Usage(Value),
    Done { finish_reason: Option<String> },
}

#[derive(Debug, Clone)]
pub struct StreamChunk {
    pub operation_id: String,
    pub delta: StreamDelta,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OperationState {
    Running,
    Cancelled,
    Finished,
}

#[derive(Default)]
pub struct OperationRegistry {
    tokens: Mutex<HashMap<String, CancellationToken>>,
}

impl OperationRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn start_operation(&self, operation_id: &str) -> Result<CancellationToken, String> {
        // invoke 没有 AbortController，前端必须通过独立 cancel 命令触发这里保存的令牌。
        if operation_id.is_empty() {
            return Err("operation id is empty".to_string());
        }
        let mut tokens = self.tokens.lock().map_err(|_| "operation registry poisoned".to_string())?;
        if tokens.contains_key(operation_id) {
            return Err("operation id already active".to_string());
        }
        let token = CancellationToken::new();
        tokens.insert(operation_id.to_string(), token.clone());
        Ok(token)
    }

    pub fn cancel_operation(&self, operation_id: &str) -> bool {
        let token = match self.tokens.lock() {
            Ok(tokens) => tokens.get(operation_id).cloned(),
            Err(_) => return false,
        };
        match token {
            Some(token) => {
                token.cancel();
                true
            }
            None => false,
        }
    }

    pub fn finish_operation(&self, operation_id: &str) {
        if let Ok(mut tokens) = self.tokens.lock() {
            tokens.remove(operation_id);
        }
    }

    pub fn state(&self, operation_id: &str) -> OperationState {
        match self.tokens.lock() {
            Ok(tokens) => match tokens.get(operation_id) {
                Some(token) if token.is_cancelled() => OperationState::Cancelled,
                Some(_) => OperationState::Running,
                None => OperationState::Finished,
            },
            Err(_) => OperationState::Finished,
        }
    }
}

impl ProviderAdapter {
    pub fn new(protocol: ProviderProtocol, base_url: &str) -> Result<Self, String> {
        let trimmed = base_url.trim().trim_end_matches('/');
        let parsed = reqwest::Url::parse(trimmed).map_err(|_| "invalid provider base url".to_string())?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("provider base url must use http or https".to_string());
        }
        Ok(Self {
            protocol,
            base_url: trimmed.to_string(),
        })
    }

    pub fn protocol(&self) -> ProviderProtocol {
        self.protocol
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn endpoint_url(&self) -> Result<String, String> {
        let mut parsed = reqwest::Url::parse(&self.base_url)
            .map_err(|_| "invalid provider base url".to_string())?;
        let mut segments: Vec<String> = parsed
            .path_segments()
            .map(|parts| parts.filter(|part| !part.is_empty()).map(str::to_string).collect())
            .unwrap_or_default();
        match self.protocol {
            ProviderProtocol::OpenAICompatible => {
                if !segments.iter().any(|segment| segment == "chat" || segment == "completions") {
                    segments.push("chat".to_string());
                    segments.push("completions".to_string());
                }
            }
            ProviderProtocol::AnthropicMessages => {
                if !segments.iter().any(|segment| segment == "messages") {
                    if segments.last().map(String::as_str) != Some("v1") {
                        segments.push("v1".to_string());
                    }
                    segments.push("messages".to_string());
                }
            }
        }
        parsed.set_path(&format!("/{}", segments.join("/")));
        Ok(parsed.to_string())
    }

    /// 响应解析保留 Value，避免强类型模型丢弃 `reasoning_content` 与私有 usage 字段。
    pub fn build_request_body(&self, request: &ChatRequest) -> Result<Value, String> {
        if request.model.trim().is_empty() {
            return Err("model is empty".to_string());
        }
        if request.messages.is_empty() {
            return Err("messages are empty".to_string());
        }
        let messages: Vec<Value> = request
            .messages
            .iter()
            .map(|message| json!({ "role": message.role, "content": message.content }))
            .collect();
        match self.protocol {
            ProviderProtocol::OpenAICompatible => {
                let mut body = json!({
                    "model": request.model,
                    "messages": messages,
                    "stream": true,
                    "stream_options": { "include_usage": true },
                    "max_tokens": request.max_tokens,
                });
                if let Some(temperature) = request.temperature {
                    body["temperature"] = json!(temperature);
                }
                Ok(body)
            }
            ProviderProtocol::AnthropicMessages => {
                let (system, conversation): (Vec<&Value>, Vec<&Value>) = messages
                    .iter()
                    .partition(|message| message["role"] == "system");
                let system_text = system
                    .iter()
                    .map(|message| message["content"].as_str().unwrap_or_default())
                    .collect::<Vec<_>>()
                    .join("\n\n");
                let mut body = json!({
                    "model": request.model,
                    "messages": conversation,
                    "stream": true,
                    "max_tokens": request.max_tokens,
                });
                if !system_text.is_empty() {
                    body["system"] = json!(system_text);
                }
                if let Some(temperature) = request.temperature {
                    body["temperature"] = json!(temperature);
                }
                Ok(body)
            }
        }
    }
}

/// 解析单条 SSE 片段：`event:` 指定事件类型，`data:` 可重复多行并用换行符连接。
pub fn decode_sse_event(raw_event: &str) -> Option<(Option<String>, String)> {
    if raw_event.trim().is_empty() || raw_event.starts_with(':') {
        return None;
    }
    let mut event_name: Option<String> = None;
    let mut data_lines: Vec<&str> = Vec::new();
    for line in raw_event.lines() {
        let line = line.trim_end_matches('\r');
        if let Some(value) = line.strip_prefix("event:") {
            event_name = Some(value.trim().to_string());
        } else if let Some(value) = line.strip_prefix("data:") {
            data_lines.push(value.strip_prefix(' ').unwrap_or(value));
        }
    }
    if data_lines.is_empty() {
        return None;
    }
    Some((event_name, data_lines.join("\n")))
}

/// eventsource-stream2 按 HTML SSE 规范缓冲未完成行，只在完整 UTF-8 行上解码。
pub fn decode_sse_events_from_chunks<Stream, Error>(
    byte_stream: Stream,
) -> impl futures_util::Stream<Item = Result<(Option<String>, String), String>>
where
    Stream: futures_util::Stream<Item = Result<Vec<u8>, Error>>,
    Error: std::fmt::Display,
{
    byte_stream
        .eventsource()
        .map(|result| match result {
            Ok(event) => {
                let name = (event.event != "message").then_some(event.event);
                Ok((name, event.data))
            }
            Err(cause) => Err(sanitize_error_text(&cause.to_string(), None)),
        })
}

pub fn decode_stream_delta(
    protocol: ProviderProtocol,
    event_name: Option<&str>,
    event_data: &str,
) -> Result<Option<StreamDelta>, String> {
    if event_data == "[DONE]" {
        return Ok(Some(StreamDelta::Done {
            finish_reason: None,
        }));
    }
    let payload: Value =
        serde_json::from_str(event_data).map_err(|_| "invalid json in stream event".to_string())?;
    match protocol {
        ProviderProtocol::OpenAICompatible => {
            if let Some(usage) = payload.get("usage") {
                if !usage.is_null() {
                    return Ok(Some(StreamDelta::Usage(usage.clone())));
                }
            }
            let choice = payload
                .get("choices")
                .and_then(|choices| choices.get(0))
                .ok_or_else(|| "stream event has no choices".to_string())?;
            let delta = choice.get("delta").cloned().unwrap_or(Value::Null);
            let mut deltas = Vec::new();
            if let Some(text) = delta.get("content").and_then(Value::as_str) {
                if !text.is_empty() {
                    deltas.push(StreamDelta::Text(text.to_string()));
                }
            }
            if let Some(reasoning) = delta
                .get("reasoning_content")
                .or_else(|| delta.get("reasoning"))
                .and_then(Value::as_str)
            {
                if !reasoning.is_empty() {
                    deltas.push(StreamDelta::Reasoning(reasoning.to_string()));
                }
            }
            if let Some(finish_reason) = choice.get("finish_reason").and_then(Value::as_str) {
                deltas.push(StreamDelta::Done {
                    finish_reason: Some(finish_reason.to_string()),
                });
            }
            Ok(deltas.into_iter().next())
        }
        ProviderProtocol::AnthropicMessages => match event_name {
            Some("content_block_delta") => {
                let nested = payload.get("delta").cloned().unwrap_or(Value::Null);
                if nested.get("type").and_then(Value::as_str) == Some("thinking_delta") {
                    if let Some(text) = nested.get("thinking").and_then(Value::as_str) {
                        return Ok(Some(StreamDelta::Reasoning(text.to_string())));
                    }
                }
                Ok(nested
                    .get("text")
                    .and_then(Value::as_str)
                    .map(|text| StreamDelta::Text(text.to_string())))
            }
            Some("message_delta") => Ok(Some(StreamDelta::Done {
                finish_reason: payload
                    .get("delta")
                    .and_then(|delta| delta.get("stop_reason"))
                    .and_then(Value::as_str)
                    .map(ToString::to_string),
            })),
            Some("message_usage") => Ok(payload.get("usage").cloned().map(StreamDelta::Usage)),
            Some("message_start") => Ok(payload
                .get("message")
                .and_then(|message| message.get("usage"))
                .cloned()
                .map(StreamDelta::Usage)),
            _ => Ok(None),
        },
    }
}

/// 统一脱敏入口：把已知密钥原文与常见凭据形态从错误和日志文本中移除。
pub fn sanitize_error_text(message: &str, secret: Option<&str>) -> String {
    let without_known_secret = match secret {
        Some(secret) if !secret.is_empty() => redact_secret_occurrences(message, secret),
        _ => message.to_string(),
    };
    redact_sensitive_text(&without_known_secret)
}

/// 发起一次可取消的流式对话，通过 Channel 推送增量文本。
pub async fn stream_chat<F, Fut>(
    client: &reqwest::Client,
    adapter: &ProviderAdapter,
    registry: &OperationRegistry,
    request: &ChatRequest,
    authorization_header: &str,
    mut on_chunk: F,
) -> Result<(), String>
where
    F: FnMut(StreamChunk) -> Fut,
    Fut: std::future::Future<Output = Result<(), String>>,
{
    let cancellation = registry.start_operation(&request.operation_id)?;
    let body = adapter.build_request_body(request)?;
    let endpoint = adapter.endpoint_url()?;
    let secret = authorization_header
        .strip_prefix("Bearer ")
        .map(|token| token.to_string());
    let result = stream_chat_with_token(
        client,
        adapter,
        &cancellation,
        request,
        &endpoint,
        &body,
        authorization_header,
        secret.as_deref(),
        &mut on_chunk,
    )
    .await;
    registry.finish_operation(&request.operation_id);
    result
}

#[allow(clippy::too_many_arguments)]
async fn stream_chat_with_token<F, Fut>(
    client: &reqwest::Client,
    adapter: &ProviderAdapter,
    cancellation: &CancellationToken,
    request: &ChatRequest,
    endpoint: &str,
    body: &Value,
    authorization_header: &str,
    secret: Option<&str>,
    on_chunk: &mut F,
) -> Result<(), String>
where
    F: FnMut(StreamChunk) -> Fut,
    Fut: std::future::Future<Output = Result<(), String>>,
{
    let mut builder = client
        .post(endpoint)
        .header("Authorization", authorization_header)
        .header("Accept", "text/event-stream");
    if adapter.protocol() == ProviderProtocol::AnthropicMessages {
        builder = builder.header("anthropic-version", ANTHROPIC_API_VERSION);
    }
    let response = tokio::select! {
        result = builder.json(body).send() => result
            .map_err(|cause| sanitize_error_text(&cause.to_string(), secret))?,
        _ = cancellation.cancelled() => return Err("operation cancelled".to_string()),
    };
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(sanitize_error_text(
            &format!("provider returned {status}: {error_body}"),
            secret,
        ));
    }
    let byte_stream = response
        .bytes_stream()
        .map(|result| result.map(|bytes| bytes.to_vec()).map_err(|cause| sanitize_error_text(&cause.to_string(), secret)));
    let mut events = decode_sse_events_from_chunks(byte_stream);
    loop {
        let next_event = tokio::select! {
            result = events.next() => result,
            _ = cancellation.cancelled() => return Err("operation cancelled".to_string()),
        };
        let Some(event_result) = next_event else {
            break;
        };
        let (event_name, event_data) = event_result?;
        if let Some(delta) = decode_stream_delta(adapter.protocol(), event_name.as_deref(), &event_data)
            .map_err(|cause| sanitize_error_text(&cause, secret))?
        {
            on_chunk(StreamChunk {
                operation_id: request.operation_id.clone(),
                delta,
            })
            .await?;
        }
    }
    Ok(())
}

/// 从主进程凭据库读取密钥并启动流式调用；密钥只存在于函数栈与出站请求头。
pub async fn stream_chat_from_keyring<F, Fut>(
    client: &reqwest::Client,
    adapter: &ProviderAdapter,
    registry: &OperationRegistry,
    request: &ChatRequest,
    on_chunk: F,
) -> Result<(), String>
where
    F: FnMut(StreamChunk) -> Fut,
    Fut: std::future::Future<Output = Result<(), String>>,
{
    let authorization_header = build_authorization_header(&request.provider_id)?;
    stream_chat(client, adapter, registry, request, &authorization_header, on_chunk).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tokio::sync::mpsc;

    fn openai_adapter() -> ProviderAdapter {
        ProviderAdapter::new(
            ProviderProtocol::OpenAICompatible,
            "https://api.deepseek.com/v1",
        )
        .unwrap()
    }

    #[test]
    fn provider_adapter_builds_openai_and_anthropic_endpoints() {
        let openai = openai_adapter();
        assert_eq!(
            openai.endpoint_url().unwrap(),
            "https://api.deepseek.com/v1/chat/completions"
        );
        let custom_openai = ProviderAdapter::new(
            ProviderProtocol::OpenAICompatible,
            "http://localhost:11434/v1/chat/completions/",
        )
        .unwrap();
        assert_eq!(
            custom_openai.endpoint_url().unwrap(),
            "http://localhost:11434/v1/chat/completions"
        );
        let anthropic = ProviderAdapter::new(
            ProviderProtocol::AnthropicMessages,
            "https://api.anthropic.com/v1",
        )
        .unwrap();
        assert_eq!(
            anthropic.endpoint_url().unwrap(),
            "https://api.anthropic.com/v1/messages"
        );
        let custom_anthropic = ProviderAdapter::new(
            ProviderProtocol::AnthropicMessages,
            "https://gateway.example.com/anthropic/v1/messages/",
        )
        .unwrap();
        assert_eq!(
            custom_anthropic.endpoint_url().unwrap(),
            "https://gateway.example.com/anthropic/v1/messages"
        );
        assert!(ProviderAdapter::new(ProviderProtocol::OpenAICompatible, "file:///tmp").is_err());
    }

    #[test]
    fn anthropic_request_extracts_system_messages() {
        let adapter = ProviderAdapter::new(
            ProviderProtocol::AnthropicMessages,
            "https://api.anthropic.com",
        )
        .unwrap();
        let request = ChatRequest {
            operation_id: "op-1".to_string(),
            provider_id: "anthropic".to_string(),
            model: "claude-sonnet-4-6".to_string(),
            messages: vec![
                ChatMessage {
                    role: "system".to_string(),
                    content: "你是小说编辑".to_string(),
                },
                ChatMessage {
                    role: "user".to_string(),
                    content: "续写下一句".to_string(),
                },
            ],
            max_tokens: 512,
            temperature: Some(0.7),
        };
        let body = adapter.build_request_body(&request).unwrap();
        assert_eq!(body["system"], "你是小说编辑");
        assert_eq!(body["messages"].as_array().unwrap().len(), 1);
        assert_eq!(body["messages"][0]["role"], "user");
    }

    fn eventsource_from_chunks(chunks: Vec<Vec<u8>>) -> Vec<(Option<String>, String)> {
        use futures_util::StreamExt;
        let stream = futures_util::stream::iter(chunks.into_iter().map(Ok::<_, String>));
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(decode_sse_events_from_chunks(stream).collect::<Vec<_>>())
            .into_iter()
            .map(|result| result.unwrap())
            .collect()
    }

    #[test]
    fn sse_frames_reassemble_across_chunk_boundaries() {
        let chunks = vec![
            b"event: content_block_delta\ndata: {\"type\":\"content_bl".to_vec(),
            b"ock_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"\xe6\xb2".to_vec(),
            b"\x88\xe7\xa0\x9a\"}}\n\nevent: message_stop\ndata: {}\n\n".to_vec(),
        ];
        let events = eventsource_from_chunks(chunks);
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].0.as_deref(), Some("content_block_delta"));
        assert!(events[0].1.contains("沈砚"));
        assert_eq!(events[1].0.as_deref(), Some("message_stop"));
    }

    #[test]
    fn multibyte_utf8_character_split_across_chunks_is_preserved() {
        let full = "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"𠮷\"}}\n\n";
        let char_start = full.find("𠮷").unwrap();
        let events = eventsource_from_chunks(vec![
            full.as_bytes()[..char_start + 2].to_vec(),
            full.as_bytes()[char_start + 2..].to_vec(),
        ]);
        assert_eq!(events.len(), 1);
        let delta = decode_stream_delta(
            ProviderProtocol::AnthropicMessages,
            Some("content_block_delta"),
            &events[0].1,
        )
        .unwrap()
        .unwrap();
        match delta {
            StreamDelta::Text(text) => assert_eq!(text, "𠮷"),
            other => panic!("unexpected delta: {other:?}"),
        }
    }

    #[test]
    fn openai_delta_preserves_private_reasoning_field() {
        let stream_payload = r#"{"choices":[{"index":0,"delta":{"reasoning_content":"先核对设定","content":"沈砚推开门"},"finish_reason":null}]}"#;
        let first = decode_stream_delta(ProviderProtocol::OpenAICompatible, None, stream_payload)
            .unwrap()
            .unwrap();
        assert!(matches!(first, StreamDelta::Text(text) if text == "沈砚推开门"));
        let reasoning_payload = r#"{"choices":[{"index":0,"delta":{"reasoning_content":"先核对设定"},"finish_reason":null}]}"#;
        let second = decode_stream_delta(ProviderProtocol::OpenAICompatible, None, reasoning_payload)
            .unwrap()
            .unwrap();
        assert!(matches!(second, StreamDelta::Reasoning(text) if text == "先核对设定"));
    }

    #[tokio::test]
    async fn cancel_operation_triggers_registered_token() {
        let registry = OperationRegistry::new();
        let token = registry.start_operation("op-cancel").unwrap();
        assert_eq!(registry.state("op-cancel"), OperationState::Running);
        assert!(registry.cancel_operation("op-cancel"));
        assert!(token.is_cancelled());
        assert_eq!(registry.state("op-cancel"), OperationState::Cancelled);
        assert!(!registry.cancel_operation("op-unknown"));
        assert!(registry.start_operation("op-cancel").is_err());
        registry.finish_operation("op-cancel");
        assert_eq!(registry.state("op-cancel"), OperationState::Finished);
    }

    #[tokio::test]
    async fn cancelled_stream_stops_before_sending_next_chunk() {
        let registry = Arc::new(OperationRegistry::new());
        let token = registry.start_operation("op-stream").unwrap();
        let (sender, mut receiver) = mpsc::channel::<StreamChunk>(4);
        let cancelled_registry = Arc::clone(&registry);
        let producer = tokio::spawn(async move {
            sender
                .send(StreamChunk {
                    operation_id: "op-stream".to_string(),
                    delta: StreamDelta::Text("chunk-0".to_string()),
                })
                .await
                .unwrap();
            token.cancelled().await;
            cancelled_registry.finish_operation("op-stream");
        });
        assert_eq!(receiver.recv().await.unwrap().operation_id, "op-stream");
        assert!(registry.cancel_operation("op-stream"));
        producer.await.unwrap();
        assert!(receiver.try_recv().is_err());
    }

    #[test]
    fn error_text_redacts_authorization_and_known_secrets() {
        let secret = "sk-xiopus-private-key-9876543210";
        let raw = format!(
            "POST failed: Authorization: Bearer {secret} with api_key={secret}"
        );
        let sanitized = sanitize_error_text(&raw, Some(secret));
        assert!(!sanitized.contains(secret));
        assert!(!sanitized.contains("Bearer"));
        assert!(sanitized.contains("[REDACTED]"));
    }
}
