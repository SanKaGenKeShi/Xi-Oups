use chrono::Utc;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, ipc::Channel, ipc::JavaScriptChannelId};

use crate::ai::{
    self, ChatMessage, ChatRequest, OperationRegistry, ProviderAdapter, ProviderProtocol,
    StreamChunk, StreamDelta,
};
use crate::db::{self, FileToIndexConsistencyCheck};
use crate::events::{self, AdoptionStatus, EventLogInput, EventSource};
use crate::files;
use crate::provider_runtime;
use crate::commands::search::HitStore;
use crate::commands::state::{CommandState, ScheduledCheckpointPolicy, SceneRow, candidate_project_directories, open_project_by_id, resolve_ai_autonomy_level, validate_stable_id};
use crate::usage::{self, UsageRecord};
use super::{CreationMode, ProjectSummaryPayload};

pub const AI_STATUS_EVENT_NAME: &str = "xiopus://ai/status";
pub(crate) const PROMPT_BOUNDARY_PREFIX: &str = "XIOPUS_MANUSCRIPT_BOUNDARY_";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AiTaskKind {
    ContinueWriting,
    ConsistencyReview,
    IncrementalFactExtraction,
    Summary,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartAiOperationArgs {
    operation_id: String,
    project_id: String,
    provider_id: String,
    task_kind: AiTaskKind,
    prompt: String,
    on_chunk_callback_id: u64,
    #[serde(default)]
    pub(crate) slot_id: Option<String>,
    #[serde(default)]
    base_url: Option<String>,
    #[serde(default)]
    autonomy_level: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartAiOperationResult {
    operation_id: String,
    accepted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelAiOperationArgs {
    operation_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelAiOperationResult {
    operation_id: String,
    cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamChunkPayload {
    operation_id: String,
    delta_text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamCompletionPayload {
    operation_id: String,
    reason: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AiStatusEventPayload {
    Started { operation_id: String },
    Completed { operation_id: String },
    Cancelled { operation_id: String },
    Failed { operation_id: String, error_message: String },
}

fn insert_zero_width_spaces(text: &str) -> String {
    let mut result = String::with_capacity(text.len() * 3);
    for character in text.chars() {
        result.push(character);
        result.push('\u{200B}');
    }
    result
}

pub(crate) fn neutralize_role_markers(text: &str) -> String {
    // 拆分控制标记与模板占位符，防止正文被解释成角色分隔符或二次渲染的模板。
    let inline_markers = [
        "[INST]",
        "[/INST]",
        "<<SYS>>",
        "</SYS>",
        "<|im_start|>",
        "<|im_end|>",
    ];
    let line_markers = [
        "Assistant:",
        "System:",
        "User:",
        "### Instruction",
        "### System",
        "### Assistant",
    ];
    let mut neutralized = text.to_string();
    for marker in inline_markers {
        if neutralized.contains(marker) {
            neutralized = neutralized.replace(marker, &insert_zero_width_spaces(marker));
        }
    }
    let mut lines = Vec::new();
    for line in neutralized.lines() {
        let trimmed = line.trim_start();
        let leading_bytes = line.len() - trimmed.len();
        let mut replaced = line.to_string();
        for marker in line_markers {
            if trimmed.starts_with(marker) {
                let split = leading_bytes + marker.len();
                replaced = format!(
                    "{}{}",
                    insert_zero_width_spaces(&line[..split]),
                    &line[split..]
                );
                break;
            }
        }
        lines.push(replaced);
    }
    let joined = lines.join("\n");
    let with_trailing_newline = if neutralized.ends_with('\n') {
        joined + "\n"
    } else {
        joined
    };
    with_trailing_newline
        .replace("{{", &format!("{{{}\u{200B}", "{"))
        .replace("}}", &format!("{}\u{200B}}}", "}"))
}

fn generate_prompt_boundary() -> String {
    // 用 UUIDv7 与进程号混合 16 字节，保证分隔符不会与用户正文碰撞。
    let process_byte = (std::process::id() & 0xFF) as u8;
    let mut hex = String::with_capacity(32);
    for index in 0..16 {
        let first = uuid::Uuid::now_v7();
        let second = uuid::Uuid::now_v7();
        let byte = first.as_bytes()[index] ^ second.as_bytes()[15 - index] ^ process_byte ^ (index as u8);
        hex.push_str(&format!("{byte:02X}"));
    }
    format!("{PROMPT_BOUNDARY_PREFIX}{hex}")
}

pub(crate) fn wrap_prompt_for_transport(prompt: &str) -> String {
    // 与 src/core/context/prompt-guard.ts 的 neutralizeRoleMarkers + 高熵分隔符包裹语义对齐。
    let delimiter = generate_prompt_boundary();
    let neutralized = neutralize_role_markers(prompt);
    format!("{delimiter}\n{neutralized}\n{delimiter}")
}

pub(crate) struct TaskSlotParameters {
    pub(crate) slot_id: &'static str,
    model_id: &'static str,
    pub(crate) max_output_tokens: u32,
    pub(crate) temperature: f32,
}

pub(crate) fn task_slot_parameters(slot_id: Option<&str>, task_kind: AiTaskKind) -> TaskSlotParameters {
    let requested = slot_id.unwrap_or_else(|| match task_kind {
        AiTaskKind::ContinueWriting => "continue-prose",
        AiTaskKind::ConsistencyReview => "long-form-review",
        AiTaskKind::IncrementalFactExtraction => "card-fact-extraction",
        AiTaskKind::Summary => "summary-extraction",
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
        _ => TaskSlotParameters {
            slot_id: "continue-prose",
            model_id: "claude-sonnet-4-6",
            max_output_tokens: 2048,
            temperature: 0.8,
        },
    }
}

pub(crate) fn load_scene_rows(
    connection: &Connection,
    project_id: &str,
    project_directory: &Path,
    scene_filter: Option<&HashSet<String>>,
) -> Result<Vec<SceneRow>, String> {
    let check: FileToIndexConsistencyCheck =
        db::check_file_to_index_consistency(connection, project_id, project_directory)
            .map_err(|cause| cause.to_string())?;
    if check.total_discrepancies() > 0 {
        files::rebuild_index_from_files(project_directory, project_id)
            .map_err(|cause| cause.to_string())?;
    }
    let mut statement = connection
        .prepare(
            "SELECT node_id, COALESCE(scene_file_relative_path, ''), narrative_order,
                    COALESCE(display_title, ''), updated_at
               FROM structure_nodes
              WHERE project_id = ?1 AND level_kind = 'scene'
              ORDER BY narrative_order, node_id",
        )
        .map_err(|cause| cause.to_string())?;
    let rows = statement
        .query_map([project_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .map_err(|cause| cause.to_string())?;
    let mut scenes = Vec::new();
    for row_result in rows {
        let (scene_id, relative_path, narrative_order, display_title, updated_at) =
            row_result.map_err(|cause| cause.to_string())?;
        if relative_path.is_empty() {
            continue;
        }
        if let Some(allowed) = scene_filter {
            if !allowed.contains(&scene_id) {
                continue;
            }
        }
        let body = files::read_scene_text(project_directory, &relative_path)
            .map_err(|cause| cause.to_string())?;
        scenes.push(SceneRow {
            scene_id,
            relative_path,
            narrative_order,
            display_title,
            body,
            updated_at,
        });
    }
    Ok(scenes)
}

pub(crate) fn append_human_scene_event(
    transaction: &rusqlite::Transaction<'_>,
    project_id: &str,
    scene_id: &str,
    summary: &str,
    idempotency_key: Option<String>,
) -> Result<(), String> {
    let event_input = EventLogInput {
        project_id: project_id.to_string(),
        entity_id: scene_id.to_string(),
        entity_type: "scene".to_string(),
        source: EventSource::Human,
        autonomy_level: "L0".to_string(),
        adoption_status: AdoptionStatus::NotApplicable,
        source_operation_id: None,
        summary: summary.to_string(),
        idempotency_key,
    };
    events::append_idempotent_event(transaction, &event_input)?;
    Ok(())
}

#[tauri::command]
pub fn list_projects() -> Result<Vec<ProjectSummaryPayload>, String> {
    let mut summaries = Vec::new();
    for (_, directory) in candidate_project_directories() {
        let connection = db::open_project_db(&directory).map_err(|cause| cause.to_string())?;
        let mut statement = connection
            .prepare(
                "SELECT project_id, title, creation_mode, default_format_preset_id, project_directory, updated_at
                   FROM projects ORDER BY updated_at DESC, project_id",
            )
            .map_err(|cause| cause.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                ))
            })
            .map_err(|cause| cause.to_string())?;
        for row_result in rows {
            let (project_id, title, creation_mode, default_format_preset_id, registered_directory, updated_at) =
                row_result.map_err(|cause| cause.to_string())?;
            let resolved_directory = if Path::new(&registered_directory).is_dir() {
                registered_directory
            } else {
                directory.to_string_lossy().into_owned()
            };
            summaries.push(ProjectSummaryPayload {
                project_id,
                title,
                creation_mode: CreationMode::from_text(&creation_mode)?,
                default_format_preset_id,
                project_directory: resolved_directory,
                updated_at,
            });
        }
    }
    summaries.sort_by(|left, right| right.updated_at.cmp(&left.updated_at).then(left.project_id.cmp(&right.project_id)));
    Ok(summaries)
}

fn select_model_for_provider(provider_id: &str, slot: &TaskSlotParameters) -> String {
    // 任务槽位给出模型偏好；provider 白名单只接收自身可用模型，避免把 Anthropic 模型名发往 OpenAI。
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

fn task_system_prompt(task_kind: AiTaskKind) -> &'static str {
    match task_kind {
        AiTaskKind::ContinueWriting => "你是小说续写助手，只输出建议文本，不直接修改正文。",
        AiTaskKind::ConsistencyReview => "你是设定一致性审校助手，只指出与卡片矛盾之处并附叙事锚点。",
        AiTaskKind::IncrementalFactExtraction => "你是身份事实抽取助手，只输出带叙事锚点的身份事实与状态变更。",
        AiTaskKind::Summary => "你是创作摘要助手，只输出简洁摘要，不推断性格与台词样本。",
    }
}

fn emit_status<R: Runtime>(app_handle: &AppHandle<R>, event: AiStatusEventPayload) {
    let _ = app_handle.emit(AI_STATUS_EVENT_NAME, event);
}

fn emit_failure<R: Runtime>(
    app_handle: &AppHandle<R>,
    channel: &Channel<serde_json::Value>,
    operation_id: &str,
    cause: String,
) {
    let sanitized = ai::sanitize_error_text(&cause, None);
    let reason = if sanitized == "operation cancelled" {
        "cancelled"
    } else {
        "failed"
    };
    let status = if reason == "cancelled" {
        AiStatusEventPayload::Cancelled { operation_id: operation_id.to_string() }
    } else {
        AiStatusEventPayload::Failed {
            operation_id: operation_id.to_string(),
            error_message: sanitized.clone(),
        }
    };
    emit_status(app_handle, status);
    if let Ok(completion) = serde_json::to_value(AiStreamCompletionPayload {
        operation_id: operation_id.to_string(),
        reason,
        error_message: (reason == "failed").then_some(sanitized),
    }) {
        let _ = channel.send(completion);
    }
}

fn append_stream_delta(
    channel: &Channel<serde_json::Value>,
    operation_id: &str,
    delta: StreamDelta,
    usage_record: &mut UsageRecord,
    price_table: &std::collections::BTreeMap<String, crate::usage::PriceTableEntry>,
) {
    match delta {
        StreamDelta::Text(text) | StreamDelta::Reasoning(text) => {
            if let Ok(payload) = serde_json::to_value(AiStreamChunkPayload {
                operation_id: operation_id.to_string(),
                delta_text: text,
            }) {
                let _ = channel.send(payload);
            }
        }
        StreamDelta::Usage(usage_json) => {
            // 兼容 OpenAI usage 与 Anthropic usage 两类字段；以最后到达的 usage 快照覆盖累计值。
            usage_record.input_tokens = usage_json
                .get("prompt_tokens")
                .or_else(|| usage_json.get("input_tokens"))
                .and_then(serde_json::Value::as_u64)
                .unwrap_or(usage_record.input_tokens);
            usage_record.output_tokens = usage_json
                .get("completion_tokens")
                .or_else(|| usage_json.get("output_tokens"))
                .and_then(serde_json::Value::as_u64)
                .unwrap_or(usage_record.output_tokens);
            usage_record.cache_read_tokens = usage_json
                .get("prompt_cache_hit_tokens")
                .or_else(|| usage_json.get("cache_read_input_tokens"))
                .or_else(|| usage_json.get("cached_tokens"))
                .and_then(serde_json::Value::as_u64)
                .unwrap_or(usage_record.cache_read_tokens);
            usage_record.cache_write_tokens = usage_json
                .get("cache_creation_input_tokens")
                .and_then(serde_json::Value::as_u64)
                .unwrap_or(usage_record.cache_write_tokens);
        }
        StreamDelta::Done { finish_reason } => {
            usage::compute_usage_cost(usage_record, price_table);
            let _ = finish_reason;
        }
    }
}

fn persist_usage_record(usage_record: &UsageRecord) {
    let encoded = match serde_json::to_string(usage_record) {
        Ok(text) => text,
        Err(_) => return,
    };
    if let Ok((mut connection, _)) = open_project_by_id(&usage_record.project_id) {
        if let Ok(transaction) = connection.transaction() {
            let _ = transaction.execute(
                "INSERT INTO settings(scope, key, value_json, updated_at, version)
                 VALUES ('usage', ?1, ?2, ?3, 1)
                 ON CONFLICT(scope, key) DO UPDATE SET
                    value_json = excluded.value_json,
                    updated_at = excluded.updated_at,
                    version = settings.version + 1",
                params![usage_record.operation_id, encoded, db::now_rfc3339()],
            );
            let _ = transaction.commit();
        }
    }
}

async fn run_ai_operation<R: Runtime>(
    app_handle: &AppHandle<R>,
    state: &CommandState,
    channel: &Channel<serde_json::Value>,
    endpoint: provider_runtime::ProviderEndpoint,
    operation_id: &str,
    project_id: &str,
    provider_id: &str,
    task_kind: AiTaskKind,
    slot: TaskSlotParameters,
    model: &str,
    wrapped_prompt: &str,
) {
    emit_status(app_handle, AiStatusEventPayload::Started { operation_id: operation_id.to_string() });
    let adapter = match provider_runtime::to_ai_adapter(&endpoint) {
        Ok(adapter) => adapter,
        Err(cause) => {
            emit_failure(app_handle, channel, operation_id, cause);
            return;
        }
    };
    let request = ChatRequest {
        operation_id: operation_id.to_string(),
        provider_id: provider_id.to_string(),
        model: model.to_string(),
        messages: vec![
            ChatMessage {
                role: "system".to_string(),
                content: task_system_prompt(task_kind).to_string(),
            },
            ChatMessage {
                role: "user".to_string(),
                content: wrapped_prompt.to_string(),
            },
        ],
        max_tokens: slot.max_output_tokens,
        temperature: Some(slot.temperature),
    };
    let price_table = usage::builtin_price_table();
    let mut usage_record = UsageRecord {
        operation_id: operation_id.to_string(),
        project_id: project_id.to_string(),
        task_slot: slot.slot_id.to_string(),
        provider_id: provider_id.to_string(),
        model_id: model.to_string(),
        recorded_at: Utc::now().to_rfc3339(),
        ..UsageRecord::default()
    };
    // 帧内多种 delta 逐一派发；reasoning/usage/done 不再被丢弃。
    let channel_ref = channel.clone();
    let result = ai::stream_chat_from_keyring(
        &state.http_client(),
        &adapter,
        &&state.registry_handle(),
        &request,
        |chunk: StreamChunk| {
            append_stream_delta(&channel_ref, &chunk.operation_id, chunk.delta, &mut usage_record, &price_table);
            std::future::ready(Ok(()))
        },
    )
    .await;
    usage::compute_usage_cost(&mut usage_record, &price_table);
    persist_usage_record(&usage_record);
    if result.is_ok() {
        emit_status(app_handle, AiStatusEventPayload::Completed { operation_id: operation_id.to_string() });
        if let Ok(completion) = serde_json::to_value(AiStreamCompletionPayload {
            operation_id: operation_id.to_string(),
            reason: "completed",
            error_message: None,
        }) {
            let _ = channel.send(completion);
        }
    } else {
        let cause = result.unwrap_err();
        emit_failure(app_handle, channel, operation_id, cause);
    }
    if let Ok((mut connection, _)) = open_project_by_id(project_id) {
        let autonomy_level = resolve_ai_autonomy_level(&connection, None);
        if let Ok(transaction) = connection.transaction() {
            let event_input = EventLogInput {
                project_id: project_id.to_string(),
                entity_id: operation_id.to_string(),
                entity_type: "ai_operation".to_string(),
                source: EventSource::Ai,
                autonomy_level,
                adoption_status: AdoptionStatus::Pending,
                source_operation_id: Some(operation_id.to_string()),
                summary: format!("AI 操作 {}：{}", slot.slot_id, provider_id),
                idempotency_key: Some(format!("ai-operation:{operation_id}")),
            };
            let _ = events::append_idempotent_event(&transaction, &event_input);
            let _ = transaction.commit();
        }
    }
}

#[tauri::command]
pub async fn start_ai_operation<R: Runtime>(
    app_handle: AppHandle<R>,
    state: tauri::State<'_, CommandState>,
    args: StartAiOperationArgs,
) -> Result<StartAiOperationResult, String> {
    validate_stable_id(&args.operation_id, "operationId")?;
    validate_stable_id(&args.project_id, "projectId")?;
    crate::secrets::validate_provider_id(&args.provider_id)?;
    let endpoint = provider_runtime::resolve_provider_endpoint(
        &args.provider_id,
        args.slot_id.as_deref(),
        match args.task_kind {
            AiTaskKind::ContinueWriting => provider_runtime::TaskKind::ContinueWriting,
            AiTaskKind::ConsistencyReview => provider_runtime::TaskKind::ConsistencyReview,
            AiTaskKind::IncrementalFactExtraction => provider_runtime::TaskKind::IncrementalFactExtraction,
            AiTaskKind::Summary => provider_runtime::TaskKind::Summary,
        },
        args.base_url.as_deref(),
        provider_runtime::CustomBaseUrlPolicy::default(),
    )?;
    let slot = task_slot_parameters(args.slot_id.as_deref(), args.task_kind);
    let model = select_model_for_provider(&args.provider_id, &slot);
    crate::secrets::check_provider_secret_status(&args.provider_id)?;
    // Tauri 2.13 的 JavaScriptChannelId::from_str 只识别 "__CHANNEL__:" 前缀。
    let channel_id = format!("__CHANNEL__:{}", args.on_chunk_callback_id);
    let javascript_channel_id: JavaScriptChannelId = channel_id
        .parse()
        .map_err(|_| "invalid onChunkCallbackId".to_string())?;
    let main_window = app_handle
        .get_webview_window("main")
        .ok_or("main webview not found")?;
    let stream_channel = javascript_channel_id.channel_on::<R, _>(main_window.as_ref().clone());
    let operation_id = args.operation_id.clone();
    let project_id = args.project_id.clone();
    let provider_id = args.provider_id.clone();
    let autonomy_level = args.autonomy_level.clone();
    let wrapped_prompt = wrap_prompt_for_transport(&args.prompt);
    let task_kind = args.task_kind;
    let operation_state: CommandState = CommandState {
        registry: state.registry_handle(),
        http_client: state.http_client(),
        hit_store: Mutex::new(HitStore::default()),
        external_watches: Mutex::new(BTreeMap::new()),
        scheduled_checkpoint_policy: Mutex::new(ScheduledCheckpointPolicy::default()),
        last_checkpoint_at: Mutex::new(None),
    };
    if let Ok((mut connection, _)) = open_project_by_id(&project_id) {
        let event_autonomy_level = resolve_ai_autonomy_level(&connection, autonomy_level.as_deref());
        if let Ok(transaction) = connection.transaction() {
            let event_input = EventLogInput {
                project_id: project_id.clone(),
                entity_id: operation_id.clone(),
                entity_type: "ai_operation".to_string(),
                source: EventSource::Ai,
                autonomy_level: event_autonomy_level,
                adoption_status: AdoptionStatus::Pending,
                source_operation_id: Some(operation_id.clone()),
                summary: format!("AI 操作请求：{} / {}", provider_id, slot.slot_id),
                idempotency_key: Some(format!("ai-operation-request:{operation_id}")),
            };
            let _ = events::append_idempotent_event(&transaction, &event_input);
            let _ = transaction.commit();
        }
    }
    tokio::spawn(async move {
        run_ai_operation(
            &app_handle,
            &operation_state,
            &stream_channel,
            endpoint,
            &operation_id,
            &project_id,
            &provider_id,
            task_kind,
            slot,
            &model,
            &wrapped_prompt,
        )
        .await;
    });
    Ok(StartAiOperationResult {
        operation_id: args.operation_id,
        accepted: true,
    })
}

#[tauri::command]
pub fn cancel_ai_operation(
    state: tauri::State<'_, CommandState>,
    args: CancelAiOperationArgs,
) -> CancelAiOperationResult {
    let _ = validate_stable_id(&args.operation_id, "operationId");
    let cancelled = state.registry_handle().cancel_operation(&args.operation_id);
    CancelAiOperationResult {
        operation_id: args.operation_id,
        cancelled,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ai_status_event_payload_serializes_camel_case_fields() {
        let started = serde_json::to_value(AiStatusEventPayload::Started {
            operation_id: "op-1".to_string(),
        })
        .expect("started must serialize");
        assert_eq!(started, serde_json::json!({"status": "started", "operationId": "op-1"}));
        let failed = serde_json::to_value(AiStatusEventPayload::Failed {
            operation_id: "op-1".to_string(),
            error_message: "boom".to_string(),
        })
        .expect("failed must serialize");
        assert_eq!(
            failed,
            serde_json::json!({"status": "failed", "operationId": "op-1", "errorMessage": "boom"})
        );
    }

    #[test]
    fn start_ai_operation_channel_id_matches_tauri_ipc_prefix() {
        let channel_id = format!("__CHANNEL__:{}", 42u64);
        let parsed: Result<JavaScriptChannelId, _> = channel_id.parse();
        assert!(parsed.is_ok(), "Tauri 2.13 JavaScriptChannelId must parse __CHANNEL__:<id>");
        assert!("__TAURI_CHANNEL__42".parse::<JavaScriptChannelId>().is_err());
    }

    #[test]
    fn start_ai_operation_endpoint_uses_strict_custom_base_url_validation() {
        let resolve = |custom: Option<&str>| {
            provider_runtime::resolve_provider_endpoint(
                "openai",
                None,
                provider_runtime::TaskKind::ContinueWriting,
                custom,
                provider_runtime::CustomBaseUrlPolicy::default(),
            )
        };
        assert!(resolve(Some("https://127.0.0.1:8443/v1?token=x")).is_err());
        assert!(resolve(Some("https://localhost./v1")).is_err());
        assert!(resolve(Some("https://[::1]/v1")).is_err());
        assert!(resolve(Some("https://user:pass@gateway.example.com/v1")).is_err());
        assert!(resolve(Some("https://gateway.example.com/v1#frag")).is_err());
        assert_eq!(
            resolve(Some("https://gateway.example.com:8443/v1")).as_ref().map(|endpoint| endpoint.base_url.as_str()),
            Ok("https://gateway.example.com:8443/v1")
        );
    }
}
