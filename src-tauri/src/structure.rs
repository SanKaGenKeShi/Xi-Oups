//! 结构树保存：以 UUIDv7 稳定标识在单事务内同步 structure_nodes，
//! 并在写盘前完成父子无环、节点数上限与场景相对路径逃逸校验。

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::{OptionalExtension, params};
use serde::Deserialize;

use crate::db;
use crate::events::{self, AdoptionStatus, EventLogInput, EventSource};
use crate::files;
use crate::snapshot::{self, SnapshotReason};

pub const MAX_STRUCTURE_NODE_COUNT: usize = 5000;

const ALLOWED_LEVEL_KINDS: &[&str] = &["act", "sequence", "scene", "branch"];
const ALLOWED_WRITING_MODES: &[&str] = &["prose", "screenplay"];
const ALLOWED_STATUSES: &[&str] = &[
    "concept",
    "draft",
    "first_draft_complete",
    "revising",
    "needs_patch",
    "finalized",
    "discarded",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StructureNodeInput {
    pub node_id: String,
    pub parent_node_id: Option<String>,
    pub level_kind: String,
    pub display_title: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default = "default_node_status")]
    pub status: String,
    pub narrative_order: i64,
    pub scene_file_relative_path: Option<String>,
    #[serde(default)]
    pub format_preset_id: Option<String>,
    #[serde(default)]
    pub writing_mode: Option<String>,
}

fn default_node_status() -> String {
    "concept".to_string()
}

fn validate_uuid(value: &str, field_name: &str) -> Result<(), String> {
    uuid::Uuid::parse_str(value)
        .map(|_| ())
        .map_err(|_| format!("invalid {field_name}: expected UUIDv7"))
}

fn validate_relative_scene_path(relative_path: &str) -> Result<(), String> {
    let normalized = relative_path.replace('\\', "/");
    if normalized.is_empty()
        || normalized.starts_with('/')
        || normalized.contains("..")
        || normalized.contains('\0')
        || !normalized.starts_with("scenes/")
    {
        return Err("scene file relative path must stay inside project scenes directory".to_string());
    }
    let file_name = normalized
        .strip_prefix("scenes/")
        .and_then(|rest| rest.rsplit('/').next())
        .unwrap_or("");
    if file_name.is_empty() || file_name == "." || file_name.contains(':') {
        return Err("invalid scene file name".to_string());
    }
    Ok(())
}

fn validate_input_batch(nodes: &[StructureNodeInput]) -> Result<(), String> {
    if nodes.len() > MAX_STRUCTURE_NODE_COUNT {
        return Err(format!(
            "structure node count exceeds limit {MAX_STRUCTURE_NODE_COUNT}"
        ));
    }
    let mut seen_ids = HashSet::new();
    let mut seen_paths = HashSet::new();
    for node in nodes {
        validate_uuid(&node.node_id, "nodeId")?;
        if !seen_ids.insert(node.node_id.as_str()) {
            return Err("duplicate nodeId in structure payload".to_string());
        }
        if !ALLOWED_LEVEL_KINDS.contains(&node.level_kind.as_str()) {
            return Err(format!("unsupported levelKind: {}", node.level_kind));
        }
        if !ALLOWED_STATUSES.contains(&node.status.as_str()) {
            return Err(format!("unsupported status: {}", node.status));
        }
        if node.display_title.trim().is_empty() {
            return Err("displayTitle must not be empty".to_string());
        }
        if node.narrative_order < 0 {
            return Err("narrativeOrder must be nonnegative".to_string());
        }
        if let Some(parent_id) = node.parent_node_id.as_deref() {
            validate_uuid(parent_id, "parentNodeId")?;
            if parent_id == node.node_id {
                return Err("structure node cannot be its own parent".to_string());
            }
        }
        if let Some(relative_path) = node.scene_file_relative_path.as_deref() {
            validate_relative_scene_path(relative_path)?;
            if !seen_paths.insert(relative_path.replace('\\', "/")) {
                return Err("duplicate sceneFileRelativePath in structure payload".to_string());
            }
        }
        if let Some(writing_mode) = node.writing_mode.as_deref()
            && !ALLOWED_WRITING_MODES.contains(&writing_mode)
        {
            return Err(format!("unsupported writingMode: {writing_mode}"));
        }
    }
    Ok(())
}

fn append_writing_format_events(
    transaction: &rusqlite::Transaction<'_>,
    project_id: &str,
    nodes: &[StructureNodeInput],
) -> Result<(), String> {
    for node in nodes {
        let previous: Option<(Option<String>, Option<String>)> = transaction
            .query_row(
                "SELECT format_preset_id, writing_mode FROM structure_nodes
                  WHERE node_id = ?1 AND project_id = ?2",
                params![node.node_id, project_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|cause| cause.to_string())?;
        let Some((previous_preset, previous_mode)) = previous else {
            continue;
        };
        let preset_changed = previous_preset != node.format_preset_id;
        let mode_changed = previous_mode != node.writing_mode;
        if !preset_changed && !mode_changed {
            continue;
        }
        let summary = match (preset_changed, mode_changed) {
            (true, true) => "场景格式预设与写作模式变更".to_string(),
            (true, false) => "场景格式预设变更".to_string(),
            (false, true) => "场景写作模式变更".to_string(),
            (false, false) => unreachable!(),
        };
        events::append_idempotent_event(
            transaction,
            &EventLogInput {
                project_id: project_id.to_string(),
                entity_id: node.node_id.clone(),
                entity_type: "scene".to_string(),
                source: EventSource::Human,
                autonomy_level: "L0".to_string(),
                adoption_status: AdoptionStatus::NotApplicable,
                source_operation_id: None,
                summary,
                idempotency_key: None,
            },
        )?;
    }
    Ok(())
}

fn validate_no_cycles(nodes: &[StructureNodeInput]) -> Result<(), String> {
    let parent_by_id: HashMap<&str, Option<&str>> = nodes
        .iter()
        .map(|node| (node.node_id.as_str(), node.parent_node_id.as_deref()))
        .collect();
    for node in nodes {
        let mut visited = HashSet::new();
        let mut current = node.node_id.as_str();
        loop {
            if !visited.insert(current) {
                return Err("cycle detected in structure node parent links".to_string());
            }
            let Some(parent_id) = parent_by_id.get(current).copied().flatten() else {
                break;
            };
            if !parent_by_id.contains_key(parent_id) {
                return Err("parentNodeId must reference a node in the same payload".to_string());
            }
            current = parent_id;
        }
    }
    Ok(())
}

fn validate_existing_foreign_parents(
    transaction: &rusqlite::Transaction<'_>,
    project_id: &str,
    nodes: &[StructureNodeInput],
) -> Result<(), String> {
    let local_ids: HashSet<&str> = nodes.iter().map(|node| node.node_id.as_str()).collect();
    for node in nodes {
        let Some(parent_id) = node.parent_node_id.as_deref() else {
            continue;
        };
        if local_ids.contains(parent_id) {
            continue;
        }
        let exists: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM structure_nodes WHERE node_id = ?1 AND project_id = ?2",
                params![parent_id, project_id],
                |row| row.get(0),
            )
            .map_err(|cause| cause.to_string())?;
        if exists == 0 {
            return Err("parentNodeId must reference a node in the project".to_string());
        }
    }
    Ok(())
}

type RootGuard = std::sync::MutexGuard<'static, ()>;

fn resolve_project_directory(project_id: &str) -> Result<(RootGuard, PathBuf), String> {
    validate_uuid(project_id, "projectId")?;
    let _lock = db::lock_projects_root_env()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    db::resolve_project_directory(project_id)
        .map_err(|cause| cause.to_string())?
        .ok_or_else(|| "project not found".to_string())
        .map(|directory| (_lock, directory))
}

fn archive_changed_scene_before_structure_update(
    transaction: &rusqlite::Transaction<'_>,
    project_directory: &Path,
    project_id: &str,
    changed_paths: &[(String, String)],
) -> Result<(), String> {
    // 结构改动只改路径映射，不改正文；路径变更时先为对应场景留锁定快照。
    for (scene_id, previous_path) in changed_paths {
        let current_body = files::read_scene_text(project_directory, previous_path)
            .map_err(|cause| cause.to_string())?;
        snapshot::archive_before_restore(
            transaction,
            project_directory,
            project_id,
            scene_id,
            &current_body,
        )
        .map_err(|cause| cause.to_string())?;
    }
    Ok(())
}

/// 重复调用同一载荷保持幂等。
pub fn save_project_structure(
    project_id: String,
    nodes: Vec<StructureNodeInput>,
) -> Result<u32, String> {
    validate_input_batch(&nodes)?;
    validate_no_cycles(&nodes)?;
    let (mut connection, project_directory) = match crate::commands::open_project_by_id(&project_id) {
        Ok(resolved) => resolved,
        Err(_) => {
            let (_lock, directory) = resolve_project_directory(&project_id)?;
            let connection = db::open_project_db(&directory).map_err(|cause| cause.to_string())?;
            (connection, directory)
        }
    };
    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    let project_exists: i64 = transaction
        .query_row(
            "SELECT COUNT(*) FROM projects WHERE project_id = ?1",
            [&project_id],
            |row| row.get(0),
        )
        .map_err(|cause| cause.to_string())?;
    if project_exists == 0 {
        return Err("project not found".to_string());
    }
    validate_existing_foreign_parents(&transaction, &project_id, &nodes)?;

    append_writing_format_events(&transaction, &project_id, &nodes)?;

    let mut previous_paths = HashMap::<String, String>::new();
    {
        let mut statement = transaction
            .prepare(
                "SELECT node_id, scene_file_relative_path FROM structure_nodes
                  WHERE project_id = ?1 AND scene_file_relative_path IS NOT NULL",
            )
            .map_err(|cause| cause.to_string())?;
        let rows = statement
            .query_map([&project_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|cause| cause.to_string())?;
        for row_result in rows {
            let (node_id, path) = row_result.map_err(|cause| cause.to_string())?;
            previous_paths.insert(node_id, path);
        }
    }
    let mut changed_paths = Vec::new();
    for node in &nodes {
        if let Some(previous) = previous_paths.get(&node.node_id) {
            if node.scene_file_relative_path.as_deref().is_some_and(|next| next != previous.as_str()) {
                changed_paths.push((node.node_id.clone(), previous.clone()));
            }
        }
    }
    archive_changed_scene_before_structure_update(
        &transaction,
        &project_directory,
        &project_id,
        &changed_paths,
    )?;

    let now = db::now_rfc3339();
    for node in &nodes {
        let normalized_path = node
            .scene_file_relative_path
            .as_deref()
            .map(|path| path.replace('\\', "/"));
        let existing_version: Option<i64> = transaction
            .query_row(
                "SELECT version FROM structure_nodes WHERE node_id = ?1 AND project_id = ?2",
                params![node.node_id, project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|cause| cause.to_string())?;
        let next_version = existing_version.unwrap_or(0) + 1;
        transaction
            .execute(
                "INSERT INTO structure_nodes (
                    node_id, project_id, parent_node_id, level_kind, display_title, summary,
                    status, narrative_order, scene_file_relative_path, format_preset_id,
                    writing_mode, created_at, updated_at, version
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)
                 ON CONFLICT(node_id) DO UPDATE SET
                    parent_node_id = excluded.parent_node_id,
                    level_kind = excluded.level_kind,
                    display_title = excluded.display_title,
                    summary = excluded.summary,
                    status = excluded.status,
                    narrative_order = excluded.narrative_order,
                    scene_file_relative_path = excluded.scene_file_relative_path,
                    format_preset_id = excluded.format_preset_id,
                    writing_mode = excluded.writing_mode,
                    updated_at = excluded.updated_at,
                    version = structure_nodes.version + 1",
                params![
                    node.node_id,
                    project_id,
                    node.parent_node_id,
                    node.level_kind,
                    node.display_title,
                    node.summary,
                    node.status,
                    node.narrative_order,
                    normalized_path,
                    node.format_preset_id,
                    node.writing_mode,
                    now,
                    next_version,
                ],
            )
            .map_err(|cause| cause.to_string())?;
    }
    transaction.commit().map_err(|cause| cause.to_string())?;
    Ok(nodes.len() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_structure_project(label: &str) -> (String, PathBuf, PathBuf) {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-structure-test-{}-{label}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        std::fs::create_dir_all(&parent).unwrap();
        let project_id = db::new_stable_id();
        let directory_name = format!("长夜与沈砚·{label}");
        let metadata = files::ProjectMetadataFile {
            project_id: project_id.clone(),
            title: format!("中文结构作品·{label}"),
            ..Default::default()
        };
        let project_directory =
            files::initialize_project_layout(&parent, &directory_name, &metadata).unwrap();
        let project_directory = std::fs::canonicalize(&project_directory).unwrap();
        {
            let connection = db::open_project_db(&project_directory).unwrap();
            db::upsert_project(
                &connection,
                &project_id,
                &metadata.title,
                "novel",
                "novel-default",
                &project_directory,
            )
            .unwrap();
        }
        crate::commands::register_test_project_directory(&project_id, project_directory.clone());
        (project_id, project_directory, parent)
    }

    fn node(
        node_id: &str,
        parent_node_id: Option<&str>,
        level_kind: &str,
        display_title: &str,
        narrative_order: i64,
        scene_file_relative_path: Option<&str>,
    ) -> StructureNodeInput {
        StructureNodeInput {
            node_id: node_id.to_string(),
            parent_node_id: parent_node_id.map(ToString::to_string),
            level_kind: level_kind.to_string(),
            display_title: display_title.to_string(),
            summary: String::new(),
            status: "draft".to_string(),
            narrative_order,
            scene_file_relative_path: scene_file_relative_path.map(ToString::to_string),
            format_preset_id: None,
            writing_mode: None,
        }
    }

    #[test]
    fn saves_chinese_nested_structure_with_stable_ids_and_idempotency() {
        let (project_id, project_directory, parent) = setup_structure_project("chinese-path");
        let act_id = db::new_stable_id();
        let sequence_id = db::new_stable_id();
        let scene_id = db::new_stable_id();
        let chinese_relative_path = format!("scenes/第一幕/0001-{scene_id}.md");
        let nodes = vec![
            node(&act_id, None, "act", "第一幕·雨夜渡口", 0, None),
            node(&sequence_id, Some(&act_id), "sequence", "第一场·灯火", 1, None),
            node(
                &scene_id,
                Some(&sequence_id),
                "scene",
                "沈砚与林清",
                2,
                Some(&chinese_relative_path),
            ),
        ];
        let absolute_scene_path = project_directory.join(&chinese_relative_path);
        files::write_scene_text(&project_directory, &chinese_relative_path, "沈砚推开门。").unwrap();
        assert!(absolute_scene_path.is_file());

        assert_eq!(save_project_structure(project_id.clone(), nodes.clone()).unwrap(), 3);
        assert_eq!(save_project_structure(project_id.clone(), nodes).unwrap(), 3);

        let connection = db::open_project_db(&project_directory).unwrap();
        let stored_path: String = connection
            .query_row(
                "SELECT scene_file_relative_path FROM structure_nodes WHERE node_id = ?1",
                [&scene_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stored_path, chinese_relative_path);
        let title: String = connection
            .query_row(
                "SELECT display_title FROM structure_nodes WHERE node_id = ?1",
                [&scene_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(title, "沈砚与林清");
        drop(connection);
        std::fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn rejects_cycles_traversal_and_duplicate_paths() {
        let first = db::new_stable_id();
        let second = db::new_stable_id();
        let cycle = vec![
            node(&first, Some(&second), "act", "第一幕", 0, None),
            node(&second, Some(&first), "sequence", "第二场", 1, None),
        ];
        assert!(validate_no_cycles(&cycle).is_err());
        assert!(validate_relative_scene_path("../escape.md").is_err());
        assert!(validate_relative_scene_path("characters/secret.json").is_err());
        assert!(validate_relative_scene_path("/absolute.md").is_err());
        let duplicate = vec![
            node(&first, None, "scene", "甲", 0, Some("scenes/0001-a.md")),
            node(&second, None, "scene", "乙", 1, Some("scenes/0001-a.md")),
        ];
        assert!(validate_input_batch(&duplicate).is_err());
        let mut invalid_mode = node(&first, None, "scene", "甲", 0, None);
        invalid_mode.writing_mode = Some("unknown".to_string());
        assert!(validate_input_batch(&[invalid_mode]).is_err());
    }

    #[test]
    fn persists_scene_writing_mode_and_format_preset_with_event_log() {
        let (project_id, project_directory, parent) = setup_structure_project("writing-format");
        let scene_id = db::new_stable_id();
        let mut scene = node(&scene_id, None, "scene", "雨夜渡口", 0, None);
        scene.writing_mode = Some("screenplay".to_string());
        scene.format_preset_id = Some("film-screenplay".to_string());
        assert_eq!(save_project_structure(project_id.clone(), vec![scene.clone()]).unwrap(), 1);
        assert_eq!(save_project_structure(project_id.clone(), vec![scene.clone()]).unwrap(), 1);

        {
            let connection = db::open_project_db(&project_directory).unwrap();
            let (preset, mode): (Option<String>, Option<String>) = connection
                .query_row(
                    "SELECT format_preset_id, writing_mode FROM structure_nodes WHERE node_id = ?1",
                    [&scene_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .unwrap();
            assert_eq!(preset.as_deref(), Some("film-screenplay"));
            assert_eq!(mode.as_deref(), Some("screenplay"));
            let event_count: i64 = connection
                .query_row(
                    "SELECT COUNT(*) FROM event_log WHERE project_id = ?1 AND entity_id = ?2",
                    [&project_id, &scene_id],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(event_count, 0);
        }

        scene.writing_mode = Some("prose".to_string());
        scene.format_preset_id = Some("novel-default".to_string());
        assert_eq!(save_project_structure(project_id.clone(), vec![scene]).unwrap(), 1);
        {
            let connection = db::open_project_db(&project_directory).unwrap();
            let (preset, mode): (Option<String>, Option<String>) = connection
                .query_row(
                    "SELECT format_preset_id, writing_mode FROM structure_nodes WHERE node_id = ?1",
                    [&scene_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .unwrap();
            assert_eq!(preset.as_deref(), Some("novel-default"));
            assert_eq!(mode.as_deref(), Some("prose"));
            let summary: String = connection
                .query_row(
                    "SELECT summary FROM event_log WHERE project_id = ?1 AND entity_id = ?2",
                    [&project_id, &scene_id],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(summary, "场景格式预设与写作模式变更");
        }
        std::fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn snapshot_query_helpers_read_locked_and_limit_ordered_records() {
        let (project_id, project_directory, parent) = setup_structure_project("snapshots");
        let connection = db::open_project_db(&project_directory).unwrap();
        let scene_id = db::new_stable_id();
        let first = snapshot::create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚初稿",
            Some("初稿留档"),
            SnapshotReason::BeforeAutosave,
            true,
        )
        .unwrap();
        let second = snapshot::archive_before_restore(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚定稿",
        )
        .unwrap();

        let listed = db::list_snapshots_for_project(&connection, &project_id, 10).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].snapshot_id, second.snapshot_id);
        let limited = db::list_snapshots_for_project(&connection, &project_id, 1).unwrap();
        assert_eq!(limited.len(), 1);
        let fetched = db::get_snapshot_record(&connection, &project_id, &first.snapshot_id)
            .unwrap()
            .unwrap();
        assert!(fetched.is_locked);
        drop(connection);
        std::fs::remove_dir_all(&parent).unwrap();
    }
}
