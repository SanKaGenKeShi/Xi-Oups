mod cards;
mod ai;
mod base64_codec;
mod commands;
mod db;
mod draft_recovery;
mod events;
mod external_watch;
mod files;
mod fts;
mod logging;
mod provider_runtime;
mod recovery;
mod secrets;
mod snapshot;
mod structure;
mod trash;
mod usage;
pub use logging::redact_sensitive_text as redact_panic_text;
use commands::{
    archive_project_backup, cancel_ai_operation, check_index_integrity, delete_provider_secret,
    export_manuscript_file, fetch_word_count, get_provider_secret_status,
    import_external_manuscript, list_project_snapshots, list_projects, list_unclean_drafts,
    load_project_structure, replace_manuscript, search_manuscript, set_provider_secret,
    start_ai_operation,
};
use rusqlite::{Connection, OptionalExtension};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendConnectionStatus {
    connected: bool,
    backend_version: &'static str,
}

#[tauri::command]
fn fetch_sqlite_compile_options() -> Result<Vec<String>, String> {
    let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("PRAGMA compile_options")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
fn check_backend_connection() -> BackendConnectionStatus {
    BackendConnectionStatus {
        connected: true,
        backend_version: env!("CARGO_PKG_VERSION"),
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectSummaryPayload {
    project_id: String,
    title: String,
    creation_mode: String,
    project_directory: String,
    default_format_preset_id: String,
}

fn create_project_with_root(
    parent_directory: &str,
    title: String,
    creation_mode: String,
    default_format_preset_id: Option<String>,
) -> Result<ProjectSummaryPayload, String> {
    let resolved_parent = if parent_directory.trim().is_empty() {
        app_data_directory().join("projects")
    } else {
        std::path::PathBuf::from(parent_directory)
    };
    let directory_name = format!("xiopus-{}", db::new_stable_id());
    let project_id = db::new_stable_id();
    let metadata = files::ProjectMetadataFile {
        project_id: project_id.clone(),
        title: title.clone(),
        creation_mode: creation_mode.clone(),
        default_format_preset_id: default_format_preset_id.unwrap_or_else(|| "film-screenplay".to_string()),
        ..Default::default()
    };
    let project_directory = files::initialize_project_layout(
        &resolved_parent,
        &directory_name,
        &metadata,
    )
    .map_err(|cause| cause.to_string())?;
    let connection = db::open_project_db(&project_directory).map_err(|cause| cause.to_string())?;
    db::upsert_project(
        &connection,
        &metadata.project_id,
        &metadata.title,
        &metadata.creation_mode,
        &metadata.default_format_preset_id,
        &project_directory,
    )
    .map_err(|cause| cause.to_string())?;
    Ok(ProjectSummaryPayload {
        project_id,
        title,
        creation_mode,
        project_directory: project_directory.to_string_lossy().into_owned(),
        default_format_preset_id: metadata.default_format_preset_id,
    })
}

#[tauri::command]
fn create_project(
    state: tauri::State<'_, std::sync::Arc<commands::CommandState>>,
    title: String,
    creation_mode: String,
    parent_directory: String,
    default_format_preset_id: Option<String>,
) -> Result<ProjectSummaryPayload, String> {
    let resolved_parent = if parent_directory.trim().is_empty() {
        state.default_projects_root()
    } else {
        std::path::PathBuf::from(&parent_directory)
    };
    create_project_with_root(
        &resolved_parent.to_string_lossy(),
        title,
        creation_mode,
        default_format_preset_id,
    )
}

#[tauri::command]
fn load_scene_text(project_directory: String, scene_relative_path: String) -> Result<String, String> {
    files::read_scene_text(std::path::Path::new(&project_directory), &scene_relative_path)
        .map_err(|cause| cause.to_string())
}

fn app_data_directory() -> std::path::PathBuf {
    std::env::var("XIOPUS_DATA_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir().join("xiopus-logs"))
}

fn resolve_recovery_data_directory(data_directory: &str) -> std::path::PathBuf {
    let trimmed = data_directory.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == "./" || trimmed == ".\\" {
        app_data_directory()
    } else {
        std::path::PathBuf::from(trimmed)
    }
}

fn write_dirty_marker_safely(project_id: &str, scene_relative_path: &str, content_hash: &str) {
    if let Err(cause) = recovery::mark_scene_dirty(
        &app_data_directory(),
        project_id,
        scene_relative_path,
        content_hash,
        &db::now_rfc3339(),
    ) {
        // 标记失败不影响正文落盘；日志只含脱敏后的错误类别，不含正文或凭据。
        tracing::warn!(
            "dirty marker unavailable: {}",
            logging::redact_sensitive_text(&cause.to_string())
        );
    }
}

fn clear_dirty_marker_safely(scene_relative_path: &str) {
    if let Err(cause) = recovery::clear_scene_dirty(&app_data_directory(), scene_relative_path) {
        tracing::warn!(
            "dirty marker clear unavailable: {}",
            logging::redact_sensitive_text(&cause.to_string())
        );
    }
}

#[tauri::command]
fn clear_dirty_marker(scene_relative_path: String) -> Result<bool, String> {
    recovery::clear_scene_dirty(&app_data_directory(), &scene_relative_path)
        .map_err(|cause| cause.to_string())
}

fn save_scene_text_with_state(
    state: &commands::CommandState,
    project_directory: String,
    project_id: String,
    scene_id: String,
    scene_relative_path: String,
    text: String,
) -> Result<String, String> {
    let directory = std::path::Path::new(&project_directory);
    let content_hash = db::sha256_hex(text.as_bytes());
    let scene_path = files::resolve_scene_path(directory, &scene_relative_path)
        .map_err(|cause| cause.to_string())?;
    if text.is_empty() {
        let mut connection = db::open_project_db(directory).map_err(|cause| cause.to_string())?;
        let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
        transaction.execute(
            "DELETE FROM scene_fts WHERE project_id = ?1 AND scene_id = ?2",
            rusqlite::params![project_id, scene_id],
        ).map_err(|cause| cause.to_string())?;
        transaction.execute(
            "DELETE FROM scene_bigram_fallback WHERE scene_id = ?1",
            [&scene_id],
        ).map_err(|cause| cause.to_string())?;
        transaction.execute(
            "DELETE FROM structure_nodes WHERE node_id = ?1 AND project_id = ?2",
            rusqlite::params![project_id, scene_id],
        ).map_err(|cause| cause.to_string())?;
        transaction.commit().map_err(|cause| cause.to_string())?;
        if scene_path.exists() {
            std::fs::remove_file(&scene_path).map_err(|cause| cause.to_string())?;
        }
        clear_dirty_marker_safely(&scene_relative_path);
        state.update_external_watch_baseline(directory, &scene_relative_path, None);
        return Ok(content_hash);
    }
    // Source text is committed atomically first; the short DB transaction never wraps AI calls.
    files::write_scene_text(directory, &scene_relative_path, &text)
        .map_err(|cause| cause.to_string())?;
    let mut connection = db::open_project_db(directory).map_err(|cause| cause.to_string())?;
    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    db::upsert_scene_projection(&transaction, &project_id, &scene_id, &scene_relative_path, &text, &content_hash)
        .map_err(|cause| cause.to_string())?;
    let version = events::next_entity_version(&transaction, &project_id, &scene_id)
        .map_err(|cause| cause.to_string())?;
    db::append_event_log(
        &transaction,
        &project_id,
        &scene_id,
        "scene",
        version,
        "human",
        "L1",
        "accepted",
        None,
        "保存场景正文",
    )
    .map_err(|cause| cause.to_string())?;
    transaction.commit().map_err(|cause| cause.to_string())?;
    write_dirty_marker_safely(&project_id, &scene_relative_path, &content_hash);
    state.update_external_watch_baseline(directory, &scene_relative_path, Some(&content_hash));
    refresh_external_watch_baseline_from_disk(state, directory);
    Ok(content_hash)
}

fn refresh_external_watch_baseline_from_disk(
    state: &commands::CommandState,
    project_directory: &std::path::Path,
) {
    if !state.has_external_watch(project_directory) {
        return;
    }
    let Ok(files) = db::list_scene_files(project_directory) else {
        return;
    };
    for (relative_path, scene_path) in files {
        if let Ok(body) = std::fs::read_to_string(&scene_path) {
            let hash = db::sha256_hex(body.as_bytes());
            state.update_external_watch_baseline(project_directory, &relative_path, Some(&hash));
        }
    }
}

#[tauri::command]
fn save_scene_text(
    state: tauri::State<'_, std::sync::Arc<commands::CommandState>>,
    project_directory: String,
    project_id: String,
    scene_id: String,
    scene_relative_path: String,
    text: String,
) -> Result<String, String> {
    save_scene_text_with_state(
        &state,
        project_directory,
        project_id,
        scene_id,
        scene_relative_path,
        text,
    )
}

#[tauri::command]
fn create_snapshot(
    project_directory: String,
    project_id: String,
    scene_id: String,
    label: Option<String>,
    reason: Option<String>,
) -> Result<snapshot::SnapshotCreationResult, String> {
    let parsed_reason = match reason.as_deref() {
        Some("before_autosave") => snapshot::SnapshotReason::BeforeAutosave,
        Some("before_ai_acceptance") => snapshot::SnapshotReason::BeforeAiAcceptance,
        Some("before_restore") => snapshot::SnapshotReason::BeforeRestore,
        _ => snapshot::SnapshotReason::Manual,
    };
    let directory = std::path::Path::new(&project_directory);
    let connection = db::open_project_db(directory).map_err(|cause| cause.to_string())?;
    let relative_path = snapshot::resolve_scene_relative_path(&connection, &project_id, &scene_id)
        .map_err(|cause| cause.to_string())?;
    let current_body = files::read_scene_text(directory, &relative_path)
        .map_err(|cause| cause.to_string())?;
    snapshot::create_snapshot_for_project(
        directory,
        &project_id,
        &scene_id,
        &current_body,
        label.as_deref(),
        parsed_reason,
    )
    .map_err(|cause| cause.to_string())
}

#[tauri::command]
fn restore_snapshot(
    project_directory: String,
    project_id: String,
    snapshot_id: String,
) -> Result<usize, String> {
    let directory = std::path::Path::new(&project_directory);
    let connection = db::open_project_db(directory).map_err(|cause| cause.to_string())?;
    let record = snapshot::load_snapshot_record(&connection, &project_id, &snapshot_id)
        .map_err(|cause| cause.to_string())?
        .ok_or_else(|| "snapshot not found".to_string())?;
    let body = snapshot::read_snapshot_body(directory, &record).map_err(|cause| cause.to_string())?;
    let relative_path = snapshot::resolve_scene_relative_path(&connection, &project_id, &record.scene_id)
        .map_err(|cause| cause.to_string())?;
    files::write_scene_text(directory, &relative_path, &body).map_err(|cause| cause.to_string())?;
    let mut mutable_connection = connection;
    let transaction = mutable_connection.transaction().map_err(|cause| cause.to_string())?;
    let content_hash = db::sha256_hex(body.as_bytes());
    db::upsert_scene_projection(&transaction, &project_id, &record.scene_id, &relative_path, &body, &content_hash)
        .map_err(|cause| cause.to_string())?;
    events::append_idempotent_event(
        &transaction,
        &events::EventLogInput {
            project_id: project_id.clone(),
            entity_id: record.scene_id.clone(),
            entity_type: "scene".to_string(),
            source: events::EventSource::Human,
            autonomy_level: "L1".to_string(),
            adoption_status: events::AdoptionStatus::NotApplicable,
            source_operation_id: None,
            summary: format!("回退到快照 {snapshot_id}"),
            idempotency_key: Some(format!("restore-snapshot:{snapshot_id}")),
        },
    )
    .map_err(|cause| cause.to_string())?;
    transaction.commit().map_err(|cause| cause.to_string())?;
    write_dirty_marker_safely(&project_id, &relative_path, &content_hash);
    Ok(1)
}

#[tauri::command]
fn save_project_structure(
    project_id: String,
    nodes: Vec<crate::structure::StructureNodeInput>,
) -> Result<u32, String> {
    crate::structure::save_project_structure(project_id, nodes)
}

#[tauri::command]
fn list_trash_entries(project_id: String) -> Result<Vec<trash::TrashEntry>, String> {
    trash::list_trash_entries(&project_id)
}

#[tauri::command]
fn soft_delete_scene(
    project_id: String,
    original_relative_path: String,
) -> Result<trash::TrashEntry, String> {
    trash::soft_delete_scene(&project_id, &original_relative_path)
}

#[tauri::command]
fn restore_from_trash(project_id: String, trash_id: String) -> Result<trash::TrashEntry, String> {
    trash::restore_from_trash(&project_id, &trash_id)
}

#[tauri::command]
fn purge_expired_trash(
    project_id: String,
    retention_days: Option<u64>,
) -> Result<trash::TrashRetentionReport, String> {
    let days = retention_days.unwrap_or(trash::DEFAULT_TRASH_RETENTION_DAYS);
    trash::purge_expired_trash(&project_id, days, std::time::SystemTime::now())
}

#[tauri::command]
fn check_external_scene_changes(
    project_directory: String,
    expected_hashes: std::collections::BTreeMap<String, String>,
) -> Result<Vec<external_watch::ExternalSceneChangeEvent>, String> {
    external_watch::poll_external_scene_changes(
        std::path::Path::new(&project_directory),
        &expected_hashes,
    )
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ProviderConnectionResult {
    connected: bool,
    provider_id: String,
    status_message: String,
    latency_ms: Option<u64>,
}

/// Validates the target path and writes decoded export bytes atomically without logging content.
#[tauri::command]
fn export_manuscript_file_bytes(
    target_path: String,
    content_base64: String,
) -> Result<String, String> {
    let target = std::path::Path::new(&target_path);
    if target_path.is_empty()
        || target_path.contains('\0')
        || target_path.contains("..")
        || target.is_dir()
        || target.file_name().is_none()
    {
        return Err("invalid export target path".to_string());
    }
    let bytes = base64_codec::decode_strict_base64(&content_base64)?;
    if bytes.is_empty() {
        return Err("empty export content".to_string());
    }
    files::write_atomic_bytes(target, &bytes).map_err(|cause| cause.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

// 仅落盘 HTML 载荷，不生成 PDF 二进制；PDF 由系统打印对话框另存，避免伪造导出结果。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PrintableHtmlPayloadResult {
    output_path: String,
    html_bytes: usize,
    produced_pdf: bool,
}

#[tauri::command]
fn save_printable_html_payload(
    html: String,
    output_path: String,
) -> Result<PrintableHtmlPayloadResult, String> {
    let trimmed_html = html.trim();
    if trimmed_html.is_empty() {
        return Err("empty printable html payload".to_string());
    }
    if !trimmed_html.to_ascii_lowercase().contains("<html") {
        return Err("printable html payload must be an html document".to_string());
    }
    let target = std::path::Path::new(&output_path);
    if output_path.is_empty()
        || output_path.contains('\0')
        || output_path.contains("..")
        || target.is_dir()
        || target.file_name().is_none()
        || !matches!(
            target.extension().and_then(|extension| extension.to_str()),
            Some("html" | "htm")
        )
    {
        return Err("invalid printable html target path".to_string());
    }
    files::write_atomic_text(target, &html).map_err(|cause| cause.to_string())?;
    Ok(PrintableHtmlPayloadResult {
        output_path: target.to_string_lossy().into_owned(),
        html_bytes: html.len(),
        produced_pdf: false,
    })
}

fn printable_html_script(html: &str) -> Result<String, String> {
    if html.trim().is_empty() {
        return Err("empty printable html payload".to_string());
    }
    let escaped = serde_json::to_string(html).map_err(|cause| cause.to_string())?;
    Ok(format!(
        "(() => {{ const printable = document.createElement('iframe'); \
         printable.style.position = 'fixed'; printable.style.right = '0'; \
         printable.style.bottom = '0'; printable.style.width = '0'; \
         printable.style.height = '0'; printable.style.border = '0'; \
         printable.srcdoc = {escaped}; \
         printable.onload = () => {{ printable.contentWindow.focus(); \
         printable.contentWindow.print(); printable.remove(); }}; \
         document.body.appendChild(printable); return true; }})()"
    ))
}

#[tauri::command]
fn print_printable_html(window: tauri::WebviewWindow, html: String) -> Result<bool, String> {
    let script = printable_html_script(&html)?;
    window
        .eval(&script)
        .map_err(|cause| cause.to_string())?;
    Ok(true)
}

#[tauri::command]
async fn test_provider_connection(
    provider_id: String,
    custom_base_url: Option<String>,
) -> Result<ProviderConnectionResult, String> {
    let endpoint = provider_runtime::resolve_provider_endpoint(
        &provider_id,
        None,
        provider_runtime::TaskKind::ContinueWriting,
        custom_base_url.as_deref(),
        provider_runtime::CustomBaseUrlPolicy::default(),
    )?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|cause| provider_runtime::sanitize_connectivity_error(&cause.to_string(), ""))?;
    let started_at = std::time::Instant::now();
    let outcome = provider_runtime::test_provider_connectivity(&client, &endpoint).await;
    let latency_ms = Some(started_at.elapsed().as_millis() as u64);
    Ok(ProviderConnectionResult {
        connected: outcome.connected,
        provider_id,
        status_message: provider_runtime::sanitize_connectivity_error(&outcome.message, ""),
        latency_ms,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DraftRecoveryCandidatePayload {
    project_id: String,
    scene_relative_path: String,
    marked_at: String,
    status: &'static str,
    current_hash: Option<String>,
    marker_hash: String,
}

#[tauri::command]
fn list_draft_recovery_candidates(
    data_directory: String,
) -> Result<Vec<DraftRecoveryCandidatePayload>, String> {
    let candidates = draft_recovery::collect_draft_recovery_candidates(
        &resolve_recovery_data_directory(&data_directory),
    )?;
    Ok(candidates
        .into_iter()
        .map(|candidate| DraftRecoveryCandidatePayload {
            project_id: candidate.project_id,
            scene_relative_path: candidate.scene_relative_path,
            marked_at: candidate.marked_at,
            status: match candidate.status {
                draft_recovery::DraftRecoveryStatus::Unchanged => "unchanged",
                draft_recovery::DraftRecoveryStatus::Modified => "modified",
                draft_recovery::DraftRecoveryStatus::Missing => "missing",
                draft_recovery::DraftRecoveryStatus::Conflict => "conflict",
            },
            current_hash: candidate.current_hash,
            marker_hash: candidate.marker_hash,
        })
        .collect())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RetentionReportPayload {
    removed_count: usize,
    remaining_count: usize,
    removed_snapshot_ids: Vec<String>,
}

#[tauri::command]
fn apply_snapshot_retention_policy(
    project_id: String,
    max_count_per_scene: Option<u32>,
    retain_days: Option<u32>,
    keep_locked: Option<bool>,
) -> Result<RetentionReportPayload, String> {
    let (mut connection, project_directory) = commands::open_project_by_id(&project_id)?;
    let keep_locked = keep_locked.unwrap_or(true);
    let retain_days = retain_days.unwrap_or(90);
    let max_count_per_scene = max_count_per_scene.unwrap_or(20) as usize;
    let now = chrono::Utc::now();
    let mut statement = connection
        .prepare(
            "SELECT snapshot_id, scene_id, content_hash, is_locked, reason, created_at
               FROM snapshots WHERE project_id = ?1
              ORDER BY created_at DESC, rowid DESC",
        )
        .map_err(|cause| cause.to_string())?;
    let rows = statement
        .query_map([&project_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)? != 0,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, String>(5)?,
            ))
        })
        .map_err(|cause| cause.to_string())?;
    let mut records = Vec::new();
    for row in rows {
        records.push(row.map_err(|cause| cause.to_string())?);
    }
    drop(statement);

    let mut candidate_ids = std::collections::HashSet::new();
    let mut content_hashes_by_id = std::collections::HashMap::new();
    let age_limit = now - chrono::Duration::days(i64::from(retain_days));
    let mut index_by_scene: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
    for (snapshot_id, scene_id, content_hash, is_locked, reason, created_at) in &records {
        let kept_count = *index_by_scene.entry(scene_id.as_str()).or_insert(0);
        if (keep_locked && *is_locked) || reason.as_deref() == Some("before_restore") {
            index_by_scene.insert(scene_id.as_str(), kept_count + 1);
            continue;
        }
        let is_expired = created_at
            .parse::<chrono::DateTime<chrono::Utc>>()
            .ok()
            .is_some_and(|created| created < age_limit);
        if kept_count >= max_count_per_scene || is_expired {
            content_hashes_by_id.insert(snapshot_id.clone(), content_hash.clone());
            candidate_ids.insert(snapshot_id.clone());
        } else {
            index_by_scene.insert(scene_id.as_str(), kept_count + 1);
        }
    }

    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    let mut removed_ids = Vec::new();
    for snapshot_id in &candidate_ids {
        transaction
            .execute(
                "DELETE FROM snapshots WHERE project_id = ?1 AND snapshot_id = ?2",
                [&project_id, snapshot_id],
            )
            .map_err(|cause| cause.to_string())?;
        if let Some(content_hash) = content_hashes_by_id.get(snapshot_id) {
            let remaining_references: i64 = transaction
                .query_row(
                    "SELECT COUNT(*) FROM snapshots WHERE content_hash = ?1",
                    [content_hash],
                    |row| row.get(0),
                )
                .map_err(|cause| cause.to_string())?;
            if remaining_references == 0 {
                let content_path = snapshot::snapshots_directory(&project_directory)
                    .join(format!("{content_hash}.zst"));
                if content_path.exists() {
                    std::fs::remove_file(&content_path).map_err(|cause| cause.to_string())?;
                }
            }
        }
        removed_ids.push(snapshot_id.clone());
    }
    transaction.commit().map_err(|cause| cause.to_string())?;
    let remaining: i64 = connection
        .query_row("SELECT COUNT(*) FROM snapshots WHERE project_id = ?1", [&project_id], |row| row.get(0))
        .map_err(|cause| cause.to_string())?;
    Ok(RetentionReportPayload {
        removed_count: removed_ids.len(),
        remaining_count: remaining as usize,
        removed_snapshot_ids: removed_ids,
    })
}

#[tauri::command]
fn set_snapshot_lock(project_id: String, snapshot_id: String, locked: bool) -> Result<bool, String> {
    let (mut connection, _) = commands::open_project_by_id(&project_id)?;
    let changed = connection
        .execute(
            "UPDATE snapshots SET is_locked = ?1 WHERE project_id = ?2 AND snapshot_id = ?3",
            rusqlite::params![if locked { 1 } else { 0 }, project_id, snapshot_id],
        )
        .map_err(|cause| cause.to_string())?;
    Ok(changed > 0)
}

fn is_valid_manifest_hash(manifest_hash: &str) -> bool {
    manifest_hash.len() == 64 && manifest_hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CardSnapshotPayload {
    manifest_hash: String,
    file_count: usize,
}

#[tauri::command]
fn create_card_snapshot(project_id: String) -> Result<CardSnapshotPayload, String> {
    let (_, project_directory) = commands::open_project_by_id(&project_id)?;
    let created = snapshot::create_card_snapshot(&project_directory)
        .map_err(|cause| cause.to_string())?;
    Ok(CardSnapshotPayload {
        manifest_hash: created.manifest_hash,
        file_count: created.file_count,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RestoreCardSnapshotPayload {
    manifest_hash: String,
    file_count: usize,
    before_restore_manifest_hash: String,
}

#[tauri::command]
fn restore_card_snapshot(
    project_id: String,
    manifest_hash: String,
) -> Result<RestoreCardSnapshotPayload, String> {
    if !is_valid_manifest_hash(&manifest_hash) {
        return Err("invalid card snapshot manifest hash: expected 64-char hex".to_string());
    }
    let (_, project_directory) = commands::open_project_by_id(&project_id)?;
    let before_restore_manifest_hash = snapshot::archive_card_files_before_restore(&project_directory)
        .map_err(|cause| cause.to_string())?;
    let restored = snapshot::restore_card_snapshot(&project_directory, &manifest_hash)
        .map_err(|cause| cause.to_string())?;
    Ok(RestoreCardSnapshotPayload {
        manifest_hash: manifest_hash.to_ascii_lowercase(),
        file_count: restored.files.len(),
        before_restore_manifest_hash,
    })
}

#[tauri::command]
fn list_project_event_log(
    project_id: String,
    limit: Option<u32>,
) -> Result<Vec<events::EventLogEntry>, String> {
    let (connection, _) = commands::open_project_by_id(&project_id)?;
    let bounded_limit = limit.unwrap_or(200).clamp(1, 500) as i64;
    events::list_project_event_log(&connection, &project_id, bounded_limit)
        .map_err(|cause| cause.to_string())
}

fn get_scheduled_checkpoint_policy_with_state(
    state: &commands::CommandState,
) -> commands::ScheduledCheckpointPolicy {
    state.scheduled_checkpoint_policy()
}

fn set_scheduled_checkpoint_policy_with_state(
    state: &commands::CommandState,
    enabled: bool,
    interval_minutes: u32,
    only_when_scene_dirty: Option<bool>,
    exclude_locked_snapshots: Option<bool>,
) -> Result<commands::ScheduledCheckpointPolicy, String> {
    if interval_minutes == 0 || interval_minutes > 1440 {
        return Err("invalid scheduled checkpoint interval: expected 1..=1440 minutes".to_string());
    }
    let policy = commands::ScheduledCheckpointPolicy {
        enabled,
        interval_minutes,
        only_when_scene_dirty: only_when_scene_dirty.unwrap_or(true),
        exclude_locked_snapshots: exclude_locked_snapshots.unwrap_or(true),
    };
    state.set_scheduled_checkpoint_policy(policy);
    Ok(policy)
}

#[tauri::command]
fn get_scheduled_checkpoint_policy(
    state: tauri::State<'_, std::sync::Arc<commands::CommandState>>,
) -> commands::ScheduledCheckpointPolicy {
    get_scheduled_checkpoint_policy_with_state(&state)
}

#[tauri::command]
fn set_scheduled_checkpoint_policy(
    state: tauri::State<'_, std::sync::Arc<commands::CommandState>>,
    enabled: bool,
    interval_minutes: u32,
    only_when_scene_dirty: Option<bool>,
    exclude_locked_snapshots: Option<bool>,
) -> Result<commands::ScheduledCheckpointPolicy, String> {
    set_scheduled_checkpoint_policy_with_state(
        &state,
        enabled,
        interval_minutes,
        only_when_scene_dirty,
        exclude_locked_snapshots,
    )
}

fn start_scheduled_checkpoint_worker<R: tauri::Runtime>(app_handle: &tauri::AppHandle<R>) {
    use tauri::Manager;

    let worker_state = app_handle
        .try_state::<std::sync::Arc<commands::CommandState>>()
        .map(|shared| std::sync::Arc::clone(shared.inner()));
    let Some(worker_state) = worker_state else {
        return;
    };
    let stop_flag = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let worker_stop_flag = std::sync::Arc::clone(&stop_flag);
    std::thread::spawn(move || {
        while !worker_stop_flag.load(std::sync::atomic::Ordering::Relaxed) {
            commands::run_scheduled_checkpoint_pass(&worker_state);
            std::thread::sleep(std::time::Duration::from_secs(10));
        }
    });
    app_handle.manage(commands::ScheduledCheckpointWorkerHandle { stop_flag });
}

fn start_external_watches_for_app<R: tauri::Runtime>(app_handle: &tauri::AppHandle<R>) {
    use tauri::{Emitter, Manager};

    let Some(state) = app_handle
        .try_state::<std::sync::Arc<commands::CommandState>>()
        .map(|shared| std::sync::Arc::clone(shared.inner()))
    else {
        return;
    };
    for project_directory in commands::candidate_project_directories().into_values() {
        let baseline = state.scene_hash_baseline(&project_directory);
        let callback_state = std::sync::Arc::clone(&state);
        let event_handle = app_handle.clone();
        let watch_handle = external_watch::start_external_watch(
            project_directory.clone(),
            baseline,
            move |event| {
                // 只写脱敏后的路径与状态并 emit；外部变更的正文确认与回退由人工裁决。
                let status_label = match event.status {
                    external_watch::ExternalSceneChangeKind::Unchanged => "unchanged",
                    external_watch::ExternalSceneChangeKind::Modified => "modified",
                    external_watch::ExternalSceneChangeKind::Missing => "missing",
                };
                tracing::warn!(
                    external_change = status_label,
                    relative_path = %logging::redact_sensitive_text(&event.relative_path),
                    "external scene change detected"
                );
                if event.status != external_watch::ExternalSceneChangeKind::Unchanged {
                    callback_state.update_external_watch_baseline(
                        std::path::Path::new(&event.project_directory),
                        &event.relative_path,
                        event.observed_content_hash.as_deref(),
                    );
                }
                let _ = event_handle.emit(
                    commands::EXTERNAL_SCENE_CHANGE_EVENT_NAME,
                    event,
                );
            },
        );
        state.register_external_watch(project_directory, watch_handle);
    }
}

fn stop_external_watches_for_app<R: tauri::Runtime>(app_handle: &tauri::AppHandle<R>) {
    use tauri::Manager;

    if let Some(state) = app_handle.try_state::<std::sync::Arc<commands::CommandState>>() {
        state.stop_external_watches();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let log_directory = std::env::var("XIOPUS_DATA_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir().join("xiopus-logs"));
    if let Err(error) = logging::initialize_logging(&log_directory) {
        eprintln!("XiOpus logging unavailable: {error}");
    }
    let mut app_builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init());
    #[cfg(debug_assertions)]
    {
        app_builder = app_builder
            .plugin(tauri_plugin_wdio::init())
            .plugin(tauri_plugin_wdio_webdriver::init());
    }
    app_builder
        .manage(std::sync::Arc::new(commands::CommandState::default()))
        .setup(|app| {
            start_external_watches_for_app(app.handle());
            start_scheduled_checkpoint_worker(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            use tauri::Manager;
            if matches!(event, tauri::WindowEvent::Destroyed) {
                stop_external_watches_for_app(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            check_backend_connection,
            fetch_sqlite_compile_options,
            create_project,
            load_scene_text,
            save_scene_text,
            create_snapshot,
            restore_snapshot,
            list_projects,
            search_manuscript,
            replace_manuscript,
            import_external_manuscript,
            fetch_word_count,
            start_ai_operation,
            cancel_ai_operation,
            cards::load_project_cards,
            cards::save_character_card,
            cards::save_scene_card,
            cards::save_world_card,
            cards::delete_card,
            load_project_structure,
            export_manuscript_file,
            archive_project_backup,
            check_index_integrity,
            set_provider_secret,
            delete_provider_secret,
            get_provider_secret_status,
            list_unclean_drafts,
            save_project_structure,
            list_project_snapshots,
            list_trash_entries,
            soft_delete_scene,
            restore_from_trash,
            purge_expired_trash,
            check_external_scene_changes,
            test_provider_connection,
            export_manuscript_file_bytes,
            list_draft_recovery_candidates,
            apply_snapshot_retention_policy,
            set_snapshot_lock,
            clear_dirty_marker,
            create_card_snapshot,
            restore_card_snapshot,
            list_project_event_log,
            get_scheduled_checkpoint_policy,
            set_scheduled_checkpoint_policy,
            save_printable_html_payload,
            print_printable_html
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
pub(crate) static DATA_DIR_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn with_isolated_data_dir(label: &str, action: impl FnOnce(&std::path::Path)) {
        let data_directory = std::env::temp_dir().join(format!(
            "xiopus-lib-data-{}-{label}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        unsafe { std::env::set_var("XIOPUS_DATA_DIR", &data_directory) };
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| action(&data_directory)));
        unsafe { std::env::remove_var("XIOPUS_DATA_DIR") };
        fs::remove_dir_all(&data_directory).unwrap();
        if let Err(cause) = outcome {
            std::panic::resume_unwind(cause);
        }
    }

    #[test]
    fn bundled_sqlite_has_fts5() {
        let opts = fetch_sqlite_compile_options().expect("PRAGMA compile_options failed");
        assert!(opts.iter().any(|o| o == "ENABLE_FTS5"), "FTS5 missing");
    }

    #[test]
    fn trigram_two_char_chinese_returns_zero() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE VIRTUAL TABLE t USING fts5(body, tokenize='trigram');
             INSERT INTO t(body) VALUES ('沈砚把茶杯放在桌上');",
        )
        .unwrap();
        let hit: Option<String> = conn
            .query_row("SELECT body FROM t WHERE t MATCH '沈砚'", [], |r| r.get(0))
            .optional()
            .unwrap();
        assert!(hit.is_none(), "trigram should not match 2-char Chinese");
    }

    fn setup_trash_command_project(label: &str) -> (String, std::path::PathBuf, String) {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-lib-trash-cmd-{}-{label}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        let project_id = db::new_stable_id();
        let directory_name = "长夜·回收站";
        let metadata = files::ProjectMetadataFile {
            project_id: project_id.clone(),
            title: "回收站命令测试·沈砚".to_string(),
            ..Default::default()
        };
        let project_directory =
            files::initialize_project_layout(&parent, directory_name, &metadata).unwrap();
        let mut connection = db::open_project_db(&project_directory).unwrap();
        db::upsert_project(
            &connection,
            &project_id,
            &metadata.title,
            "novel",
            "novel-default",
            &project_directory,
        )
        .unwrap();
        let relative_path = "scenes/0001-沈砚与林清·初遇.md";
        let body = "沈砚推开门，林清抬起头。";
        files::write_scene_text(&project_directory, relative_path, body).unwrap();
        let scene_id = db::new_stable_id();
        let transaction = connection.transaction().unwrap();
        db::upsert_scene_projection(
            &transaction,
            &project_id,
            &scene_id,
            relative_path,
            body,
            &db::sha256_hex(body.as_bytes()),
        )
        .unwrap();
        transaction.commit().unwrap();
        drop(connection);
        commands::register_test_project_directory(&project_id, project_directory.clone());
        (project_id, parent, relative_path.to_string())
    }

    #[test]
    fn repeated_non_empty_scene_saves_increment_event_version_and_refresh_projection() {
        let (project_id, parent, relative_path) = setup_trash_command_project("repeated-saves");
        let project_directory = parent.join("长夜·回收站");
        let scene_id: String = db::open_project_db(&project_directory)
            .unwrap()
            .query_row(
                "SELECT node_id FROM structure_nodes WHERE project_id = ?1",
                [&project_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap();
        let state = commands::CommandState::default();
        let first_body = "沈砚推开门，林清抬起头。";
        let second_body = "沈砚把茶杯放在桌上，林清轻声问起旧信。";
        let first_hash = save_scene_text_with_state(
            &state,
            project_directory.to_string_lossy().into_owned(),
            project_id.clone(),
            scene_id.clone(),
            relative_path.clone(),
            first_body.to_string(),
        )
        .unwrap();
        assert_eq!(first_hash, db::sha256_hex(first_body.as_bytes()));
        let second_hash = save_scene_text_with_state(
            &state,
            project_directory.to_string_lossy().into_owned(),
            project_id.clone(),
            scene_id.clone(),
            relative_path.clone(),
            second_body.to_string(),
        )
        .unwrap();
        assert_eq!(second_hash, db::sha256_hex(second_body.as_bytes()));

        let connection = db::open_project_db(&project_directory).unwrap();
        let versions: Vec<i64> = connection
            .prepare(
                "SELECT version FROM event_log
                 WHERE project_id = ?1 AND entity_id = ?2 ORDER BY version",
            )
            .unwrap()
            .query_map([&project_id, &scene_id], |row| row.get(0))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        assert_eq!(versions, vec![1, 2]);
        let projection: (String, String) = connection
            .query_row(
                "SELECT body, content_sha256 FROM scene_fts WHERE project_id = ?1 AND scene_id = ?2",
                [&project_id, &scene_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(projection.0, second_body);
        assert_eq!(projection.1, second_hash);
        let node_version: i64 = connection
            .query_row(
                "SELECT version FROM structure_nodes WHERE node_id = ?1",
                [&scene_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(node_version, 3);
        drop(connection);
        assert_eq!(files::read_scene_text(&project_directory, &relative_path).unwrap(), second_body);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn create_project_returns_camel_case_summary_with_format_preset_id() {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-lib-create-cmd-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let created = create_project_with_root(
            &parent.to_string_lossy(),
            "长夜·作品预设".to_string(),
            "screenplay".to_string(),
            Some("stage-play".to_string()),
        )
        .unwrap();
        assert_eq!(created.default_format_preset_id, "stage-play");
        let serialized = serde_json::to_value(&created).unwrap();
        assert_eq!(serialized["defaultFormatPresetId"], "stage-play");
        assert_eq!(serialized["creationMode"], "screenplay");
        assert!(serialized.get("default_format_preset_id").is_none());
        let metadata = fs::read_to_string(std::path::Path::new(&created.project_directory).join("project.json")).unwrap();
        assert!(metadata.contains("\"default_format_preset_id\": \"stage-play\""));

        let fallback = create_project_with_root(
            &parent.to_string_lossy(),
            "默认预设作品".to_string(),
            "novel".to_string(),
            None,
        )
        .unwrap();
        assert_eq!(fallback.default_format_preset_id, "film-screenplay");
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn export_manuscript_file_bytes_writes_chinese_path_and_validates_input() {
        let directory = std::env::temp_dir().join(format!(
            "xiopus-lib-binary-export-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        let target = directory.join("导出·沈砚与林清.docx");
        let payload = b"PK\x03\x04\x00\xe4\xb8\xad\xe6\x96\x87\x00\xff\x00\x01";
        let encoded = base64_codec::encode_strict_base64(payload);
        let returned = export_manuscript_file_bytes(
            target.to_string_lossy().into_owned(),
            encoded.clone(),
        )
        .unwrap();
        assert_eq!(returned, target.to_string_lossy().into_owned());
        let written = fs::read(&target).unwrap();
        assert_eq!(written, payload);
        assert_eq!(db::sha256_hex(&written), db::sha256_hex(payload));

        assert!(export_manuscript_file_bytes(
            directory.join("../escape.docx").to_string_lossy().into_owned(),
            encoded.clone()
        )
        .is_err());
        assert!(export_manuscript_file_bytes(
            target.to_string_lossy().into_owned(),
            String::new()
        )
        .is_err());
        assert!(export_manuscript_file_bytes(
            target.to_string_lossy().into_owned(),
            "not!base64".to_string()
        )
        .is_err());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn save_scene_text_writes_and_clears_chinese_dirty_marker() {
        let _data_guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let (project_id, parent, relative_path) = setup_trash_command_project("dirty-marker");
        with_isolated_data_dir("中文数据目录", |data_directory| {
        let body = "沈砚推开门，林清抬起头。";
        let expected_hash = db::sha256_hex(body.as_bytes());
        let project_directory = parent.join("长夜·回收站");
        let scene_id: String = db::open_project_db(&project_directory)
            .unwrap()
            .query_row(
                "SELECT node_id FROM structure_nodes WHERE project_id = ?1",
                [&project_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap();
        let command_state = commands::CommandState::default();
        let returned_hash = save_scene_text_with_state(
            &command_state,
            project_directory.to_string_lossy().into_owned(),
            project_id.clone(),
            scene_id.clone(),
            relative_path.clone(),
            body.to_string(),
        )
        .unwrap();
        assert_eq!(returned_hash, expected_hash);

        let drafts = recovery::list_unclean_drafts(&data_directory).unwrap();
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].project_id, project_id);
        assert_eq!(drafts[0].scene_relative_path, relative_path);
        assert_eq!(drafts[0].content_hash, expected_hash);
        let marker_files: Vec<_> = fs::read_dir(recovery::dirty_markers_directory(&data_directory))
            .unwrap()
            .map(|entry| fs::read_to_string(entry.unwrap().path()).unwrap())
            .collect();
        assert_eq!(marker_files.len(), 1);
        assert!(!marker_files[0].contains(body), "dirty marker must never store manuscript body");

        save_scene_text_with_state(
            &command_state,
            project_directory.to_string_lossy().into_owned(),
            project_id,
            scene_id,
            relative_path.clone(),
            String::new(),
        )
        .unwrap();
        assert!(recovery::list_unclean_drafts(&data_directory).unwrap().is_empty());
        });
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn clear_dirty_marker_command_clears_marker_and_rejects_path_escape() {
        let _data_guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        with_isolated_data_dir("中文数据目录", |data_directory| {

        let relative_path = "scenes/0001-沈砚与林清·初遇.md";
        let content_hash = db::sha256_hex("沈砚推开门".as_bytes());
        assert!(!clear_dirty_marker(relative_path.to_string()).unwrap());
        recovery::mark_scene_dirty(
            &data_directory,
            &db::new_stable_id(),
            relative_path,
            &content_hash,
            &db::now_rfc3339(),
        )
        .unwrap();
        assert_eq!(recovery::list_unclean_drafts(&data_directory).unwrap().len(), 1);

        assert!(clear_dirty_marker("../escape.md".to_string()).is_err());
        assert!(clear_dirty_marker("C:/outside/scene.md".to_string()).is_err());
        assert_eq!(recovery::list_unclean_drafts(&data_directory).unwrap().len(), 1);

        assert!(clear_dirty_marker(relative_path.to_string()).unwrap());
        assert!(!clear_dirty_marker(relative_path.to_string()).unwrap());
        assert!(recovery::list_unclean_drafts(&data_directory).unwrap().is_empty());
        });
    }

    #[test]
    fn trash_commands_handle_chinese_paths_and_serialize_without_secrets() {
        let (project_id, parent, relative_path) = setup_trash_command_project("roundtrip");
        assert!(list_trash_entries(project_id.clone()).unwrap().is_empty());

        let deleted = soft_delete_scene(project_id.clone(), relative_path.clone()).unwrap();
        assert_eq!(deleted.original_relative_path, relative_path);
        let listed = list_trash_entries(project_id.clone()).unwrap();
        assert_eq!(listed.len(), 1);
        let listed_json = serde_json::to_string(&listed).unwrap();
        assert!(listed_json.contains("trash_id"));
        assert!(listed_json.contains("original_relative_path"));
        assert!(!listed_json.contains("sk-"));
        assert!(!listed_json.contains("Authorization"));

        let restored = restore_from_trash(project_id.clone(), deleted.trash_id.clone()).unwrap();
        assert_eq!(restored.original_relative_path, relative_path);
        let report = purge_expired_trash(project_id.clone(), Some(trash::DEFAULT_TRASH_RETENTION_DAYS))
            .unwrap();
        assert_eq!(report.removed_count, 0);
        assert_eq!(report.remaining_count, 0);
        let report_json = serde_json::to_string(&report).unwrap();
        assert!(report_json.contains("\"removed_count\""));
        assert!(report_json.contains("\"remaining_count\""));
        assert!(report_json.contains("\"removed_trash_ids\""));
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn check_external_scene_changes_detects_chinese_path_modification_read_only() {
        let (_, parent, relative_path) = setup_trash_command_project("external");
        let project_directory = parent.join("长夜·回收站");
        let expected_hashes = std::collections::BTreeMap::from([(
            relative_path.clone(),
            db::sha256_hex("沈砚推开门，林清抬起头。".as_bytes()),
        )]);
        let unchanged = check_external_scene_changes(
            project_directory.to_string_lossy().into_owned(),
            expected_hashes.clone(),
        )
        .unwrap();
        assert_eq!(unchanged.len(), 1);
        assert!(matches!(
            unchanged[0].status,
            external_watch::ExternalSceneChangeKind::Unchanged
        ));
        let unchanged_json = serde_json::to_string(&unchanged).unwrap();
        assert!(unchanged_json.contains("\"relativePath\""));
        assert!(!unchanged_json.contains("Authorization"));

        files::write_scene_text(&project_directory, &relative_path, "沈砚合上门，外部编辑器改写。")
            .unwrap();
        let modified = check_external_scene_changes(
            project_directory.to_string_lossy().into_owned(),
            expected_hashes,
        )
        .unwrap();
        assert!(matches!(
            modified[0].status,
            external_watch::ExternalSceneChangeKind::Modified
        ));
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn card_snapshot_commands_archive_restore_and_validate_manifest_hash() {
        let (project_id, parent, _) = setup_trash_command_project("card-snapshot-cmd");
        let project_directory = parent.join("长夜·回收站");
        let card_path = project_directory.join("characters/沈砚.json");
        files::write_atomic_text(&card_path, r#"{"cardId":"沈砚","name":"沈砚"}"#).unwrap();

        let created = create_card_snapshot(project_id.clone()).unwrap();
        assert_eq!(created.file_count, 1);
        assert_eq!(created.manifest_hash.len(), 64);
        let created_json = serde_json::to_value(&created).unwrap();
        assert!(created_json.get("manifestHash").is_some());
        assert!(created_json.get("fileCount").is_some());

        files::write_atomic_text(&card_path, r#"{"cardId":"沈砚","name":"改后"}"#).unwrap();
        assert!(restore_card_snapshot(project_id.clone(), "not-a-hash".to_string()).is_err());
        assert!(restore_card_snapshot(
            project_id.clone(),
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef".to_string()
        )
        .is_err());

        let restored = restore_card_snapshot(project_id.clone(), created.manifest_hash.clone()).unwrap();
        assert_eq!(restored.manifest_hash, created.manifest_hash);
        assert_eq!(restored.file_count, 1);
        assert_eq!(
            fs::read_to_string(&card_path).unwrap(),
            r#"{"cardId":"沈砚","name":"沈砚"}"#
        );
        let reverse = restore_card_snapshot(
            project_id.clone(),
            restored.before_restore_manifest_hash.clone(),
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(&card_path).unwrap(),
            r#"{"cardId":"沈砚","name":"改后"}"#
        );
        let reverse_json = serde_json::to_value(&reverse).unwrap();
        assert!(reverse_json.get("beforeRestoreManifestHash").is_some());
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn command_state_baseline_and_watch_registry_track_self_writes() {
        let _data_guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        with_isolated_data_dir("watch-baseline", |_| {
        let (project_id, parent, relative_path) = setup_trash_command_project("watch-baseline");
        let state = commands::CommandState::default();
        let project_directory = parent.join("长夜·回收站");
        let body = "沈砚推开门，林清抬起头。";
        let content_hash = db::sha256_hex(body.as_bytes());
        let scene_id: String = db::open_project_db(&project_directory)
            .unwrap()
            .query_row(
                "SELECT node_id FROM structure_nodes WHERE project_id = ?1",
                [&project_id],
                |row| row.get::<_, String>(0),
            )
            .unwrap();
        let mut connection = db::open_project_db(&project_directory).unwrap();
        let transaction = connection.transaction().unwrap();
        db::upsert_scene_projection(&transaction, &project_id, &scene_id, &relative_path, body, &content_hash)
            .unwrap();
        transaction.commit().unwrap();
        drop(connection);
        let baseline = state.scene_hash_baseline(&project_directory);
        assert_eq!(baseline.get(&relative_path), Some(&content_hash));

        let observed = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let observed_writer = std::sync::Arc::clone(&observed);
        let handle = external_watch::start_external_watch_with_interval(
            project_directory.clone(),
            baseline,
            std::time::Duration::from_millis(200),
            move |event| observed_writer.lock().unwrap().push(event),
        );
        state.register_external_watch(project_directory.clone(), handle);

        save_scene_text_with_state(
            &state,
            project_directory.to_string_lossy().into_owned(),
            project_id.clone(),
            scene_id.clone(),
            relative_path.clone(),
            "应用自身改写后的正文".to_string(),
        )
        .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(900));
        assert!(observed.lock().unwrap().is_empty(), "self save must not emit conflict");

        files::write_scene_text(&project_directory, &relative_path, "外部编辑器改写").unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while std::time::Instant::now() < deadline {
            if !observed.lock().unwrap().is_empty() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let events = observed.lock().unwrap().clone();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].status, external_watch::ExternalSceneChangeKind::Modified);
        assert_eq!(
            files::read_scene_text(&project_directory, &relative_path).unwrap(),
            "外部编辑器改写",
            "external watch must never rewrite source text"
        );

        state.stop_external_watches();
        fs::remove_dir_all(parent).unwrap();
        });
    }

    #[test]
    fn list_project_event_log_command_reads_camel_case_entries_with_limit() {
        let (project_id, parent, _) = setup_trash_command_project("event-log-cmd");
        let project_directory = parent.join("长夜·回收站");
        let mut connection = db::open_project_db(&project_directory).unwrap();
        let entity_id = db::new_stable_id();
        let operation_id = db::new_stable_id();
        for (version, summary) in ["首次事件", "二次事件", "三次事件"].iter().enumerate() {
            let transaction = connection.transaction().unwrap();
            db::append_event_log(
                &transaction,
                &project_id,
                &entity_id,
                "scene",
                (version + 1) as i64,
                "human",
                "L1",
                "accepted",
                Some(operation_id.as_str()),
                summary,
            )
            .unwrap();
            transaction.commit().unwrap();
        }
        drop(connection);

        let all = list_project_event_log(project_id.clone(), None).unwrap();
        assert_eq!(all.len(), 3);
        let serialized = serde_json::to_value(&all[0]).unwrap();
        assert!(serialized.get("eventId").is_some());
        assert!(serialized.get("entityId").is_some());
        assert!(serialized.get("entityType").is_some());
        assert!(serialized.get("occurredAt").is_some());
        assert!(serialized.get("sourceOperationId").is_some());
        assert!(serialized.get("event_id").is_none());
        assert_eq!(all[0].source_operation_id.as_deref(), Some(operation_id.as_str()));

        let limited = list_project_event_log(project_id.clone(), Some(2)).unwrap();
        assert_eq!(limited.len(), 2);
        assert_eq!(limited[0].event_id, all[0].event_id);
        assert_eq!(list_project_event_log(project_id.clone(), Some(1000)).unwrap().len(), 3);
        assert!(list_project_event_log("不是UUID".to_string(), None).is_err());
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn draft_recovery_commands_default_dot_data_directory_to_app_data_directory() {
        let _guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        with_isolated_data_dir("dot-default", |data_directory| {
            let (project_id, parent, relative_path) = setup_trash_command_project("dot-default");
            let project_directory = parent.join("长夜·回收站");
            let body = "沈砚推开门，林清抬起头。";
            files::write_scene_text(&project_directory, &relative_path, body).unwrap();
            let content_hash = db::sha256_hex(body.as_bytes());
            recovery::mark_scene_dirty(
                data_directory,
                &project_id,
                &relative_path,
                &content_hash,
                &db::now_rfc3339(),
            )
            .unwrap();

            for placeholder in [".", "", "./", ".\\"] {
                let drafts = commands::list_unclean_drafts(placeholder.to_string()).unwrap();
                assert_eq!(drafts.len(), 1, "placeholder {placeholder} must resolve to app data dir");
                assert_eq!(drafts[0].project_id, project_id);
                assert_eq!(drafts[0].scene_relative_path, relative_path);
                let candidates = list_draft_recovery_candidates(placeholder.to_string()).unwrap();
                assert_eq!(candidates.len(), 1, "placeholder {placeholder} must resolve to app data dir");
                assert_eq!(candidates[0].marker_hash, content_hash);
            }
            fs::remove_dir_all(parent).unwrap();
        });
    }

    #[test]
    fn scheduled_checkpoint_policy_commands_validate_interval_and_camel_case() {
        let state = commands::CommandState::default();
        let default_policy = get_scheduled_checkpoint_policy_with_state(&state);
        assert!(!default_policy.enabled);
        assert_eq!(default_policy.interval_minutes, 15);

        let updated = set_scheduled_checkpoint_policy_with_state(
            &state,
            true,
            5,
            Some(true),
            Some(false),
        )
        .unwrap();
        assert!(updated.enabled);
        assert_eq!(updated.interval_minutes, 5);
        assert!(!updated.exclude_locked_snapshots);
        assert_eq!(
            get_scheduled_checkpoint_policy_with_state(&state).enabled,
            updated.enabled
        );
        let serialized = serde_json::to_value(&updated).unwrap();
        assert!(serialized.get("intervalMinutes").is_some());
        assert!(serialized.get("onlyWhenSceneDirty").is_some());
        assert!(serialized.get("excludeLockedSnapshots").is_some());

        assert!(set_scheduled_checkpoint_policy_with_state(&state, true, 0, None, None).is_err());
        assert!(set_scheduled_checkpoint_policy_with_state(&state, true, 1441, None, None).is_err());
    }

    #[test]
    fn scheduled_checkpoint_pass_only_snapshots_dirty_scene_without_rewriting_source() {
        let _guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        with_isolated_data_dir("checkpoint-pass", |data_directory| {
            let (project_id, parent, relative_path) = setup_trash_command_project("checkpoint-pass");
            let project_directory = parent.join("长夜·回收站");
            let body = "沈砚推开门，林清抬起头。";
            files::write_scene_text(&project_directory, &relative_path, body).unwrap();
            let content_hash = db::sha256_hex(body.as_bytes());
            recovery::mark_scene_dirty(
                data_directory,
                &project_id,
                &relative_path,
                &content_hash,
                &db::now_rfc3339(),
            )
            .unwrap();
            let state = commands::CommandState::default();
            set_scheduled_checkpoint_policy_with_state(&state, true, 1, Some(true), Some(true)).unwrap();
            state.mark_checkpoint_at((chrono::Utc::now() - chrono::Duration::minutes(5)).to_rfc3339());
            commands::register_test_project_directory(&project_id, project_directory.clone());

            commands::run_scheduled_checkpoint_pass(&state);
            let connection = db::open_project_db(&project_directory).unwrap();
            let snapshot_count: i64 = connection
                .query_row("SELECT COUNT(*) FROM snapshots WHERE project_id = ?1", [&project_id], |row| row.get(0))
                .unwrap();
            assert_eq!(snapshot_count, 1);
            assert!(state.last_checkpoint_at().is_some());
            assert_eq!(files::read_scene_text(&project_directory, &relative_path).unwrap(), body);
            drop(connection);
            fs::remove_dir_all(parent).unwrap();
        });
    }

    #[test]
    fn restore_snapshot_appends_event_log_without_duplicate_before_restore_archive() {
        let _guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        with_isolated_data_dir("restore-event", |data_directory| {
            let (project_id, parent, relative_path) = setup_trash_command_project("restore-event");
            let project_directory = parent.join("长夜·回收站");
            let first_body = "沈砚推开门，林清抬起头。";
            let second_body = "沈砚把茶杯放在桌上，林清轻声问起旧信。";
            let scene_id: String = db::open_project_db(&project_directory)
                .unwrap()
                .query_row(
                    "SELECT node_id FROM structure_nodes WHERE project_id = ?1",
                    [&project_id],
                    |row| row.get(0),
                )
                .unwrap();
            let first_snapshot = snapshot::create_snapshot(
                &db::open_project_db(&project_directory).unwrap(),
                &project_directory,
                &project_id,
                &scene_id,
                first_body,
                Some("定稿前留档"),
                snapshot::SnapshotReason::Manual,
                true,
            )
            .unwrap();
            files::write_scene_text(&project_directory, &relative_path, second_body).unwrap();
            recovery::mark_scene_dirty(
                data_directory,
                &project_id,
                &relative_path,
                &db::sha256_hex(second_body.as_bytes()),
                &db::now_rfc3339(),
            )
            .unwrap();

            assert_eq!(
                restore_snapshot(
                    project_directory.to_string_lossy().into_owned(),
                    project_id.clone(),
                    first_snapshot.snapshot_id.clone(),
                )
                .unwrap(),
                1
            );
            assert_eq!(
                files::read_scene_text(&project_directory, &relative_path).unwrap(),
                first_body
            );
            let connection = db::open_project_db(&project_directory).unwrap();
            let snapshot_count: i64 = connection
                .query_row(
                    "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
                    [&project_id],
                    |row| row.get(0),
                )
                .unwrap();
            // 回退前留档由前端 before_restore 快照负责，后端不再重复留档。
            assert_eq!(snapshot_count, 1);
            let restore_events: Vec<String> = {
                let mut statement = connection
                    .prepare(
                        "SELECT summary FROM event_log
                          WHERE project_id = ?1 AND summary LIKE '回退到快照%' ORDER BY version",
                    )
                    .unwrap();
                statement
                    .query_map([&project_id], |row| row.get(0))
                    .unwrap()
                    .map(|row| row.unwrap())
                    .collect()
            };
            assert_eq!(
                restore_events,
                vec![format!("回退到快照 {}", first_snapshot.snapshot_id)]
            );
            let drafts = recovery::list_unclean_drafts(data_directory).unwrap();
            assert_eq!(drafts.len(), 1);
            assert_eq!(drafts[0].content_hash, db::sha256_hex(first_body.as_bytes()));
            drop(connection);
            fs::remove_dir_all(parent).unwrap();
        });
    }

    #[test]
    fn apply_snapshot_retention_policy_honors_keep_locked_and_retain_days() {
        let (project_id, parent, _relative_path) = setup_trash_command_project("retention-policy");
        let project_directory = parent.join("长夜·回收站");
        let scene_id: String = db::open_project_db(&project_directory)
            .unwrap()
            .query_row(
                "SELECT node_id FROM structure_nodes WHERE project_id = ?1",
                [&project_id],
                |row| row.get(0),
            )
            .unwrap();
        let connection = db::open_project_db(&project_directory).unwrap();
        for index in 0..4 {
            let body = format!("沈砚第 {index} 次改写正文。");
            snapshot::create_snapshot(
                &connection,
                &project_directory,
                &project_id,
                &scene_id,
                &body,
                None,
                snapshot::SnapshotReason::BeforeAutosave,
                false,
            )
            .unwrap();
        }
        let expired_created = snapshot::create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚很久以前的改写正文。",
            None,
            snapshot::SnapshotReason::BeforeAutosave,
            false,
        )
        .unwrap();
        connection
            .execute(
                "UPDATE snapshots SET created_at = ?1 WHERE snapshot_id = ?2",
                rusqlite::params![
                    (chrono::Utc::now() - chrono::Duration::days(120)).to_rfc3339(),
                    expired_created.snapshot_id
                ],
            )
            .unwrap();
        let locked_created = snapshot::create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚锁定留档正文。",
            None,
            snapshot::SnapshotReason::BeforeAutosave,
            true,
        )
        .unwrap();
        drop(connection);

        let report = apply_snapshot_retention_policy(project_id.clone(), Some(2), Some(90), Some(true))
            .unwrap();
        assert!(report.removed_snapshot_ids.contains(&expired_created.snapshot_id));
        assert!(!report.removed_snapshot_ids.contains(&locked_created.snapshot_id));
        assert_eq!(report.removed_count, report.removed_snapshot_ids.len());
        assert_eq!(report.remaining_count, 2);
        assert_eq!(report.remaining_count + report.removed_count, 6);

        let unlocked_report = apply_snapshot_retention_policy(project_id.clone(), Some(0), Some(90), Some(false))
            .unwrap();
        assert!(unlocked_report.removed_snapshot_ids.contains(&locked_created.snapshot_id));
        let connection = db::open_project_db(&project_directory).unwrap();
        let remaining: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
                [&project_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(remaining as usize, unlocked_report.remaining_count);
        drop(connection);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn save_printable_html_payload_writes_html_only_and_rejects_unsafe_paths() {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-printable-html-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let html = "<html><head><title>长夜与沈砚</title></head><body><p>沈砚推开门。</p></body></html>";
        let target = parent.join("长夜·打印载荷.html");
        let result = save_printable_html_payload(html.to_string(), target.to_string_lossy().into_owned()).unwrap();
        assert_eq!(result.output_path, target.to_string_lossy().into_owned());
        assert_eq!(result.html_bytes, html.len());
        assert!(!result.produced_pdf);
        assert!(!target.with_extension("pdf").exists());
        assert_eq!(fs::read_to_string(&target).unwrap(), html);
        let serialized = serde_json::to_value(&result).unwrap();
        assert_eq!(serialized["producedPdf"], false);
        assert_eq!(serialized["htmlBytes"], html.len());

        for illegal_path in [
            String::new(),
            "../逃逸.html".to_string(),
            parent.to_string_lossy().into_owned(),
            parent.join("载荷.pdf").to_string_lossy().into_owned(),
            parent.join("载荷.txt").to_string_lossy().into_owned(),
            parent.join("载\0荷.html").to_string_lossy().into_owned(),
        ] {
            assert!(
                save_printable_html_payload(html.to_string(), illegal_path).is_err(),
                "printable html target must be rejected"
            );
        }
        assert!(save_printable_html_payload(String::new(), parent.join("空.html").to_string_lossy().into_owned()).is_err());
        assert!(save_printable_html_payload("纯文本".to_string(), parent.join("非HTML.html").to_string_lossy().into_owned()).is_err());
        assert!(printable_html_script("").is_err());

        fs::remove_dir_all(parent).unwrap();
    }
}
