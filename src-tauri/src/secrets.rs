
use keyring::Entry;

pub const KEYRING_SERVICE_NAME: &str = "XiOpus";
const PROVIDER_ID_ALLOWED_CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-.:";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProviderSecretStatus {
    Configured,
    Missing,
}

pub fn validate_provider_id(provider_id: &str) -> Result<(), String> {
    if provider_id.is_empty() || provider_id.len() > 128 {
        return Err("invalid provider id".to_string());
    }
    if !provider_id
        .bytes()
        .all(|byte| PROVIDER_ID_ALLOWED_CHARS.contains(&byte))
    {
        return Err("invalid provider id".to_string());
    }
    Ok(())
}

pub fn sanitize_secret_error(error: &keyring::Error) -> String {
    let category = match error {
        keyring::Error::NoEntry => "credential not found",
        keyring::Error::NoStorageAccess(_) => "system credential store unavailable",
        keyring::Error::BadEncoding(_)
        | keyring::Error::BadDataFormat(_, _)
        | keyring::Error::BadStoreFormat(_) => "credential encoding invalid",
        keyring::Error::Ambiguous(_) => "ambiguous credential entry",
        keyring::Error::Invalid(_, _) | keyring::Error::TooLong(_, _) => "invalid credential input",
        keyring::Error::NoDefaultStore | keyring::Error::NotSupportedByStore(_) => {
            "platform credential store unavailable"
        }
        keyring::Error::PlatformFailure(_) => "platform credential store failure",
        other => {
            let _ = other;
            "credential operation failed"
        }
    };
    category.to_string()
}

fn entry_for_provider(provider_id: &str) -> Result<Entry, String> {
    validate_provider_id(provider_id)?;
    Entry::new(KEYRING_SERVICE_NAME, provider_id)
        .map_err(|cause| sanitize_secret_error(&cause))
}

/// 写入 provider 密钥后不返回、不记录，也不参与任何日志字段。
pub fn store_provider_secret(provider_id: &str, secret: &str) -> Result<(), String> {
    if secret.is_empty() {
        return Err("invalid secret".to_string());
    }
    let entry = entry_for_provider(provider_id)?;
    entry.set_password(secret).map_err(|cause| sanitize_secret_error(&cause))
}

/// 仅主进程内部读取，供 AI 请求装配 Authorization 头；不得经 IPC 暴露给前端。
pub fn load_provider_secret(provider_id: &str) -> Result<String, String> {
    let entry = entry_for_provider(provider_id)?;
    entry.get_password().map_err(|cause| sanitize_secret_error(&cause))
}

/// 删除凭据条目；不存在时幂等成功。
pub fn remove_provider_secret(provider_id: &str) -> Result<(), String> {
    let entry = entry_for_provider(provider_id)?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(cause) => Err(sanitize_secret_error(&cause)),
    }
}

/// 供前端查询的配置状态，只返回布尔语义，不携带任何凭据内容。
pub fn check_provider_secret_status(provider_id: &str) -> Result<ProviderSecretStatus, String> {
    match load_provider_secret(provider_id) {
        Ok(_) => Ok(ProviderSecretStatus::Configured),
        Err(message) if message == "credential not found" => Ok(ProviderSecretStatus::Missing),
        Err(message) => Err(message),
    }
}

pub fn provider_secret_fingerprint(provider_id: &str) -> Result<Option<String>, String> {
    let secret = match load_provider_secret(provider_id) {
        Ok(secret) => secret,
        Err(message) if message == "credential not found" => return Ok(None),
        Err(message) => return Err(message),
    };
    Ok(Some(format!("sha256:{}", &crate::db::sha256_hex(secret.as_bytes())[..12])))
}

/// 构造 AI 请求头时在主进程内临时使用，绝不把结果返回前端或写进日志。
pub fn build_authorization_header(provider_id: &str) -> Result<String, String> {
    let secret = load_provider_secret(provider_id)?;
    Ok(format!("Bearer {secret}"))
}

pub fn redact_secret_occurrences(message: &str, secret: &str) -> String {
    if secret.is_empty() {
        return message.to_string();
    }
    message.replace(secret, "[REDACTED]")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_id_validation_rejects_path_traversal_and_control_chars() {
        assert!(validate_provider_id("openai-main").is_ok());
        assert!(validate_provider_id("deepseek:v2.1").is_ok());
        assert!(validate_provider_id("").is_err());
        assert!(validate_provider_id("../admin").is_err());
        assert!(validate_provider_id("provider\nname").is_err());
        assert!(validate_provider_id(&"x".repeat(200)).is_err());
    }

    #[test]
    fn sanitized_errors_never_include_secret_material() {
        let secret = "sk-xiopus-secret-9f4b2c1d8e7a6053";
        let error = keyring::Error::PlatformFailure(format!("failed with token {secret}").into());
        let sanitized = sanitize_secret_error(&error);
        assert_eq!(sanitized, "platform credential store failure");
        assert!(!sanitized.contains("sk-xiopus-secret"));
        assert!(!sanitized.contains(&secret));
    }

    #[test]
    fn redaction_removes_secret_from_arbitrary_log_text() {
        let secret = "sk-very-sensitive-key-987654321";
        let log_line = format!("request failed for Authorization: Bearer {secret}");
        let redacted = redact_secret_occurrences(&log_line, secret);
        assert_eq!(redacted, "request failed for Authorization: Bearer [REDACTED]");
    }

    #[test]
    fn keyring_entry_uses_platform_backend_without_embedding_secrets() {
        // 该测试只验证凭据库后端在当前平台可构造，不写盘、不依赖真机凭据。
        let entry = entry_for_provider("xiopus-nonexistent-provider");
        assert!(entry.is_ok());
    }
}
