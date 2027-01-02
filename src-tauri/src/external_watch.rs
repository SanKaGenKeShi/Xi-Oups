//! 零新增依赖的外部场景变更检测：按固定间隔轮询 scenes 目录，复用哈希比对判断外部编辑。
//! 只产出变更事件，绝不自动改写正文；调用方在 buffer dirty 时提示冲突，由人工裁决。

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::db;
use crate::files::{self, ExternalChangeStatus};

const DEFAULT_POLL_INTERVAL: Duration = Duration::from_secs(2);
const SCENES_DIRECTORY: &str = "scenes";
const TEMPORARY_PREFIX: &str = ".xiopus-tmp-";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExternalSceneChangeKind {
    Unchanged,
    Modified,
    Missing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSceneChangeEvent {
    pub project_directory: String,
    pub relative_path: String,
    pub expected_content_hash: String,
    pub observed_content_hash: Option<String>,
    pub status: ExternalSceneChangeKind,
}

pub struct ExternalWatchHandle {
    stop_flag: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
    expected_hashes: Arc<Mutex<BTreeMap<String, String>>>,
}

impl ExternalWatchHandle {
    /// 应用自身保存后同步基线哈希，避免把自身写入误报为外部冲突。
    pub fn update_expected_hash(&self, relative_path: &str, content_hash: String) {
        self.expected_hashes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(relative_path.to_string(), content_hash);
    }

    pub fn remove_expected_hash(&self, relative_path: &str) {
        self.expected_hashes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(relative_path);
    }

    pub fn is_stopped(&self) -> bool {
        self.stop_flag.load(Ordering::Relaxed)
    }

    /// Drop 也调用 stop，防止后台线程泄漏。
    pub fn stop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

impl Drop for ExternalWatchHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

fn scene_relative_paths(project_directory: &std::path::Path) -> Result<Vec<String>, String> {
    let scenes_directory = project_directory.join(SCENES_DIRECTORY);
    if !scenes_directory.exists() {
        return Ok(Vec::new());
    }
    let mut relative_paths = Vec::new();
    for entry in fs::read_dir(&scenes_directory).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_name = entry.file_name();
        let name = file_name.to_string_lossy();
        if entry.path().is_file()
            && !name.starts_with(TEMPORARY_PREFIX)
            && !db::is_temporary_file(&entry.path())
        {
            relative_paths.push(format!("{SCENES_DIRECTORY}/{name}"));
        }
    }
    relative_paths.sort();
    Ok(relative_paths)
}

fn hash_if_present(project_directory: &std::path::Path, relative_path: &str) -> Result<Option<String>, String> {
    let absolute_path = files::resolve_scene_path(project_directory, relative_path)
        .map_err(|error| error.to_string())?;
    match fs::read_to_string(&absolute_path) {
        Ok(body) => Ok(Some(db::sha256_hex(body.as_bytes()))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// `expected_hashes` 缺失的场景视为新增外部文件。
/// self-write 过滤：应用自身保存应先把新内容哈希更新到基线（或传入本次写入的哈希），
/// 使轮询仅对来自其他编辑器的改动产生 `Modified`，避免把自身原子保存误报为冲突。
pub fn poll_external_scene_changes(
    project_directory: &std::path::Path,
    expected_hashes: &BTreeMap<String, String>,
) -> Result<Vec<ExternalSceneChangeEvent>, String> {
    let observed_paths = scene_relative_paths(project_directory)?;
    let mut checked_paths = expected_hashes.keys().cloned().collect::<Vec<_>>();
    for path in observed_paths {
        if !checked_paths.contains(&path) {
            checked_paths.push(path);
        }
    }
    checked_paths.sort();
    checked_paths.dedup();

    let mut events = Vec::new();
    for relative_path in checked_paths {
        let expected_hash = expected_hashes.get(&relative_path).cloned().unwrap_or_default();
        let observed_hash = hash_if_present(project_directory, &relative_path)?;
        let status = match files::detect_external_scene_change(
            project_directory,
            &relative_path,
            &expected_hash,
        )
        .map_err(|error| error.to_string())?
        {
            ExternalChangeStatus::Unchanged => ExternalSceneChangeKind::Unchanged,
            ExternalChangeStatus::ExternallyModified => ExternalSceneChangeKind::Modified,
            ExternalChangeStatus::Missing => ExternalSceneChangeKind::Missing,
        };
        events.push(ExternalSceneChangeEvent {
            project_directory: project_directory.to_string_lossy().into_owned(),
            relative_path,
            expected_content_hash: expected_hash,
            observed_content_hash: observed_hash,
            status,
        });
    }
    Ok(events)
}

/// 启动后台轮询线程。回调仅在检测到 `Modified` 或 `Missing` 时触发，过滤 `Unchanged`。
pub fn start_external_watch(
    project_directory: PathBuf,
    expected_hashes: BTreeMap<String, String>,
    on_change: impl Fn(ExternalSceneChangeEvent) + Send + 'static,
) -> ExternalWatchHandle {
    start_external_watch_with_interval(project_directory, expected_hashes, DEFAULT_POLL_INTERVAL, on_change)
}

pub fn start_external_watch_with_interval(
    project_directory: PathBuf,
    expected_hashes: BTreeMap<String, String>,
    poll_interval: Duration,
    on_change: impl Fn(ExternalSceneChangeEvent) + Send + 'static,
) -> ExternalWatchHandle {
    let stop_flag = Arc::new(AtomicBool::new(false));
    let worker_stop_flag = Arc::clone(&stop_flag);
    let expected_hashes = Arc::new(Mutex::new(expected_hashes));
    let worker_expected_hashes = Arc::clone(&expected_hashes);
    let worker = thread::spawn(move || {
        while !worker_stop_flag.load(Ordering::Relaxed) {
            let baseline = worker_expected_hashes
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .clone();
            match poll_external_scene_changes(&project_directory, &baseline) {
                Ok(events) => {
                    for event in events {
                        if worker_stop_flag.load(Ordering::Relaxed) {
                            break;
                        }
                        if event.status != ExternalSceneChangeKind::Unchanged {
                            on_change(event);
                        }
                    }
                }
                Err(_) => {}
            }
            thread::sleep(poll_interval);
        }
    });
    ExternalWatchHandle {
        stop_flag,
        worker: Some(worker),
        expected_hashes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::ProjectMetadataFile;

    fn initialize_test_project(label: &str) -> (PathBuf, PathBuf) {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-watch-test-{}-{label}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let metadata = ProjectMetadataFile {
            project_id: db::new_stable_id(),
            title: "外部监听测试·长夜".to_string(),
            ..Default::default()
        };
        let project_directory = files::initialize_project_layout(&parent, "长夜作品", &metadata).unwrap();
        (parent, project_directory)
    }

    #[test]
    fn poll_detects_unchanged_modified_and_missing_with_chinese_path() {
        let (parent, project_directory) = initialize_test_project("poll");
        let relative_path = "scenes/0001-沈砚·夜谈.md";
        let original = "沈砚推开门，林清抬起头。";
        files::write_scene_text(&project_directory, relative_path, original).unwrap();
        let mut expected_hashes = BTreeMap::new();
        expected_hashes.insert(
            relative_path.to_string(),
            db::sha256_hex(original.as_bytes()),
        );

        let unchanged = poll_external_scene_changes(&project_directory, &expected_hashes).unwrap();
        assert_eq!(unchanged.len(), 1);
        assert_eq!(unchanged[0].status, ExternalSceneChangeKind::Unchanged);

        files::write_scene_text(&project_directory, relative_path, "林清已经离开。").unwrap();
        let modified = poll_external_scene_changes(&project_directory, &expected_hashes).unwrap();
        assert_eq!(modified.len(), 1);
        assert_eq!(modified[0].status, ExternalSceneChangeKind::Modified);
        assert_eq!(
            modified[0].observed_content_hash.as_deref(),
            Some(db::sha256_hex("林清已经离开。".as_bytes()).as_str())
        );

        fs::remove_file(project_directory.join(relative_path)).unwrap();
        let missing = poll_external_scene_changes(&project_directory, &expected_hashes).unwrap();
        assert_eq!(missing.len(), 1);
        assert_eq!(missing[0].status, ExternalSceneChangeKind::Missing);
        assert_eq!(missing[0].observed_content_hash, None);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn self_write_hash_baseline_suppresses_own_save_and_watch_handle_stops() {
        let (parent, project_directory) = initialize_test_project("self-write");
        let relative_path = "scenes/0002-林清·独白.md";
        let original = "第一版正文";
        let revised = "应用自身保存后的正文";
        files::write_scene_text(&project_directory, relative_path, original).unwrap();
        let mut expected_hashes = BTreeMap::new();
        expected_hashes.insert(
            relative_path.to_string(),
            db::sha256_hex(original.as_bytes()),
        );

        // 自身保存后同步基线哈希，避免轮询把自身写入当成外部冲突。
        files::write_scene_text(&project_directory, relative_path, revised).unwrap();
        expected_hashes.insert(
            relative_path.to_string(),
            db::sha256_hex(revised.as_bytes()),
        );
        let events = poll_external_scene_changes(&project_directory, &expected_hashes).unwrap();
        assert_eq!(events[0].status, ExternalSceneChangeKind::Unchanged);

        let observed = Arc::new(std::sync::Mutex::new(Vec::new()));
        let observed_writer = Arc::clone(&observed);
        let mut handle = start_external_watch_with_interval(
            project_directory.clone(),
            expected_hashes,
            Duration::from_millis(20),
            move |event| {
                observed_writer.lock().unwrap().push(event);
            },
        );
        files::write_scene_text(&project_directory, relative_path, "外部编辑器改写的正文").unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < deadline {
            if !observed.lock().unwrap().is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        handle.stop();
        let captured = observed.lock().unwrap().clone();
        assert_eq!(captured.len(), 1);
        assert_eq!(captured[0].status, ExternalSceneChangeKind::Modified);
        assert_eq!(captured[0].relative_path, relative_path);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn baseline_updates_suppress_self_writes_and_watch_handle_reports_stop() {
        let (parent, project_directory) = initialize_test_project("baseline-update");
        let relative_path = "scenes/0003-沈砚·夜谈.md";
        let original = "第一版正文";
        files::write_scene_text(&project_directory, relative_path, original).unwrap();
        let mut expected_hashes = BTreeMap::new();
        expected_hashes.insert(relative_path.to_string(), db::sha256_hex(original.as_bytes()));

        let observed = Arc::new(Mutex::new(Vec::new()));
        let observed_writer = Arc::clone(&observed);
        let mut handle = start_external_watch_with_interval(
            project_directory.clone(),
            expected_hashes,
            Duration::from_millis(20),
            move |event| observed_writer.lock().unwrap().push(event),
        );
        assert!(!handle.is_stopped());

        for revision in ["应用自身第一次保存", "应用自身第二次保存"] {
            files::write_scene_text(&project_directory, relative_path, revision).unwrap();
            handle.update_expected_hash(relative_path, db::sha256_hex(revision.as_bytes()));
        }
        thread::sleep(Duration::from_millis(400));
        assert!(observed.lock().unwrap().is_empty(), "self writes must not emit events");

        files::write_scene_text(&project_directory, relative_path, "外部编辑器改写").unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < deadline {
            if !observed.lock().unwrap().is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        handle.stop();
        assert!(handle.is_stopped());
        assert_eq!(observed.lock().unwrap().len(), 1);
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn watch_callback_only_emits_events_and_never_rewrites_source() {
        let (parent, project_directory) = initialize_test_project("emit-only");
        let relative_path = "scenes/0004-沈砚·独白.md";
        let original = "沈砚独白原文";
        let external = "外部编辑器改写的正文";
        files::write_scene_text(&project_directory, relative_path, original).unwrap();
        let mut expected_hashes = BTreeMap::new();
        expected_hashes.insert(
            relative_path.to_string(),
            db::sha256_hex(original.as_bytes()),
        );

        let observed = Arc::new(Mutex::new(Vec::new()));
        let observed_writer = Arc::clone(&observed);
        let mut handle = start_external_watch_with_interval(
            project_directory.clone(),
            expected_hashes,
            Duration::from_millis(20),
            move |event| observed_writer.lock().unwrap().push(event),
        );
        files::write_scene_text(&project_directory, relative_path, external).unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < deadline {
            if !observed.lock().unwrap().is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        handle.stop();
        assert_eq!(observed.lock().unwrap().len(), 1);
        assert_eq!(observed.lock().unwrap()[0].status, ExternalSceneChangeKind::Modified);
        assert_eq!(
            fs::read_to_string(project_directory.join(relative_path)).unwrap(),
            external,
            "watch callback must never overwrite true source"
        );
        fs::remove_dir_all(parent).unwrap();
    }
}
