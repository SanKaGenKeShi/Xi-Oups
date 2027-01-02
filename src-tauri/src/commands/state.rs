use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::ai::OperationRegistry;
use crate::db::{self, FileToIndexConsistencyCheck};
use crate::events::{self, AdoptionStatus, EventLogInput, EventSource};
use crate::external_watch::ExternalWatchHandle;
use crate::files;
use crate::commands::search::HitStore;
use crate::snapshot::{self, SnapshotReason};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledCheckpointPolicy {
    pub enabled: bool,
    pub interval_minutes: u32,
    pub only_when_scene_dirty: bool,
    pub exclude_locked_snapshots: bool,
}

impl Default for ScheduledCheckpointPolicy {
    fn default() -> Self {
        Self {
            enabled: false,
            interval_minutes: 15,
            only_when_scene_dirty: true,
            exclude_locked_snapshots: true,
        }
    }
}

pub struct ScheduledCheckpointWorkerHandle {
    pub(crate) stop_flag: Arc<std::sync::atomic::AtomicBool>,
}

impl Drop for ScheduledCheckpointWorkerHandle {
    fn drop(&mut self) {
        use std::sync::atomic::Ordering;
        self.stop_flag.store(true, Ordering::Relaxed);
    }
}

pub struct CommandState {
    pub(crate) registry: Arc<OperationRegistry>,
    pub(crate) http_client: reqwest::Client,
    pub(crate) hit_store: Mutex<HitStore>,
    pub(crate) external_watches: Mutex<BTreeMap<String, ExternalWatchHandle>>,
    pub(crate) scheduled_checkpoint_policy: Mutex<ScheduledCheckpointPolicy>,
    pub(crate) last_checkpoint_at: Mutex<Option<String>>,
}

impl Default for CommandState {
    fn default() -> Self {
        Self {
            registry: Arc::new(OperationRegistry::new()),
            http_client: reqwest::Client::new(),
            hit_store: Mutex::new(HitStore::default()),
            external_watches: Mutex::new(BTreeMap::new()),
            scheduled_checkpoint_policy: Mutex::new(ScheduledCheckpointPolicy::default()),
            last_checkpoint_at: Mutex::new(None),
        }
    }
}

impl CommandState {
    pub(crate) fn http_client(&self) -> reqwest::Client {
        self.http_client.clone()
    }

    pub(crate) fn hit_store(&self) -> &Mutex<HitStore> {
        &self.hit_store
    }

    pub(crate) fn registry_handle(&self) -> Arc<OperationRegistry> {
        Arc::clone(&self.registry)
    }

    pub(crate) fn scene_hash_baseline(&self, project_directory: &Path) -> BTreeMap<String, String> {
        let Ok(connection) = db::open_project_db(project_directory) else {
            return BTreeMap::new();
        };
        let mut baseline = BTreeMap::new();
        let Ok(project_id) = connection.query_row(
            "SELECT project_id FROM projects WHERE project_directory = ?1",
            [project_directory.to_string_lossy().as_ref()],
            |row| row.get::<_, String>(0),
        ) else {
            return baseline;
        };
        let Ok(mut statement) = connection.prepare(
            "SELECT f.content_sha256, n.scene_file_relative_path
             FROM scene_fts f
             INNER JOIN structure_nodes n ON n.node_id = f.scene_id
             WHERE f.project_id = ?1 AND n.scene_file_relative_path IS NOT NULL",
        ) else {
            return baseline;
        };
        let Ok(iterated) = statement.query_map([&project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        }) else {
            return baseline;
        };
        for row in iterated.flatten() {
            baseline.insert(row.1, row.0);
        }
        baseline
    }

    pub(crate) fn register_external_watch(&self, project_directory: PathBuf, handle: ExternalWatchHandle) {
        self.external_watches
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(project_directory.to_string_lossy().into_owned(), handle);
    }

    pub(crate) fn has_external_watch(&self, project_directory: &Path) -> bool {
        self.external_watches
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .contains_key(&project_directory.to_string_lossy().into_owned())
    }

    pub(crate) fn update_external_watch_baseline(
        &self,
        project_directory: &Path,
        relative_path: &str,
        content_hash: Option<&str>,
    ) {
        let watches = self.external_watches.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(handle) = watches.get(&project_directory.to_string_lossy().into_owned()) {
            match content_hash {
                Some(hash) => handle.update_expected_hash(relative_path, hash.to_string()),
                None => handle.remove_expected_hash(relative_path),
            }
        }
    }

    pub(crate) fn stop_external_watches(&self) {
        let mut watches = self.external_watches.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        for (_, handle) in watches.iter_mut() {
            handle.stop();
        }
        watches.clear();
    }

    pub(crate) fn scheduled_checkpoint_policy(&self) -> ScheduledCheckpointPolicy {
        *self.scheduled_checkpoint_policy
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn set_scheduled_checkpoint_policy(&self, policy: ScheduledCheckpointPolicy) {
        *self.scheduled_checkpoint_policy
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = policy;
    }

    pub(crate) fn last_checkpoint_at(&self) -> Option<String> {
        self.last_checkpoint_at
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub(crate) fn mark_checkpoint_at(&self, checkpoint_at: String) {
        let mut last = self.last_checkpoint_at
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let should_advance = last
            .as_deref()
            .and_then(|previous| {
                let previous_ms = chrono::DateTime::parse_from_rfc3339(previous).ok()?.timestamp_millis();
                let next_ms = chrono::DateTime::parse_from_rfc3339(&checkpoint_at).ok()?.timestamp_millis();
                Some(next_ms > previous_ms)
            })
            .unwrap_or(true);
        if should_advance {
            *last = Some(checkpoint_at);
        }
    }

    pub(crate) fn default_projects_root(&self) -> PathBuf {
        let local_data = std::env::var_os("LOCALAPPDATA")
            .map(|local| PathBuf::from(local).join("XiOpus").join("projects"))
            .or_else(|| std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(|home| PathBuf::from(home).join("XiOpus").join("projects")));
        if let Some(root) = local_data {
            return root;
        }
        std::env::temp_dir().join("xiopus-logs").join("projects")
    }
}

pub(crate) fn validate_stable_id(identifier: &str, field_name: &str) -> Result<(), String> {
    uuid::Uuid::parse_str(identifier)
        .map(|_| ())
        .map_err(|_| format!("invalid {field_name}: expected UUIDv7"))
}

fn discover_project_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let configured = std::env::var_os("XIOPUS_PROJECTS_ROOT").map(PathBuf::from);
    if let Some(root) = configured {
        roots.push(root);
    }
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        roots.push(PathBuf::from(local_app_data).join("XiOpus").join("projects"));
    }
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        roots.push(PathBuf::from(home).join("XiOpus").join("projects"));
    }
    if let Ok(current_directory) = std::env::current_dir() {
        roots.push(current_directory);
    }
    roots
}

#[cfg(test)]
static TEST_PROJECT_ROOT_OVERRIDE: std::sync::Mutex<Option<PathBuf>> = std::sync::Mutex::new(None);

#[cfg(test)]
pub(crate) fn set_test_projects_root_override(directory: Option<PathBuf>) {
    *TEST_PROJECT_ROOT_OVERRIDE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = directory;
}

pub(crate) fn candidate_project_directories() -> BTreeMap<String, PathBuf> {
    let mut discovered = BTreeMap::new();
    #[cfg(test)]
    {
        let registered = TEST_PROJECT_DIRECTORIES
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if !registered.is_empty() {
            return registered
                .values()
                .map(|directory| (directory.to_string_lossy().into_owned(), directory.clone()))
                .collect();
        }
    }
    #[cfg(test)]
    let test_roots = TEST_PROJECT_ROOT_OVERRIDE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    #[cfg(test)]
    let roots: Vec<PathBuf> = test_roots.into_iter().collect();
    #[cfg(not(test))]
    let roots = discover_project_roots();
    for root in roots {
        let mut stack = vec![root];
        let mut visited = 0usize;
        while let Some(directory) = stack.pop() {
            visited += 1;
            if visited > 512 {
                break;
            }
            if !directory.is_dir() {
                continue;
            }
            if directory.join(db::INDEX_FILE_NAME).is_file() {
                discovered.insert(directory.to_string_lossy().into_owned(), directory.clone());
                continue;
            }
            if let Ok(entries) = fs::read_dir(&directory) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path.is_dir()
                        || path.file_name().is_some_and(|name| name.to_string_lossy().starts_with('.'))
                    {
                        continue;
                    }
                    if path.join(db::INDEX_FILE_NAME).is_file() {
                        discovered.insert(path.to_string_lossy().into_owned(), path);
                    } else {
                        stack.push(path);
                    }
                }
            }
        }
    }
    discovered
}

#[cfg(test)]
static TEST_PROJECT_DIRECTORIES: std::sync::Mutex<std::collections::BTreeMap<String, PathBuf>> =
    std::sync::Mutex::new(std::collections::BTreeMap::new());

#[cfg(test)]
pub(crate) fn registered_test_project_directory(project_id: &str) -> Option<PathBuf> {
    TEST_PROJECT_DIRECTORIES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(project_id)
        .cloned()
}

// 避免测试改写进程级环境变量。
#[cfg(test)]
pub(crate) fn register_test_project_directory(project_id: &str, directory: PathBuf) {
    TEST_PROJECT_DIRECTORIES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(project_id.to_string(), directory);
}

pub(crate) fn open_project_by_id(project_id: &str) -> Result<(Connection, PathBuf), String> {
    validate_stable_id(project_id, "projectId")?;
    let mut candidates: Vec<PathBuf> = Vec::new();
    #[cfg(test)]
    if let Some(registered_test_directory) = TEST_PROJECT_DIRECTORIES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(project_id)
        .cloned()
    {
        candidates.push(registered_test_directory);
    }
    if let Some(registered) = db::resolve_project_directory(project_id).map_err(|cause| cause.to_string())? {
        if !candidates.contains(&registered) {
            candidates.push(registered);
        }
    }
    candidates.extend(candidate_project_directories().into_values());
    for directory in candidates {
        let connection = db::open_project_db(&directory).map_err(|cause| cause.to_string())?;
        let found: Option<String> = connection
            .query_row(
                "SELECT project_id FROM projects WHERE project_id = ?1",
                [project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|cause| cause.to_string())?;
        if found.is_some() {
            return Ok((connection, directory));
        }
    }
    Err("project not found".to_string())
}

pub(crate) struct SceneRow {
    pub(crate) scene_id: String,
    pub(crate) relative_path: String,
    pub(crate) narrative_order: i64,
    pub(crate) display_title: String,
    pub(crate) body: String,
    pub(crate) updated_at: String,
}

/// 定时打点只写干净快照留档，不调用 AI、不改写正文真源。
/// 打点服务于崩溃恢复，捕获的是当前正文副本，因此不永久锁定；人工打点与定稿前留档由用户显式锁定。
pub(crate) fn create_scheduled_checkpoint_snapshot(
    state: &CommandState,
    project_directory: &Path,
    project_id: &str,
    scene_id: &str,
    relative_path: &str,
    body: &str,
    exclude_locked_snapshots: bool,
) -> Result<Option<crate::snapshot::SnapshotCreationResult>, String> {
    let mut connection = db::open_project_db(project_directory).map_err(|cause| cause.to_string())?;
    let content_hash = db::sha256_hex(body.as_bytes());
    let identical_snapshot_exists: bool = connection
        .query_row(
            "SELECT EXISTS (
                SELECT 1 FROM snapshots
                 WHERE project_id = ?1 AND scene_id = ?2 AND content_hash = ?3
             )",
            params![project_id, scene_id, content_hash],
            |row| row.get(0),
        )
        .map_err(|cause| cause.to_string())?;
    if identical_snapshot_exists {
        return Ok(None);
    }
    let locked_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1 AND scene_id = ?2 AND is_locked = 1",
            params![project_id, scene_id],
            |row| row.get(0),
        )
        .map_err(|cause| cause.to_string())?;
    if exclude_locked_snapshots && locked_count > 0 {
        return Ok(None);
    }
    let created = crate::snapshot::create_snapshot(
        &connection,
        project_directory,
        project_id,
        scene_id,
        body,
        Some("定时打点"),
        crate::snapshot::SnapshotReason::BeforeAutosave,
        false,
    )
    .map_err(|cause| cause.to_string())?;
    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    events::append_idempotent_event(
        &transaction,
        &EventLogInput {
            project_id: project_id.to_string(),
            entity_id: scene_id.to_string(),
            entity_type: "scene".to_string(),
            source: EventSource::Human,
            autonomy_level: "L1".to_string(),
            adoption_status: AdoptionStatus::NotApplicable,
            source_operation_id: None,
            summary: "定时打点留快照".to_string(),
            idempotency_key: Some(format!(
                "scheduled-checkpoint:{}:{content_hash}",
                relative_path
            )),
        },
    )
    .map_err(|cause| cause.to_string())?;
    transaction.commit().map_err(|cause| cause.to_string())?;
    state.mark_checkpoint_at(db::now_rfc3339());
    Ok(Some(created))
}

/// 后台按间隔检查每个已登记项目的 dirty 场景；仅留快照，绝不自动改写正文真源或调用 AI。
pub(crate) fn run_scheduled_checkpoint_pass(state: &CommandState) {
    let policy = state.scheduled_checkpoint_policy();
    if !policy.enabled {
        return;
    }
    let now_ms = Utc::now().timestamp_millis();
    let last_ms = state.last_checkpoint_at().and_then(|timestamp| {
        chrono::DateTime::parse_from_rfc3339(&timestamp)
            .ok()
            .map(|parsed| parsed.timestamp_millis())
    });
    // 无上一次打点时等待首次打点，避免刚启动即产生空快照。
    let Some(last_ms) = last_ms else {
        return;
    };
    if now_ms - last_ms < i64::from(policy.interval_minutes) * 60 * 1000 {
        return;
    }
    let Ok(dirty_markers) = crate::recovery::list_unclean_drafts(&crate::app_data_directory()) else {
        return;
    };

    for (_, project_directory) in candidate_project_directories() {
        let Ok(connection) = db::open_project_db(&project_directory) else {
            continue;
        };
        let Ok(project_id) = connection.query_row(
            "SELECT project_id FROM projects WHERE project_directory = ?1",
            [project_directory.to_string_lossy().as_ref()],
            |row| row.get::<_, String>(0),
        ) else {
            continue;
        };
        let dirty_paths: HashSet<String> = if policy.only_when_scene_dirty {
            dirty_markers
                .iter()
                .filter(|marker| marker.project_id == project_id)
                .map(|marker| marker.scene_relative_path.clone())
                .collect()
        } else {
            HashSet::new()
        };
        if policy.only_when_scene_dirty && dirty_paths.is_empty() {
            continue;
        }
        let Ok(scene_node_ids) = (|| -> rusqlite::Result<std::collections::BTreeMap<String, String>> {
            let mut statement = connection.prepare(
                "SELECT scene_file_relative_path, node_id FROM structure_nodes
                 WHERE project_id = ?1 AND scene_file_relative_path IS NOT NULL",
            )?;
            let rows = statement.query_map([&project_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?;
            rows.collect()
        })() else {
            continue;
        };
        let Ok(scene_files) = db::list_scene_files(&project_directory) else {
            continue;
        };
        drop(connection);
        for (relative_path, scene_path) in scene_files {
            if policy.only_when_scene_dirty && !dirty_paths.contains(&relative_path) {
                continue;
            }
            let Some(scene_id) = scene_node_ids.get(&relative_path) else {
                continue;
            };
            let Ok(body) = fs::read_to_string(&scene_path) else {
                continue;
            };
            let _ = create_scheduled_checkpoint_snapshot(
                state,
                &project_directory,
                &project_id,
                scene_id,
                &relative_path,
                &body,
                policy.exclude_locked_snapshots,
            );
        }
    }
}

const DEFAULT_AI_AUTONOMY_LEVEL: &str = "L1";

pub(crate) fn resolve_ai_autonomy_level(connection: &Connection, requested: Option<&str>) -> String {
    if let Some(level) = requested {
        if matches!(level, "L0" | "L1" | "L2" | "L3" | "L4") {
            return level.to_string();
        }
    }
    if let Ok(Some(value_json)) = connection
        .query_row(
            "SELECT value_json FROM settings WHERE scope = 'workspace' AND key = 'autonomyLevel'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()
    {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&value_json) {
            if let Some(level) = value.as_str() {
                if matches!(level, "L0" | "L1" | "L2" | "L3" | "L4") {
                    return level.to_string();
                }
            }
        }
    }
    DEFAULT_AI_AUTONOMY_LEVEL.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::ProjectMetadataFile;
    use crate::recovery;

    use crate::DATA_DIR_LOCK;

    fn create_checkpoint_test_project(
        parent: &Path,
        label: &str,
        scene_paths: &[&str],
        bodies: &[&str],
    ) -> (String, PathBuf, Vec<String>) {
        let project_id = db::new_stable_id();
        let metadata = ProjectMetadataFile {
            project_id: project_id.clone(),
            title: format!("定时打点测试·{label}"),
            ..Default::default()
        };
        let project_directory = files::initialize_project_layout(parent, label, &metadata).unwrap();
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
        let mut scene_ids = Vec::new();
        for (relative_path, body) in scene_paths.iter().zip(bodies.iter()) {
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
            scene_ids.push(scene_id);
        }
        register_test_project_directory(&project_id, project_directory.clone());
        (project_id, project_directory, scene_ids)
    }

    fn force_checkpoint_due(state: &CommandState) {
        // 生产策略限制 interval_minutes >= 1；测试用 0 分钟间隔让每轮打点立即到期。
        state.set_scheduled_checkpoint_policy(ScheduledCheckpointPolicy {
            enabled: true,
            interval_minutes: 0,
            only_when_scene_dirty: true,
            exclude_locked_snapshots: true,
        });
        state.mark_checkpoint_at((Utc::now() - chrono::Duration::minutes(1)).to_rfc3339());
    }

    fn count_rows(connection: &Connection, sql: &str, project_id: &str) -> i64 {
        connection
            .query_row(sql, [project_id], |row| row.get(0))
            .unwrap()
    }

    #[test]
    #[serial_test::serial]
    fn scheduled_checkpoint_reuses_scene_node_and_never_creates_locked_snapshots() {
        let _guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let parent = std::env::temp_dir().join(format!(
            "xiopus-state-checkpoint-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let data_directory = parent.join("数据");
        fs::create_dir_all(&data_directory).unwrap();
        let previous_data_dir = std::env::var_os("XIOPUS_DATA_DIR");
        unsafe { std::env::set_var("XIOPUS_DATA_DIR", &data_directory) };
        let relative_path = "scenes/0001-沈砚·初遇.md";
        let initial_body = "沈砚推开门，林清抬起头。";
        let (project_id, project_directory, scene_ids) = create_checkpoint_test_project(
            &parent,
            "长夜",
            &[relative_path],
            &[initial_body],
        );
        let state = CommandState::default();
        state.set_scheduled_checkpoint_policy(ScheduledCheckpointPolicy {
            enabled: true,
            interval_minutes: 0,
            only_when_scene_dirty: true,
            exclude_locked_snapshots: true,
        });
        recovery::mark_scene_dirty(
            &data_directory,
            &project_id,
            relative_path,
            &db::sha256_hex(initial_body.as_bytes()),
            &db::now_rfc3339(),
        )
        .unwrap();

        for revision in [
            "沈砚把灯调暗，林清抬起头。",
            "沈砚把灯调暗，林清合上信。",
            "沈砚把灯调暗，林清合上信。",
        ] {
            files::write_scene_text(&project_directory, relative_path, revision).unwrap();
            force_checkpoint_due(&state);
            run_scheduled_checkpoint_pass(&state);
        }

        let connection = db::open_project_db(&project_directory).unwrap();
        let node_count = count_rows(
            &connection,
            "SELECT COUNT(*) FROM structure_nodes WHERE project_id = ?1",
            &project_id,
        );
        assert_eq!(node_count, 1, "checkpoint must not create orphan structure nodes");
        let snapshot_count = count_rows(
            &connection,
            "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
            &project_id,
        );
        assert_eq!(snapshot_count, 2, "identical content must not create a duplicate snapshot");
        let locked_count = count_rows(
            &connection,
            "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1 AND is_locked = 1",
            &project_id,
        );
        assert_eq!(locked_count, 0, "scheduled snapshots must not be permanently locked");
        let snapshot_scene_ids: Vec<String> = {
            let mut statement = connection
                .prepare("SELECT scene_id FROM snapshots WHERE project_id = ?1")
                .unwrap();
            statement
                .query_map([&project_id], |row| row.get(0))
                .unwrap()
                .map(|row| row.unwrap())
                .collect()
        };
        assert_eq!(snapshot_scene_ids, vec![scene_ids[0].clone(), scene_ids[0].clone()]);
        drop(connection);
        match previous_data_dir {
            Some(value) => unsafe { std::env::set_var("XIOPUS_DATA_DIR", value) },
            None => unsafe { std::env::remove_var("XIOPUS_DATA_DIR") },
        }
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    #[serial_test::serial]
    fn scheduled_checkpoint_honors_dirty_only_and_processes_all_projects() {
        let _guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let parent = std::env::temp_dir().join(format!(
            "xiopus-state-checkpoint-multi-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let data_directory = parent.join("数据");
        fs::create_dir_all(&data_directory).unwrap();
        let previous_data_dir = std::env::var_os("XIOPUS_DATA_DIR");
        unsafe { std::env::set_var("XIOPUS_DATA_DIR", &data_directory) };

        let first_dirty = "scenes/0001-沈砚·初遇.md";
        let first_clean = "scenes/0002-林清·独白.md";
        let second_dirty = "scenes/0001-长夜·终章.md";
        let (first_project_id, first_directory, _) = create_checkpoint_test_project(
            &parent,
            "长夜",
            &[first_dirty, first_clean],
            &["沈砚推开门。", "林清独自坐下。"],
        );
        let (second_project_id, second_directory, _) = create_checkpoint_test_project(
            &parent,
            "黎明",
            &[second_dirty],
            &["天边泛白。"],
        );
        recovery::mark_scene_dirty(
            &data_directory,
            &first_project_id,
            first_dirty,
            &db::sha256_hex("沈砚推开门。".as_bytes()),
            &db::now_rfc3339(),
        )
        .unwrap();
        recovery::mark_scene_dirty(
            &data_directory,
            &second_project_id,
            second_dirty,
            &db::sha256_hex("天边泛白。".as_bytes()),
            &db::now_rfc3339(),
        )
        .unwrap();

        let state = CommandState::default();
        state.set_scheduled_checkpoint_policy(ScheduledCheckpointPolicy {
            enabled: true,
            interval_minutes: 1,
            only_when_scene_dirty: true,
            exclude_locked_snapshots: true,
        });
        force_checkpoint_due(&state);
        run_scheduled_checkpoint_pass(&state);

        let first_connection = db::open_project_db(&first_directory).unwrap();
        let first_snapshots: Vec<String> = {
            let mut statement = first_connection
                .prepare("SELECT scene_id FROM snapshots WHERE project_id = ?1")
                .unwrap();
            statement
                .query_map([&first_project_id], |row| row.get(0))
                .unwrap()
                .map(|row| row.unwrap())
                .collect()
        };
        assert_eq!(first_snapshots.len(), 1);
        let expected_first_id: String = first_connection
            .query_row(
                "SELECT node_id FROM structure_nodes WHERE project_id = ?1 AND scene_file_relative_path = ?2",
                params![&first_project_id, first_dirty],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(first_snapshots[0], expected_first_id);
        assert_eq!(
            count_rows(
                &first_connection,
                "SELECT COUNT(*) FROM structure_nodes WHERE project_id = ?1",
                &first_project_id
            ),
            2
        );
        drop(first_connection);

        let second_connection = db::open_project_db(&second_directory).unwrap();
        assert_eq!(
            count_rows(
                &second_connection,
                "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
                &second_project_id
            ),
            1,
            "pass must process every candidate project, not stop at the first"
        );
        assert_eq!(
            count_rows(
                &second_connection,
                "SELECT COUNT(*) FROM structure_nodes WHERE project_id = ?1",
                &second_project_id
            ),
            1
        );
        drop(second_connection);

        match previous_data_dir {
            Some(value) => unsafe { std::env::set_var("XIOPUS_DATA_DIR", value) },
            None => unsafe { std::env::remove_var("XIOPUS_DATA_DIR") },
        }
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    #[serial_test::serial]
    fn scheduled_checkpoint_respects_policy_interval_and_dirty_marker_filter() {
        let _guard = DATA_DIR_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let parent = std::env::temp_dir().join(format!(
            "xiopus-state-policy-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let data_directory = parent.join("数据");
        fs::create_dir_all(&data_directory).unwrap();
        let previous_data_dir = std::env::var_os("XIOPUS_DATA_DIR");
        unsafe { std::env::set_var("XIOPUS_DATA_DIR", &data_directory) };
        let dirty_path = "scenes/0001-沈砚·夜谈.md";
        let clean_path = "scenes/0002-林清·独白.md";
        let (project_id, project_directory, scene_ids) = create_checkpoint_test_project(
            &parent,
            "长夜",
            &[dirty_path, clean_path],
            &["沈砚推开门。", "林清独自坐下。"],
        );
        recovery::mark_scene_dirty(
            &data_directory,
            &project_id,
            dirty_path,
            &db::sha256_hex("沈砚推开门。".as_bytes()),
            &db::now_rfc3339(),
        )
        .unwrap();

        let state = CommandState::default();
        state.set_scheduled_checkpoint_policy(ScheduledCheckpointPolicy {
            enabled: false,
            interval_minutes: 0,
            only_when_scene_dirty: true,
            exclude_locked_snapshots: true,
        });
        state.mark_checkpoint_at((Utc::now() - chrono::Duration::minutes(1)).to_rfc3339());
        run_scheduled_checkpoint_pass(&state);
        assert_eq!(
            count_rows(
                &db::open_project_db(&project_directory).unwrap(),
                "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
                &project_id
            ),
            0,
            "disabled policy must not snapshot"
        );

        state.set_scheduled_checkpoint_policy(ScheduledCheckpointPolicy {
            enabled: true,
            interval_minutes: 15,
            only_when_scene_dirty: true,
            exclude_locked_snapshots: true,
        });
        run_scheduled_checkpoint_pass(&state);
        assert_eq!(
            count_rows(
                &db::open_project_db(&project_directory).unwrap(),
                "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
                &project_id
            ),
            0,
            "pass before interval elapses must not snapshot"
        );

        force_checkpoint_due(&state);
        run_scheduled_checkpoint_pass(&state);
        let connection = db::open_project_db(&project_directory).unwrap();
        let snapshot_scene_ids: Vec<String> = {
            let mut statement = connection
                .prepare("SELECT scene_id FROM snapshots WHERE project_id = ?1")
                .unwrap();
            statement
                .query_map([&project_id], |row| row.get(0))
                .unwrap()
                .map(|row| row.unwrap())
                .collect()
        };
        assert_eq!(snapshot_scene_ids, vec![scene_ids[0].clone()]);
        let event_count = count_rows(
            &connection,
            "SELECT COUNT(*) FROM event_log WHERE project_id = ?1",
            &project_id,
        );
        assert_eq!(event_count, 1, "each snapshot appends exactly one event log entry");
        drop(connection);

        match previous_data_dir {
            Some(value) => unsafe { std::env::set_var("XIOPUS_DATA_DIR", value) },
            None => unsafe { std::env::remove_var("XIOPUS_DATA_DIR") },
        }
        fs::remove_dir_all(parent).unwrap();
    }
    #[test]
    #[serial_test::serial]
    fn candidate_project_directories_discovers_indexed_project_subdirectories() {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-discovery-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let project_directory = parent.join(format!("xiopus-{}", db::new_stable_id()));
        fs::create_dir_all(&project_directory).unwrap();
        {
            let _connection = db::open_project_db(&project_directory).unwrap();
        }
        set_test_projects_root_override(Some(parent.clone()));
        let discovered = candidate_project_directories();
        assert!(discovered.contains_key(&project_directory.to_string_lossy().into_owned()));
        set_test_projects_root_override(None);
        fs::remove_dir_all(&parent).unwrap();
    }

}
