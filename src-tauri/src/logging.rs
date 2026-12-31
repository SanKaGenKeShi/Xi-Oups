use std::io::Write;
use std::path::Path;

use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{EnvFilter, fmt};
use tracing_appender::non_blocking::{NonBlocking, WorkerGuard};
use tracing_appender::rolling::{RollingFileAppender, Rotation};

const REDACTED: &str = "[REDACTED]";

/// 密钥等敏感片段在写入日志前统一替换为占位符，并折叠连续标记。
pub fn redact_sensitive_text(input: &str) -> String {
    let without_api_keys = replace_api_key_query_params(input);
    let without_authorization = replace_authorization_headers(&without_api_keys);
    let without_bearer = replace_bearer_tokens(&without_authorization);
    let without_named_headers = replace_named_secret_headers(&without_bearer);
    let without_sk = replace_sk_tokens(&without_named_headers);
    let without_bare_secrets = replace_long_bare_secrets(&without_sk);
    collapse_redacted_markers(&without_bare_secrets)
}

/// 防止调用方把完整正文塞进 tracing 字段；只保留体积与提示信息。
pub fn summarize_manuscript_text(input: &str) -> String {
    format!("[manuscript: {} chars omitted]", input.chars().count())
}

#[derive(Debug, Clone)]
pub struct SanitizedField {
    value: String,
}

impl SanitizedField {
    pub fn new(input: &str) -> Self {
        Self {
            value: redact_sensitive_text(input),
        }
    }

    pub fn manuscript(input: &str) -> Self {
        Self {
            value: summarize_manuscript_text(input),
        }
    }

    pub fn as_str(&self) -> &str {
        &self.value
    }
}

impl std::fmt::Display for SanitizedField {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.value)
    }
}

/// 日志行统一经脱敏 writer 落地，按 UTC 自然日轮转；WorkerGuard 常驻以排空队列。
pub fn initialize_logging(log_directory: &Path) -> Result<WorkerGuard, String> {
    std::fs::create_dir_all(log_directory).map_err(|error| error.to_string())?;
    let rolling_appender = RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("xiopus")
        .filename_suffix("log")
        .build(log_directory)
        .map_err(|error| error.to_string())?;
    let (writer, guard) = tracing_appender::non_blocking(rolling_appender);

    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,xiopus=debug"));

    // 重复安装时脱敏 writer 不会生效，返回错误而不是静默降级为无日志输出。
    tracing_subscriber::registry()
        .with(filter)
        .with(
            fmt::layer()
                .with_ansi(false)
                .with_target(true)
                .with_level(true)
                .with_writer(SanitizedMakeWriter { inner: writer }),
        )
        .try_init()
        .map_err(|error| format!("failed to install sanitized logging subscriber: {error}"))?;

    tracing::info!(log_directory = %log_directory.display(), "logging initialized");
    Ok(guard)
}

#[derive(Clone)]
struct SanitizedMakeWriter {
    inner: NonBlocking,
}

impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for SanitizedMakeWriter {
    type Writer = SanitizedLineWriter;

    fn make_writer(&'a self) -> Self::Writer {
        SanitizedLineWriter {
            inner: self.inner.make_writer(),
            buffer: Vec::new(),
        }
    }
}

struct SanitizedLineWriter {
    inner: <NonBlocking as tracing_subscriber::fmt::MakeWriter<'static>>::Writer,
    buffer: Vec<u8>,
}

impl Write for SanitizedLineWriter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.buffer.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Drop for SanitizedLineWriter {
    fn drop(&mut self) {
        let Ok(text) = std::str::from_utf8(&self.buffer) else {
            return;
        };
        let sanitized = redact_sensitive_text(text);
        if let Err(error) = self.inner.write_all(sanitized.as_bytes()) {
            eprintln!("cannot write log entry: {error}");
        }
    }
}

fn replace_api_key_query_params(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    let lower = input.to_ascii_lowercase();
    let parameter_names = [
        "api_key",
        "apikey",
        "api-token",
        "access_token",
    ];
    while cursor < input.len() {
        let mut found = None;
        for name in parameter_names {
            if let Some(offset) = lower[cursor..].find(name) {
                let position = cursor + offset;
                if found.is_none_or(|existing: (usize, usize)| position < existing.0) {
                    found = Some((position, name.len()));
                }
            }
        }
        let Some((position, name_len)) = found else {
            result.push_str(&input[cursor..]);
            break;
        };
        result.push_str(&input[cursor..position + name_len]);
        let after_name = position + name_len;
        let rest = &input[after_name..];
        let separator_len = rest.starts_with('=').then_some(1).or_else(|| {
            rest.starts_with(": ")
                .then_some(2)
                .or_else(|| rest.starts_with(':').then_some(1))
        });
        if let Some(separator_len) = separator_len {
            result.push_str(&rest[..separator_len]);
            let value_start = after_name + separator_len;
            let value_end = input[value_start..]
                .find(|character: char| {
                    character.is_whitespace()
                        || matches!(character, '&' | '"' | '\'' | ',' | ';' | ')')
                })
                .map_or(input.len(), |offset| value_start + offset);
            result.push_str(REDACTED);
            cursor = value_end;
        } else {
            cursor = after_name;
        }
    }
    result
}

fn replace_authorization_headers(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    let lower = input.to_ascii_lowercase();
    while let Some(offset) = lower[cursor..].find("authorization") {
        let position = cursor + offset;
        result.push_str(&input[cursor..position]);
        result.push_str("authorization");
        let after_name = position + "authorization".len();
        let rest = &input[after_name..];
        let separator_len = if rest.starts_with(": ") {
            2
        } else if rest.starts_with(':') {
            1
        } else if rest.starts_with('=') {
            1
        } else {
            0
        };
        if separator_len == 0 {
            cursor = after_name;
            continue;
        }
        result.push_str(&rest[..separator_len]);
        let value_start = after_name + separator_len;
        let value_end = input[value_start..]
            .find(|character: char| character == '\n' || character == '\r')
            .map_or(input.len(), |offset| value_start + offset);
        result.push_str(REDACTED);
        cursor = value_end;
    }
    result.push_str(&input[cursor..]);
    result
}

fn replace_named_secret_headers(input: &str) -> String {
    redact_named_header_values(input, &["x-api-key", "api-token", "api-key"])
}

fn redact_named_header_values(input: &str, header_names: &[&str]) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    let lower = input.to_ascii_lowercase();
    while cursor < input.len() {
        let mut found = None;
        for name in header_names {
            if let Some(offset) = lower[cursor..].find(name) {
                let position = cursor + offset;
                if found.is_none_or(|existing: (usize, usize)| position < existing.0) {
                    found = Some((position, name.len()));
                }
            }
        }
        let Some((position, name_len)) = found else {
            result.push_str(&input[cursor..]);
            break;
        };
        result.push_str(&input[cursor..position + name_len]);
        let after_name = position + name_len;
        let rest = &input[after_name..];
        let separator_len = if rest.starts_with(": ") {
            2
        } else if rest.starts_with(':') {
            1
        } else if rest.starts_with('=') {
            1
        } else {
            0
        };
        if separator_len == 0 {
            cursor = after_name;
            continue;
        }
        let value_start = after_name + separator_len;
        if input[value_start..].starts_with(REDACTED) {
            result.push_str(&rest[..separator_len]);
            result.push_str(REDACTED);
            cursor = value_start + REDACTED.len();
            continue;
        }
        result.push_str(&rest[..separator_len]);
        if input[value_start..].starts_with(REDACTED) {
            result.push_str(REDACTED);
            cursor = value_start + REDACTED.len();
            continue;
        }
        let quote = input.as_bytes().get(value_start).copied().filter(|byte| matches!(byte, b'"' | b'\''));
        let scan_start = value_start + usize::from(quote.is_some());
        let value_end = input[scan_start..]
            .find(|character: char| {
                character == '\n'
                    || character == '\r'
                    || (!quote.is_some() && matches!(character, ',' | ';' | '&'))
                    || (quote.is_some() && Some(character) == quote.map(char::from))
            })
            .map_or(input.len(), |offset| scan_start + offset);
        result.push_str(REDACTED);
        cursor = if let Some(quote_char) = quote {
            let after_quote = value_end + 1;
            result.push(quote_char as char);
            after_quote.min(input.len())
        } else {
            value_end
        };
    }
    result
}

fn replace_bearer_tokens(input: &str) -> String {
    replace_prefixed_tokens(input, "Bearer ", REDACTED)
}

fn replace_sk_tokens(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(offset) = input[cursor..].find("sk-") {
        let position = cursor + offset;
        let before = position.checked_sub(1).and_then(|index| input.as_bytes().get(index));
        let is_boundary = before.is_none_or(|byte| !byte.is_ascii_alphanumeric() && *byte != b'_');
        result.push_str(&input[cursor..position]);
        if !is_boundary {
            result.push_str("sk-");
            cursor = position + 3;
            continue;
        }
        let value_end = input[position + 3..]
            .find(|character: char| {
                character.is_whitespace()
                    || matches!(character, '"' | '\'' | ',' | ';' | ')' | ']' | '}' | '&')
            })
            .map_or(input.len(), |found| position + 3 + found);
        let token = &input[position..value_end];
        let is_key_shaped = token.len() >= 8
            && token[3..]
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'));
        if is_key_shaped {
            result.push_str(REDACTED);
        } else {
            result.push_str(token);
        }
        cursor = value_end;
    }
    result.push_str(&input[cursor..]);
    result
}

fn replace_prefixed_tokens(input: &str, prefix: &str, replacement: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    let lower = input.to_ascii_lowercase();
    let prefix_lower = prefix.to_ascii_lowercase();
    while let Some(offset) = lower[cursor..].find(&prefix_lower) {
        let position = cursor + offset;
        result.push_str(&input[cursor..position]);
        let after_prefix = position + prefix.len();
        let value_end = input[after_prefix..]
            .find(|character: char| {
                character.is_whitespace()
                    || matches!(character, '"' | '\'' | ',' | ';' | ')' | ']' | '}' | '&')
            })
            .map_or(input.len(), |found| after_prefix + found);
        let token = &input[position..value_end];
        let is_token_shaped = token.len() > prefix.len()
            && token[prefix.len()..]
                .chars()
                .all(|character| {
                    character.is_ascii_alphanumeric()
                        || matches!(character, '-' | '_' | '.' | '~')
                });
        if is_token_shaped {
            result.push_str(replacement);
        } else {
            result.push_str(token);
        }
        cursor = value_end;
    }
    result.push_str(&input[cursor..]);
    result
}

/// 无前缀的长凭据（自建网关 token）通常至少 24 位且混含大小写或数字，
/// 与 UUID、十六进制哈希及普通英文单词区分开，避免误伤正文摘要之外的常规日志。
fn replace_long_bare_secrets(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    let bytes = input.as_bytes();
    while cursor < bytes.len() {
        if !bytes[cursor].is_ascii_alphanumeric() {
            let character = input[cursor..].chars().next().expect("cursor is within UTF-8 boundary");
            result.push(character);
            cursor += character.len_utf8();
            continue;
        }
        let start = cursor;
        while cursor < bytes.len()
            && (bytes[cursor].is_ascii_alphanumeric() || matches!(bytes[cursor], b'-' | b'_' | b'.'))
        {
            cursor += 1;
        }
        let token = &input[start..cursor];
        let has_upper = token.bytes().any(|byte| byte.is_ascii_uppercase());
        let has_lower = token.bytes().any(|byte| byte.is_ascii_lowercase());
        let has_digit = token.bytes().any(|byte| byte.is_ascii_digit());
        let is_separator_free_word = token.len() >= 32 && has_lower && !has_digit && !has_upper;
        let is_mixed_credential = token.len() >= 24 && has_upper && has_lower && has_digit;
        let is_hex_credential = token.len() >= 32 && token.bytes().all(|byte| byte.is_ascii_hexdigit());
        if is_separator_free_word || is_mixed_credential || is_hex_credential {
            result.push_str(REDACTED);
        } else {
            result.push_str(token);
        }
    }
    result
}

fn collapse_redacted_markers(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;
    while let Some(offset) = input[cursor..].find(REDACTED) {
        let marker_end = cursor + offset + REDACTED.len();
        result.push_str(&input[cursor..marker_end]);
        cursor = marker_end;
        while input[cursor..].starts_with(REDACTED) {
            cursor += REDACTED.len();
        }
    }
    result.push_str(&input[cursor..]);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_sk_api_keys() {
        let input = "request failed for sk-ant-api03-abcdefghij1234567890 please retry";
        let sanitized = redact_sensitive_text(input);
        assert!(!sanitized.contains("sk-ant-api03"));
        assert_eq!(sanitized, "request failed for [REDACTED] please retry");
    }

    #[test]
    fn masks_bearer_and_authorization_headers() {
        let input =
            "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature\r\nhost: api.example.com";
        let sanitized = redact_sensitive_text(input);
        assert!(!sanitized.contains("eyJhbGciOiJIUzI1NiJ9"));
        assert!(sanitized.starts_with("authorization: [REDACTED]"));
        assert!(sanitized.contains("host: api.example.com"));
    }

    #[test]
    fn masks_api_key_query_parameters() {
        let input = "GET https://api.example.com/v1/chat?api_key=sk-1234567890abcdef&model=gpt-4.1";
        let sanitized = redact_sensitive_text(input);
        assert!(!sanitized.contains("sk-1234567890abcdef"));
        assert!(!sanitized.contains("api_key=sk"));
        assert!(sanitized.contains("&model=gpt-4.1"));
    }

    #[test]
    fn manuscript_summary_does_not_expose_user_text() {
        let manuscript = "沈砚把写着 sk-ant-api03-abcdefgh1234 的纸条塞进袖中";
        let field = SanitizedField::manuscript(manuscript);
        assert!(!field.as_str().contains("沈砚"));
        assert!(!field.as_str().contains("sk-ant"));
        assert_eq!(field.as_str(), "[manuscript: 39 chars omitted]");
    }

    #[test]
    fn sanitized_field_masks_nested_secrets() {
        let field = SanitizedField::new("error: {\"apiKey\":\"sk-proj-abcdefgh12345678\"}");
        assert!(!field.as_str().contains("sk-proj"));
        assert!(field.as_str().contains("[REDACTED]"));
    }

    #[test]
    fn masks_anthropic_x_api_key_and_gateway_api_token_headers() {
        let input = "x-api-key: sk-ant-api03-abcdefghij1234567890\r\napi-token: gw-9f8e7d6c5b4a3210fedcba9876543210\r\nmodel: claude-sonnet-4-6";
        let sanitized = redact_sensitive_text(input);
        assert!(!sanitized.contains("sk-ant-api03"));
        assert!(!sanitized.contains("gw-9f8e7d6c5b4a3210fedcba9876543210"));
        assert!(sanitized.starts_with("x-api-key: [REDACTED]"));
        assert!(sanitized.contains("api-token: [REDACTED]"));
        assert!(sanitized.contains("model: claude-sonnet-4-6"));
    }

    #[test]
    fn masks_unprefixed_long_bare_secrets() {
        let input = "gateway rejected credential aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1z";
        let sanitized = redact_sensitive_text(input);
        assert!(!sanitized.contains("aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1z"));
        assert_eq!(sanitized, "gateway rejected credential [REDACTED]");
    }

    #[test]
    fn initialize_logging_reports_second_subscriber_as_error() {
        let log_directory = std::env::temp_dir().join(format!("xiopus-log-init-test-{}", std::process::id()));
        let first = initialize_logging(&log_directory).expect("first install must succeed");
        let second = initialize_logging(&log_directory);
        assert!(second.is_err(), "duplicate subscriber installation must not silently succeed");
        drop(first);
    }

    #[test]
    fn non_secret_text_is_unchanged() {
        let input = "model claude-sonnet-4-6 saved 1200 tokens";
        assert_eq!(redact_sensitive_text(input), input);
    }
}
