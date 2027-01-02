//! 回收站软删除：先把真源文件原子移入项目内 .trash，再在短事务内清理投影并追加事件日志。
//! 还原前先核对原位置未被占用，绝不静默覆写；引用影响只返回统计，不改动卡片或正文。

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db;
use crate::files::{self, write_atomic_text};

const TRASH_DIRECTORY: &str = ".trash";
const TRASH_MANIFEST_FILE_NAME: &str = "trash-manifest.json";
const SECONDS_PER_DAY: u64 = 86_400;
pub const DEFAULT_TRASH_RETENTION_DAYS: u64 = 30;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrashEntry {
    pub trash_id: String,
    pub project_id: String,
    pub original_relative_path: String,
    pub trashed_relative_path: String,
    pub content_hash: String,
    pub deleted_at: String,
    pub reference_impact: TrashReferenceImpact,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrashReferenceImpact {
    pub referencing_card_paths: Vec<String>,
    pub referencing_scene_paths: Vec<String>,
    pub referencing_scene_card_paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrashRetentionReport {
    pub removed_count: usize,
    pub remaining_count: usize,
    pub removed_trash_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TrashErrorCode {
    InvalidPath,
    NotFound,
    TargetOccupied,
    InvalidContentHash,
}

fn validate_stable_id(identifier: &str, field_name: &str) -> Result<(), String> {
    uuid::Uuid::parse_str(identifier)
        .map(|_| ())
        .map_err(|_| format!("invalid {field_name}: expected UUIDv7"))
}

fn validate_trash_id(trash_id: &str) -> Result<(), String> {
    validate_stable_id(trash_id, "trashId")
}

fn trashed_relative_path(trash_id: &str, extension: &str) -> String {
    format!("{TRASH_DIRECTORY}/trashed-{trash_id}.{extension}")
}

fn trash_directory(project_directory: &Path) -> PathBuf {
    project_directory.join(TRASH_DIRECTORY)
}

fn manifest_path(project_directory: &Path) -> PathBuf {
    trash_directory(project_directory).join(TRASH_MANIFEST_FILE_NAME)
}

fn read_manifest(project_directory: &Path) -> Result<Vec<TrashEntry>, String> {
    let path = manifest_path(project_directory);
    let content = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let entries: Vec<TrashEntry> = serde_json::from_str(&content).map_err(|error| error.to_string())?;
    Ok(entries
        .into_iter()
        .filter(|entry| {
            files::validate_scene_relative_segments(&entry.original_relative_path).is_ok()
                && files::validate_scene_relative_segments(&entry.trashed_relative_path).is_ok()
        })
        .collect())
}

fn write_manifest(project_directory: &Path, entries: &[TrashEntry]) -> Result<(), String> {
    let serialized = serde_json::to_string_pretty(entries).map_err(|error| error.to_string())?;
    write_atomic_text(&manifest_path(project_directory), &serialized)
        .map_err(|error| error.to_string())
}

fn resolve_within_project(project_directory: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let resolved = files::resolve_scene_path(project_directory, relative_path)
        .map_err(|_| TrashErrorCode::InvalidPath.as_str().to_string())?;
    let canonical_root = project_directory
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_resolved = match resolved.canonicalize() {
        Ok(path) => path,
        Err(_) => {
            // 目标尚不存在（还原前路径或回收站目标），沿现有祖先目录做规范路径校验。
            let mut ancestor = resolved.parent();
            let mut canonical_ancestor = None;
            while let Some(candidate) = ancestor {
                if let Ok(canonical) = candidate.canonicalize() {
                    canonical_ancestor = Some(canonical);
                    break;
                }
                ancestor = candidate.parent();
            }
            canonical_ancestor.unwrap_or(resolved.clone())
        }
    };
    if !canonical_resolved.starts_with(&canonical_root) {
        return Err(TrashErrorCode::InvalidPath.as_str().to_string());
    }
    Ok(resolved)
}

fn collect_relative_texts(
    project_directory: &Path,
    directory: &Path,
    extension: &str,
    found: &mut Vec<(String, String)>,
) -> Result<(), String> {
    if !directory.is_dir()
        || project_directory
            .canonicalize()
            .ok()
            .zip(directory.canonicalize().ok())
            .is_some_and(|(root, branch)| !branch.starts_with(root))
    {
        return Ok(());
    }
    for entry in fs::read_dir(directory).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            collect_relative_texts(project_directory, &path, extension, found)?;
        } else if path.is_file()
            && !db::is_temporary_file(&path)
            && path.extension().and_then(|value| value.to_str()) == Some(extension)
        {
            let relative = path
                .strip_prefix(project_directory)
                .map_err(|error| error.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            if relative.starts_with(&format!("{TRASH_DIRECTORY}/")) {
                continue;
            }
            found.push((relative, fs::read_to_string(path).map_err(|error| error.to_string())?));
        }
    }
    Ok(())
}

/// 引用影响按相对路径字符串出现统计：设定卡 JSON 与其余场景正文提及被删路径即计入，不推断语义。
pub fn inspect_reference_impact(
    project_directory: &Path,
    original_relative_path: &str,
) -> Result<TrashReferenceImpact, String> {
    files::validate_scene_relative_segments(original_relative_path)
        .map_err(|_| TrashErrorCode::InvalidPath.as_str().to_string())?;
    let mut all_texts = Vec::new();
    for directory in ["characters", "outline", "settings", "scenes"] {
        let extension = if directory == "scenes" { "md" } else { "json" };
        collect_relative_texts(
            project_directory,
            &project_directory.join(directory),
            extension,
            &mut all_texts,
        )?;
    }
    let mut referencing_card_paths = BTreeSet::new();
    let mut referencing_scene_card_paths = BTreeSet::new();
    let mut referencing_scene_paths = Vec::new();
    for (relative, body) in all_texts {
        if relative == original_relative_path {
            continue;
        }
        let mentions = body.contains(original_relative_path);
        if !mentions {
            continue;
        }
        if relative.starts_with("scenes/") {
            referencing_scene_paths.push(relative);
        } else if relative.starts_with("outline/cards/") {
            referencing_scene_card_paths.insert(relative);
        } else {
            referencing_card_paths.insert(relative);
        }
    }
    Ok(TrashReferenceImpact {
        referencing_card_paths: referencing_card_paths.into_iter().collect(),
        referencing_scene_paths,
        referencing_scene_card_paths: referencing_scene_card_paths.into_iter().collect(),
    })
}

fn remove_scene_projection(
    transaction: &rusqlite::Transaction<'_>,
    scene_id: &str,
) -> Result<(), String> {
    transaction
        .execute("DELETE FROM scene_fts WHERE scene_id = ?1", [scene_id])
        .map_err(|error| error.to_string())?;
    transaction
        .execute("DELETE FROM scene_bigram_fallback WHERE scene_id = ?1", [scene_id])
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn scene_id_for_relative_path(
    connection: &rusqlite::Connection,
    project_id: &str,
    relative_path: &str,
) -> Result<Option<String>, String> {
    let exact = connection
        .query_row(
            "SELECT node_id FROM structure_nodes
              WHERE project_id = ?1 AND scene_file_relative_path = ?2",
            params![project_id, relative_path],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if exact.is_some() {
        return Ok(exact);
    }
    let candidate_name = Path::new(relative_path)
        .file_name()
        .and_then(|name| name.to_str());
    let mut statement = connection
        .prepare(
            "SELECT node_id, scene_file_relative_path FROM structure_nodes
              WHERE project_id = ?1 AND scene_file_relative_path IS NOT NULL",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|error| error.to_string())?;
    for row_result in rows {
        let (node_id, existing_path) = row_result.map_err(|error| error.to_string())?;
        if files::detect_scene_path_collision(relative_path, [existing_path.as_str()]).is_some()
            || candidate_name.is_some_and(|name| existing_path.ends_with(&format!("-{name}")))
        {
            return Ok(Some(node_id));
        }
    }
    Ok(None)
}

fn next_entity_version(
    connection: &rusqlite::Connection,
    project_id: &str,
    entity_id: &str,
) -> Result<i64, String> {
    let maximum: i64 = connection
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM event_log
              WHERE project_id = ?1 AND entity_id = ?2",
            params![project_id, entity_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    Ok(maximum + 1)
}

/// 任一步失败不留下半删除状态。
pub fn soft_delete_scene(
    project_id: &str,
    original_relative_path: &str,
) -> Result<TrashEntry, String> {
    let (mut connection, project_directory) = crate::commands::open_project_by_id(project_id)?;
    files::validate_scene_relative_segments(original_relative_path)
        .map_err(|_| TrashErrorCode::InvalidPath.as_str().to_string())?;
    if !original_relative_path.starts_with("scenes/") {
        return Err(TrashErrorCode::InvalidPath.as_str().to_string());
    }
    let source_path = resolve_within_project(&project_directory, original_relative_path)?;
    if !source_path.is_file() {
        return Err(TrashErrorCode::NotFound.as_str().to_string());
    }
    let body = fs::read_to_string(&source_path).map_err(|error| error.to_string())?;
    let content_hash = db::sha256_hex(body.as_bytes());
    let extension = source_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("md");
    let trash_id = db::new_stable_id();
    let destination_relative_path = trashed_relative_path(&trash_id, extension);
    let destination_path = resolve_within_project(&project_directory, &destination_relative_path)?;
    if destination_path.exists() {
        return Err(TrashErrorCode::TargetOccupied.as_str().to_string());
    }
    fs::create_dir_all(trash_directory(&project_directory)).map_err(|error| error.to_string())?;
    fs::rename(&source_path, &destination_path).map_err(|error| error.to_string())?;

    let reference_impact = inspect_reference_impact(&project_directory, original_relative_path)?;
    let entry = TrashEntry {
        trash_id: trash_id.clone(),
        project_id: project_id.to_string(),
        original_relative_path: original_relative_path.to_string(),
        trashed_relative_path: destination_relative_path,
        content_hash,
        deleted_at: db::now_rfc3339(),
        reference_impact,
    };

    let result = (|| -> Result<(), String> {
        let transaction = connection.transaction().map_err(|error| error.to_string())?;
        let scene_id = scene_id_for_relative_path(&transaction, project_id, original_relative_path)?;
        if let Some(scene_id) = &scene_id {
            remove_scene_projection(&transaction, scene_id)?;
        }
        let version = next_entity_version(&transaction, project_id, &trash_id)?;
        db::append_event_log(
            &transaction,
            project_id,
            &trash_id,
            "trash_entry",
            version,
            "human",
            "L0",
            "not_applicable",
            None,
            &format!("软删除场景·{original_relative_path}"),
        )
        .map_err(|error| error.to_string())?;
        transaction.execute(
            "UPDATE structure_nodes SET scene_file_relative_path = NULL, updated_at = ?2
              WHERE project_id = ?3 AND scene_file_relative_path = ?1",
            params![original_relative_path, db::now_rfc3339(), project_id],
        ).map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())
    })();
    if let Err(error) = result {
        let _ = fs::rename(&destination_path, &source_path);
        return Err(error);
    }
    let mut entries = read_manifest(&project_directory)?;
    entries.retain(|candidate| candidate.trash_id != trash_id);
    entries.push(entry.clone());
    if let Err(error) = write_manifest(&project_directory, &entries) {
        let _ = fs::rename(&destination_path, &source_path);
        return Err(error);
    }
    Ok(entry)
}

pub fn list_trash_entries(project_id: &str) -> Result<Vec<TrashEntry>, String> {
    let (_connection, project_directory) = crate::commands::open_project_by_id(project_id)?;
    let mut entries = read_manifest(&project_directory)?
        .into_iter()
        .filter(|entry| entry.project_id == project_id)
        .collect::<Vec<_>>();
    entries.sort_by(|first, second| first.deleted_at.cmp(&second.deleted_at));
    Ok(entries)
}

/// 还原前强制核对原位置空闲与回收站文件哈希，防止外部改动或占用被静默覆盖。
pub fn restore_from_trash(project_id: &str, trash_id: &str) -> Result<TrashEntry, String> {
    validate_trash_id(trash_id)?;
    let (mut connection, project_directory) = crate::commands::open_project_by_id(project_id)?;
    let mut entries = read_manifest(&project_directory)?;
    let position = entries
        .iter()
        .position(|entry| entry.project_id == project_id && entry.trash_id == trash_id)
        .ok_or_else(|| TrashErrorCode::NotFound.as_str().to_string())?;
    let entry = entries[position].clone();
    let source_path = files::resolve_scene_path(&project_directory, &entry.trashed_relative_path)
        .map_err(|_| TrashErrorCode::InvalidPath.as_str().to_string())?;
    let target_path = files::resolve_scene_path(&project_directory, &entry.original_relative_path)
        .map_err(|_| TrashErrorCode::InvalidPath.as_str().to_string())?;
    if !source_path.is_file() {
        return Err(TrashErrorCode::NotFound.as_str().to_string());
    }
    let body = fs::read_to_string(&source_path).map_err(|error| error.to_string())?;
    if db::sha256_hex(body.as_bytes()) != entry.content_hash {
        return Err(TrashErrorCode::InvalidContentHash.as_str().to_string());
    }
    if target_path.exists() {
        return Err(TrashErrorCode::TargetOccupied.as_str().to_string());
    }

    fs::rename(&source_path, &target_path).map_err(|error| error.to_string())?;
    let result = (|| -> Result<(), String> {
        let transaction = connection.transaction().map_err(|error| error.to_string())?;
        let scene_id = scene_id_for_relative_path(&transaction, project_id, &entry.original_relative_path)?
            .unwrap_or_else(db::new_stable_id);
        let hash = db::sha256_hex(body.as_bytes());
        db::upsert_scene_projection(
            &transaction,
            project_id,
            &scene_id,
            &entry.original_relative_path,
            &body,
            &hash,
        )
        .map_err(|error| error.to_string())?;
        let version = next_entity_version(&transaction, project_id, &trash_id)?;
        db::append_event_log(
            &transaction,
            project_id,
            &trash_id,
            "trash_entry",
            version,
            "human",
            "L0",
            "not_applicable",
            None,
            &format!("从回收站还原·{}", entry.original_relative_path),
        )
        .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())
    })();
    if let Err(error) = result {
        let _ = fs::rename(&target_path, &source_path);
        return Err(error);
    }
    entries.remove(position);
    write_manifest(&project_directory, &entries)?;
    Ok(entry)
}


pub fn purge_expired_trash(
    project_id: &str,
    retention_days: u64,
    now: SystemTime,
) -> Result<TrashRetentionReport, String> {
    let (_connection, project_directory) = crate::commands::open_project_by_id(project_id)?;
    let mut entries = read_manifest(&project_directory)?;
    let retention = Duration::from_secs(retention_days.saturating_mul(SECONDS_PER_DAY));
    let now_seconds = now
        .duration_since(SystemTime::UNIX_EPOCH)
        .ok()
        .and_then(|elapsed| i64::try_from(elapsed.as_secs()).ok())
        .unwrap_or(i64::MAX);
    let cutoff_seconds = now_seconds.saturating_sub(i64::try_from(retention.as_secs()).unwrap_or(i64::MAX));
    let mut removed_trash_ids = Vec::new();
    let mut remaining = Vec::new();
    for entry in entries.drain(..) {
        let deleted_seconds = chrono::DateTime::parse_from_rfc3339(&entry.deleted_at)
            .ok()
            .map(|parsed| parsed.timestamp());
        let expired = entry.project_id == project_id
            && deleted_seconds.is_some_and(|deleted| deleted <= cutoff_seconds)
            && entry.trashed_relative_path.starts_with(&format!("{TRASH_DIRECTORY}/"));
        if expired {
            let path = files::resolve_scene_path(&project_directory, &entry.trashed_relative_path)
                .map_err(|_| TrashErrorCode::InvalidPath.as_str().to_string())?;
            if path.is_file() {
                fs::remove_file(path).map_err(|error| error.to_string())?;
            }
            removed_trash_ids.push(entry.trash_id.clone());
        } else {
            remaining.push(entry);
        }
    }
    let removed_count = removed_trash_ids.len();
    write_manifest(&project_directory, &remaining)?;
    Ok(TrashRetentionReport {
        removed_count,
        remaining_count: remaining.len(),
        removed_trash_ids,
    })
}

impl TrashErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidPath => "invalid_path",
            Self::NotFound => "not_found",
            Self::TargetOccupied => "target_occupied",
            Self::InvalidContentHash => "invalid_content_hash",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::ProjectMetadataFile;

    struct TrashTestContext {
        project_id: String,
        parent: PathBuf,
        _test_guard: std::sync::MutexGuard<'static, ()>,
    }

    impl TrashTestContext {
        fn project_directory(&self) -> PathBuf {
            self.parent.join("长夜作品")
        }
    }

    impl Drop for TrashTestContext {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.parent);
        }
    }

    static TRASH_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn initialize_test_project(label: &str) -> TrashTestContext {
        let test_guard = TRASH_TEST_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let parent = std::env::temp_dir().join(format!(
            "xiopus-trash-test-{}-{label}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let project_id = db::new_stable_id();
        let metadata = ProjectMetadataFile {
            project_id: project_id.clone(),
            title: "回收站测试·长夜".to_string(),
            ..Default::default()
        };
        let project_directory = files::initialize_project_layout(&parent, "长夜作品", &metadata).unwrap();
        crate::db::upsert_project(
            &db::open_project_db(&project_directory).unwrap(),
            &project_id,
            &metadata.title,
            "novel",
            "novel-default",
            &project_directory,
        )
        .unwrap();
        crate::commands::register_test_project_directory(&project_id, project_directory);
        TrashTestContext {
            project_id,
            parent,
            _test_guard: test_guard,
        }
    }

    #[test]
    fn soft_delete_and_restore_preserve_chinese_path_and_projection() {
        let test_project = initialize_test_project("round-trip");
        let project_id = test_project.project_id.clone();
        let project_directory = test_project.project_directory();
        let relative_path = "scenes/0001-沈砚与林清·初遇.md";
        let body = "沈砚推开门，林清抬起头。";
        let original_hash = db::sha256_hex(body.as_bytes());
        files::write_scene_text(&project_directory, relative_path, body).unwrap();
        let mut connection = db::open_project_db(&project_directory).unwrap();
        let transaction = connection.transaction().unwrap();
        let scene_id = db::new_stable_id();
        db::upsert_scene_projection(&transaction, &project_id, &scene_id, relative_path, body, &original_hash)
            .unwrap();
        transaction.commit().unwrap();
        drop(connection);

        let entry = soft_delete_scene(&project_id, relative_path).unwrap();
        assert_eq!(entry.original_relative_path, relative_path);
        assert_eq!(entry.content_hash, original_hash);
        assert!(!project_directory.join(relative_path).exists());
        assert!(project_directory.join(&entry.trashed_relative_path).is_file());
        assert_eq!(list_trash_entries(&project_id).unwrap().len(), 1);
        assert!(scene_id_for_relative_path(&db::open_project_db(&project_directory).unwrap(), &project_id, relative_path)
            .unwrap()
            .is_none());

        let restored = restore_from_trash(&project_id, &entry.trash_id).unwrap();
        assert_eq!(restored.original_relative_path, relative_path);
        assert_eq!(files::read_scene_text(&project_directory, relative_path).unwrap(), body);
        assert!(!project_directory.join(&entry.trashed_relative_path).exists());
        assert_eq!(list_trash_entries(&project_id).unwrap().len(), 0);
    }

    #[test]
    fn restore_refuses_occupied_target_and_rejects_traversal() {
        let test_project = initialize_test_project("occupied");
        let project_id = test_project.project_id.clone();
        let project_directory = test_project.project_directory();
        let relative_path = "scenes/0002-夜谈.md";
        files::write_scene_text(&project_directory, relative_path, "第一版正文").unwrap();
        let entry = soft_delete_scene(&project_id, relative_path).unwrap();
        files::write_scene_text(&project_directory, relative_path, "外部新建的冲突正文").unwrap();

        assert_eq!(
            restore_from_trash(&project_id, &entry.trash_id).unwrap_err(),
            TrashErrorCode::TargetOccupied.as_str()
        );
        assert_eq!(
            files::read_scene_text(&project_directory, relative_path).unwrap(),
            "外部新建的冲突正文"
        );
        assert_eq!(
            soft_delete_scene(&project_id, "../escape.md").unwrap_err(),
            TrashErrorCode::InvalidPath.as_str()
        );
        assert_eq!(
            soft_delete_scene(&project_id, "characters/不该删除.md").unwrap_err(),
            TrashErrorCode::InvalidPath.as_str()
        );
    }

    #[test]
    fn retention_removes_only_expired_entries_with_chinese_paths() {
        let test_project = initialize_test_project("retention");
        let project_id = test_project.project_id.clone();
        let project_directory = test_project.project_directory();
        let old_path = "scenes/0003-旧稿·沈砚.md";
        let recent_path = "scenes/0004-新稿·林清.md";
        files::write_scene_text(&project_directory, old_path, "旧稿正文").unwrap();
        files::write_scene_text(&project_directory, recent_path, "新稿正文").unwrap();
        let old_entry = soft_delete_scene(&project_id, old_path).unwrap();
        let recent_entry = soft_delete_scene(&project_id, recent_path).unwrap();
        // 固定一个 30 天后的清理时刻，使两条记录的 expired 判定脱离时钟抖动。
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_900_000_000);
        let cutoff = 1_900_000_000 - DEFAULT_TRASH_RETENTION_DAYS as u64 * 86_400;
        {
            let mut entries = read_manifest(&project_directory).unwrap();
            for entry in &mut entries {
                let deleted_seconds = if entry.trash_id == old_entry.trash_id {
                    cutoff - 120
                } else {
                    assert_eq!(entry.trash_id, recent_entry.trash_id);
                    cutoff + 120
                };
                entry.deleted_at = chrono::DateTime::<chrono::Utc>::from(
                    SystemTime::UNIX_EPOCH + Duration::from_secs(deleted_seconds)
                ).to_rfc3339();
            }
            write_manifest(&project_directory, &entries).unwrap();
        }
        let report = purge_expired_trash(&project_id, DEFAULT_TRASH_RETENTION_DAYS, now).unwrap();

        assert_eq!(report.removed_count, 1);
        assert_eq!(report.remaining_count, 1);
        assert!(report.removed_trash_ids.contains(&old_entry.trash_id));
        assert!(!report.removed_trash_ids.contains(&recent_entry.trash_id));
        assert!(!project_directory.join(&old_entry.trashed_relative_path).exists());
        assert!(project_directory.join(&recent_entry.trashed_relative_path).is_file());
        assert_eq!(list_trash_entries(&project_id).unwrap().len(), 1);
    }

    #[test]
    fn reference_impact_counts_card_and_scene_mentions() {
        let test_project = initialize_test_project("references");
        let project_id = test_project.project_id.clone();
        let project_directory = test_project.project_directory();
        let target = "scenes/0005-沈砚·终章.md";
        let other = "scenes/0006-尾声.md";
        files::write_scene_text(&project_directory, target, "终章正文").unwrap();
        files::write_scene_text(&project_directory, other, "尾声引用了 scenes/0005-沈砚·终章.md").unwrap();
        write_atomic_text(
            &project_directory.join("characters/沈砚.json"),
            "{\"cardId\":\"沈砚\",\"note\":\"scenes/0005-沈砚·终章.md\"}",
        )
        .unwrap();
        let impact = inspect_reference_impact(&project_directory, target).unwrap();
        assert_eq!(impact.referencing_card_paths, vec!["characters/沈砚.json".to_string()]);
        assert_eq!(impact.referencing_scene_paths, vec![other.to_string()]);
        let deleted = soft_delete_scene(&project_id, target).unwrap();
        assert_eq!(deleted.reference_impact.referencing_card_paths, impact.referencing_card_paths);
        assert_eq!(deleted.reference_impact.referencing_scene_paths, impact.referencing_scene_paths);
    }

    #[test]
    fn reference_impact_groups_outline_scene_cards_and_ignores_trash_entries() {
        let test_project = initialize_test_project("outline-references");
        let project_directory = test_project.project_directory();
        write_atomic_text(
            &project_directory.join("outline/cards/第一幕.json"),
            r#"{"title":"第一幕","ref":"scenes/0001-沈砚.md"}"#,
        )
        .unwrap();
        write_atomic_text(
            &project_directory.join(".trash/trash-manifest.json"),
            r#"[{"original_relative_path":"scenes/0001-沈砚.md"}]"#,
        )
        .unwrap();
        let impact = inspect_reference_impact(&project_directory, "scenes/0001-沈砚.md").unwrap();
        assert_eq!(
            impact.referencing_scene_card_paths,
            vec!["outline/cards/第一幕.json".to_string()]
        );
        assert!(impact.referencing_card_paths.is_empty());
        assert!(impact.referencing_scene_paths.is_empty());
    }
}

