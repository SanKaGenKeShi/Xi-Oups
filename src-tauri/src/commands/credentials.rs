use serde::Serialize;

use crate::secrets;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSecretStatusPayload {
    pub provider_id: String,
    pub status: String,
    pub fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSecretMutationPayload {
    pub provider_id: String,
    pub status: String,
}

#[tauri::command]
pub fn set_provider_secret(
    provider_id: String,
    secret: String,
) -> Result<ProviderSecretMutationPayload, String> {
    crate::secrets::store_provider_secret(&provider_id, &secret)?;
    Ok(ProviderSecretMutationPayload {
        provider_id,
        status: "configured".to_string(),
    })
}

#[tauri::command]
pub fn delete_provider_secret(provider_id: String) -> Result<ProviderSecretMutationPayload, String> {
    crate::secrets::remove_provider_secret(&provider_id)?;
    Ok(ProviderSecretMutationPayload {
        provider_id,
        status: "missing".to_string(),
    })
}

/// 只向前端暴露配置状态与非敏感指纹，绝不返回密钥本体或 Authorization 头。
#[tauri::command]
pub fn get_provider_secret_status(provider_id: String) -> Result<ProviderSecretStatusPayload, String> {
    let status = crate::secrets::check_provider_secret_status(&provider_id)?;
    let fingerprint = crate::secrets::provider_secret_fingerprint(&provider_id)?;
    Ok(ProviderSecretStatusPayload {
        provider_id,
        status: match status {
            crate::secrets::ProviderSecretStatus::Configured => "configured",
            crate::secrets::ProviderSecretStatus::Missing => "missing",
        }
        .to_string(),
        fingerprint,
    })
}
