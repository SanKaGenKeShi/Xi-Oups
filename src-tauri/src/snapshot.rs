//! 快照文件命名为 `<sha256>.zst`，同一正文重复打点只落一份压缩文件；
//! 索引保存命名、锁定、时间与保留策略所需元数据，正文恢复始终以快照解压内容为准。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Duration, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db::{is_temporary_file, new_stable_id, now_rfc3339, open_project_db, sha256_hex};
use crate::events::{self, AdoptionStatus, EventLogInput, EventSource};
use crate::files::{self, write_atomic_text};

pub const SNAPSHOTS_DIRECTORY: &str = "snapshots";
pub const SNAPSHOT_FILE_EXTENSION: &str = "zst";
pub const CARD_SNAPSHOT_FOLDER: &str = "cards";
pub const CARD_SNAPSHOT_EXTENSION: &str = "json";
pub const ZSTD_COMPRESSION_LEVEL: i32 = 3;

// 卡片与大纲快照只归档项目目录内的设定/规划 JSON，绝不把正文文件纳入归档。
const CARD_SNAPSHOT_DIRECTORIES: &[&str] = &[
    "characters",
    "settings",
    "outline",
    "annotations",
    "relation_events",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SnapshotReason {
    Manual,
    BeforeAutosave,
    BeforeAiAcceptance,
    BeforeRestore,
}

impl SnapshotReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Manual => "manual",
            Self::BeforeAutosave => "before_autosave",
            Self::BeforeAiAcceptance => "before_ai_acceptance",
            Self::BeforeRestore => "before_restore",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotRetentionPolicy {
    pub recent_versions_per_scene: usize,
    pub keep_daily: usize,
    pub keep_weekly: usize,
}

impl Default for SnapshotRetentionPolicy {
    fn default() -> Self {
        Self {
            recent_versions_per_scene: 20,
            keep_daily: 7,
            keep_weekly: 4,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnapshotRecord {
    pub snapshot_id: String,
    pub project_id: String,
    pub scene_id: String,
    pub content_hash: String,
    pub compressed_bytes: i64,
    pub uncompressed_bytes: i64,
    pub label: Option<String>,
    pub reason: String,
    pub is_locked: bool,
    pub created_at: String,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnapshotCreationResult {
    pub snapshot_id: String,
    pub content_hash: String,
    pub deduplicated: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnapshotRetentionReport {
    pub deleted_snapshot_ids: Vec<String>,
    pub deleted_content_files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardSnapshotManifest {
    pub manifest_version: u32,
    pub created_at: String,
    pub files: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardSnapshotResult {
    pub manifest_hash: String,
    pub file_count: usize,
    pub manifest_path: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectRetentionParameters {
    pub max_count_per_scene: usize,
    pub retain_days: u32,
    pub keep_locked: bool,
}

impl Default for ProjectRetentionParameters {
    fn default() -> Self {
        Self {
            max_count_per_scene: 20,
            retain_days: 90,
            keep_locked: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectRetentionReport {
    pub removed_count: usize,
    pub remaining_count: usize,
    pub removed_snapshot_ids: Vec<String>,
}

pub fn snapshots_directory(project_directory: &Path) -> PathBuf {
    project_directory.join(SNAPSHOTS_DIRECTORY)
}

fn card_snapshots_folder(project_directory: &Path) -> PathBuf {
    snapshots_directory(project_directory).join(CARD_SNAPSHOT_FOLDER)
}

pub fn compress_scene_body(body: &str) -> std::io::Result<Vec<u8>> {
    zstd::stream::encode_all(body.as_bytes(), ZSTD_COMPRESSION_LEVEL)
}

pub fn decompress_scene_body(compressed: &[u8]) -> std::io::Result<String> {
    let mut decoder = zstd::stream::read::Decoder::new(compressed)?;
    let mut plain_bytes = Vec::new();
    decoder.read_to_end(&mut plain_bytes)?;
    String::from_utf8(plain_bytes).map_err(std::io::Error::other)
}

/// 内容寻址写盘：同名 hex 文件已存在时直接复用，不重复写压缩数据。
pub fn write_content_addressed_snapshot(
    project_directory: &Path,
    plain_bytes: &[u8],
) -> std::io::Result<(String, PathBuf, bool)> {
    let content_hash = sha256_hex(plain_bytes);
    let compressed = compress_scene_body(std::str::from_utf8(plain_bytes)
        .map_err(std::io::Error::other)?)?;
    let directory = snapshots_directory(project_directory);
    fs::create_dir_all(&directory)?;
    let snapshot_path = directory.join(format!("{content_hash}.{SNAPSHOT_FILE_EXTENSION}"));
    let deduplicated = snapshot_path.exists();
    if !deduplicated {
        let temporary_path = directory.join(format!(
            ".xiopus-tmp-{}-{content_hash}.{SNAPSHOT_FILE_EXTENSION}",
            std::process::id()
        ));
        let write_result = (|| -> std::io::Result<()> {
            fs::write(&temporary_path, &compressed)?;
            fs::rename(&temporary_path, &snapshot_path)?;
            Ok(())
        })();
        if write_result.is_err() {
            let _ = fs::remove_file(&temporary_path);
            return Err(write_result.unwrap_err());
        }
    }
    Ok((content_hash, snapshot_path, deduplicated))
}

/// 创建一次单场景全量快照；命名或锁定快照在保留策略中永久保留。
pub fn create_snapshot(
    connection: &Connection,
    project_directory: &Path,
    project_id: &str,
    scene_id: &str,
    body: &str,
    label: Option<&str>,
    reason: SnapshotReason,
    is_locked: bool,
) -> rusqlite::Result<SnapshotCreationResult> {
    let (content_hash, snapshot_path, deduplicated) =
        write_content_addressed_snapshot(project_directory, body.as_bytes())
            .map_err(|cause| rusqlite::Error::ToSqlConversionFailure(Box::new(cause)))?;

    let snapshot_id = new_stable_id();
    let created_at = now_rfc3339();
    let compressed_bytes = fs::metadata(&snapshot_path)
        .map_err(|cause| rusqlite::Error::ToSqlConversionFailure(Box::new(cause)))?
        .len() as i64;
    connection.execute(
        "INSERT INTO snapshots (
            snapshot_id, project_id, scene_id, content_hash, compressed_bytes,
            uncompressed_bytes, label, reason, is_locked, created_at, version
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1)",
        params![
            snapshot_id,
            project_id,
            scene_id,
            content_hash,
            compressed_bytes,
            body.len() as i64,
            label,
            reason.as_str(),
            if is_locked { 1 } else { 0 },
            created_at
        ],
    )?;
    Ok(SnapshotCreationResult {
        snapshot_id,
        content_hash,
        deduplicated,
        created_at,
    })
}

pub fn load_snapshot_record(
    connection: &Connection,
    project_id: &str,
    snapshot_id: &str,
) -> rusqlite::Result<Option<SnapshotRecord>> {
    connection
        .query_row(
            "SELECT snapshot_id, project_id, scene_id, content_hash, compressed_bytes,
                    uncompressed_bytes, label, reason, is_locked, created_at, version
               FROM snapshots WHERE project_id = ?1 AND snapshot_id = ?2",
            params![project_id, snapshot_id],
            |row| {
                Ok(SnapshotRecord {
                    snapshot_id: row.get(0)?,
                    project_id: row.get(1)?,
                    scene_id: row.get(2)?,
                    content_hash: row.get(3)?,
                    compressed_bytes: row.get(4)?,
                    uncompressed_bytes: row.get(5)?,
                    label: row.get(6)?,
                    reason: row.get(7)?,
                    is_locked: row.get::<_, i64>(8)? != 0,
                    created_at: row.get(9)?,
                    version: row.get(10)?,
                })
            },
        )
        .optional()
}

pub fn read_snapshot_body(project_directory: &Path, record: &SnapshotRecord) -> std::io::Result<String> {
    let snapshot_path = snapshots_directory(project_directory)
        .join(format!("{}.{SNAPSHOT_FILE_EXTENSION}", record.content_hash));
    let compressed = fs::read(snapshot_path)?;
    let body = decompress_scene_body(&compressed)?;
    let digest = sha256_hex(body.as_bytes());
    if digest != record.content_hash {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "snapshot content hash mismatch",
        ));
    }
    Ok(body)
}

fn protected_snapshot_ids_by_day(
    records: &[SnapshotRecord],
    keep_daily: usize,
    keep_weekly: usize,
) -> HashSet<String> {
    let mut grouped: BTreeMap<String, String> = BTreeMap::new();
    for record in records {
        let day_key: String = record.created_at.chars().take(10).collect();
        grouped.entry(day_key).or_insert(record.snapshot_id.clone());
    }
    let day_representatives: Vec<String> = grouped.into_values().collect();

    let mut protected = HashSet::new();
    if keep_daily > 0 {
        for snapshot_id in day_representatives.iter().rev().take(keep_daily) {
            protected.insert(snapshot_id.clone());
        }
    }
    if keep_weekly > 0 {
        for snapshot_id in day_representatives.iter().rev().step_by(7).take(keep_weekly) {
            protected.insert(snapshot_id.clone());
        }
    }
    protected
}

/// 保留策略：锁定/命名快照不删，每场景最近 N 版不删，每日/每周各留一个代表，
pub fn apply_retention_policy(
    connection: &mut Connection,
    project_directory: &Path,
    policy: &SnapshotRetentionPolicy,
) -> rusqlite::Result<SnapshotRetentionReport> {
    let mut all_records = Vec::<SnapshotRecord>::new();
    {
        let mut statement = connection.prepare(
            "SELECT snapshot_id, project_id, scene_id, content_hash, compressed_bytes,
                    uncompressed_bytes, label, reason, is_locked, created_at, version
               FROM snapshots ORDER BY created_at DESC, snapshot_id DESC",
        )?;
        let rows = statement.query_map([], |row| {
            Ok(SnapshotRecord {
                snapshot_id: row.get(0)?,
                project_id: row.get(1)?,
                scene_id: row.get(2)?,
                content_hash: row.get(3)?,
                compressed_bytes: row.get(4)?,
                uncompressed_bytes: row.get(5)?,
                label: row.get(6)?,
                reason: row.get(7)?,
                is_locked: row.get::<_, i64>(8)? != 0,
                created_at: row.get(9)?,
                version: row.get(10)?,
            })
        })?;
        for row_result in rows {
            all_records.push(row_result?);
        }
    }

    let mut protected_ids = HashSet::new();
    let mut recent_count_by_scene: HashMap<String, usize> = HashMap::new();
    let per_project_records: HashMap<String, Vec<SnapshotRecord>> = {
        let mut grouped: HashMap<String, Vec<SnapshotRecord>> = HashMap::new();
        for record in &all_records {
            grouped
                .entry(record.project_id.clone())
                .or_default()
                .push(record.clone());
        }
        grouped
    };
    let protected_daily_ids: HashSet<String> = per_project_records
        .values()
        .flat_map(|records| protected_snapshot_ids_by_day(records, policy.keep_daily, policy.keep_weekly))
        .collect();

    for record in &all_records {
        let is_named_or_locked = record.is_locked || record.label.is_some();
        let recent_counter = recent_count_by_scene
            .entry(record.scene_id.clone())
            .or_insert(0);
        let is_recent = *recent_counter < policy.recent_versions_per_scene;
        *recent_counter += 1;
        let is_daily_or_weekly = protected_daily_ids.contains(&record.snapshot_id);
        if is_named_or_locked || is_recent || is_daily_or_weekly {
            protected_ids.insert(record.snapshot_id.clone());
        }
    }

    let mut deleted_snapshot_ids = Vec::new();
    let mut deleted_content_files = Vec::new();
    let transaction = connection.transaction()?;
    for record in &all_records {
        if protected_ids.contains(&record.snapshot_id) {
            continue;
        }
        transaction.execute(
            "DELETE FROM snapshots WHERE snapshot_id = ?1",
            [&record.snapshot_id],
        )?;
        deleted_snapshot_ids.push(record.snapshot_id.clone());
        let remaining_references: i64 = transaction.query_row(
            "SELECT COUNT(*) FROM snapshots WHERE content_hash = ?1",
            [&record.content_hash],
            |row| row.get(0),
        )?;
        if remaining_references == 0 {
            let content_path = snapshots_directory(project_directory)
                .join(format!("{}.{SNAPSHOT_FILE_EXTENSION}", record.content_hash));
            if content_path.exists() {
                fs::remove_file(&content_path)
                    .map_err(|cause| rusqlite::Error::ToSqlConversionFailure(Box::new(cause)))?;
                deleted_content_files.push(record.content_hash.clone());
            }
        }
    }
    transaction.commit()?;
    Ok(SnapshotRetentionReport {
        deleted_snapshot_ids,
        deleted_content_files,
    })
}

pub fn archive_before_restore(
    connection: &Connection,
    project_directory: &Path,
    project_id: &str,
    scene_id: &str,
    current_body: &str,
) -> rusqlite::Result<SnapshotCreationResult> {
    create_snapshot(
        connection,
        project_directory,
        project_id,
        scene_id,
        current_body,
        Some("回退前留档"),
        SnapshotReason::BeforeRestore,
        true,
    )
}

/// 从 structure_nodes 取场景真源相对路径；找不到时报错，绝不回退到硬编码序号文件名。
pub fn resolve_scene_relative_path(
    connection: &Connection,
    project_id: &str,
    scene_id: &str,
) -> rusqlite::Result<String> {
    connection
        .query_row(
            "SELECT scene_file_relative_path FROM structure_nodes
              WHERE node_id = ?1 AND project_id = ?2 AND scene_file_relative_path IS NOT NULL",
            params![scene_id, project_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(|| {
            rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_ERROR),
                Some("scene file relative path is not registered in structure_nodes".to_string()),
            )
        })
}

/// 创建快照时同步更新正文投影与事件日志，保证索引与真源一致。
pub fn create_snapshot_for_project(
    project_directory: &Path,
    project_id: &str,
    scene_id: &str,
    body: &str,
    label: Option<&str>,
    reason: SnapshotReason,
) -> rusqlite::Result<SnapshotCreationResult> {
    let mut connection = open_project_db(project_directory)?;
    let relative_path = resolve_scene_relative_path(&connection, project_id, scene_id)?;
    let created = create_snapshot(
        &connection,
        project_directory,
        project_id,
        scene_id,
        body,
        label,
        reason,
        label.is_some() || reason == SnapshotReason::BeforeAutosave,
    )?;
    let transaction = connection.transaction()?;
    let digest = sha256_hex(body.as_bytes());
    crate::db::upsert_scene_projection(&transaction, project_id, scene_id, &relative_path, body, &digest)?;
    transaction.commit()?;
    Ok(created)
}

pub fn create_snapshot_with_retention(
    connection: &mut Connection,
    project_directory: &Path,
    project_id: &str,
    scene_id: &str,
    body: &str,
    label: Option<&str>,
    reason: SnapshotReason,
    policy: &SnapshotRetentionPolicy,
) -> rusqlite::Result<(SnapshotCreationResult, SnapshotRetentionReport)> {
    let created = create_snapshot(
        connection,
        project_directory,
        project_id,
        scene_id,
        body,
        label,
        reason,
        label.is_some(),
    )?;
    let retention_report = apply_retention_policy(connection, project_directory, policy)?;
    Ok((created, retention_report))
}

fn collect_card_snapshot_files(
    project_directory: &Path,
) -> std::io::Result<BTreeMap<String, (PathBuf, String)>> {
    let mut files_by_relative_path = BTreeMap::<String, (PathBuf, String)>::new();
    for directory_name in CARD_SNAPSHOT_DIRECTORIES {
        let directory = project_directory.join(directory_name);
        if !directory.exists() {
            continue;
        }
        let mut pending: Vec<PathBuf> = vec![directory];
        while let Some(entry) = pending.pop() {
            if is_temporary_file(&entry) {
                continue;
            }
            if entry.is_dir() {
                pending.extend(fs::read_dir(&entry)?.flatten().map(|child| child.path()));
                continue;
            }
            if entry.extension().and_then(|extension| extension.to_str()) != Some(CARD_SNAPSHOT_EXTENSION) {
                continue;
            }
            let relative_path = entry
                .strip_prefix(project_directory)
                .map_err(std::io::Error::other)?
                .to_string_lossy()
                .replace('\\', "/");
            let body = fs::read_to_string(&entry)?;
            files_by_relative_path.insert(relative_path, (entry, body));
        }
    }
    Ok(files_by_relative_path)
}

fn resolve_card_snapshot_target(project_directory: &Path, relative_path: &str) -> std::io::Result<PathBuf> {
    if CARD_SNAPSHOT_DIRECTORIES
        .iter()
        .any(|directory| relative_path.starts_with(&format!("{directory}/")))
    {
        return files::resolve_scene_path(project_directory, relative_path)
            .map_err(std::io::Error::other);
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::InvalidInput,
        "card snapshot target is outside card directories",
    ))
}

/// 卡片与大纲 JSON 按内容哈希归档到 snapshots/cards/，返回清单哈希供回退定位。
pub fn create_card_snapshot(project_directory: &Path) -> std::io::Result<CardSnapshotResult> {
    let current = collect_card_snapshot_files(project_directory)?;
    write_card_directory_snapshot(project_directory, &current)
}

fn write_card_directory_snapshot(
    project_directory: &Path,
    current: &BTreeMap<String, (PathBuf, String)>,
) -> std::io::Result<CardSnapshotResult> {
    let card_snapshots_directory = card_snapshots_folder(project_directory);
    fs::create_dir_all(&card_snapshots_directory)?;
    let mut manifest_files = BTreeMap::<String, String>::new();
    for (relative_path, (_, body)) in current {
        let (content_hash, _, _) =
            write_content_addressed_snapshot(project_directory, body.as_bytes())?;
        manifest_files.insert(relative_path.clone(), content_hash);
    }
    store_card_manifest(project_directory, &manifest_files)
}

fn store_card_manifest(
    project_directory: &Path,
    files: &BTreeMap<String, String>,
) -> std::io::Result<CardSnapshotResult> {
    // 清单不含时间戳，内容相同的卡片状态必然得到同一清单哈希，可直接去重。
    let manifest_bytes = serde_json::to_vec(&CardSnapshotManifest {
        manifest_version: 1,
        created_at: String::new(),
        files: files.clone(),
    })
    .map_err(std::io::Error::other)?;
    let (manifest_hash, scene_manifest_path, _) =
        write_content_addressed_snapshot(project_directory, &manifest_bytes)?;
    let card_manifests = card_snapshots_folder(project_directory);
    fs::create_dir_all(&card_manifests)?;
    let manifest_path = card_manifest_path(&card_manifests, &manifest_hash)?;
    fs::rename(&scene_manifest_path, &manifest_path)?;
    Ok(CardSnapshotResult {
        manifest_hash,
        file_count: files.len(),
        manifest_path,
    })
}

fn card_manifest_path(card_snapshots_directory: &Path, manifest_hash: &str) -> std::io::Result<PathBuf> {
    if manifest_hash.len() != 64 || !manifest_hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "invalid card manifest hash",
        ));
    }
    Ok(card_snapshots_directory
        .join(format!("{}.{SNAPSHOT_FILE_EXTENSION}", manifest_hash.to_ascii_lowercase())))
}

fn read_content_addressed_bytes(
    project_directory: &Path,
    content_hash: &str,
) -> std::io::Result<String> {
    if content_hash.len() != 64 || !content_hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "invalid content-addressed hash",
        ));
    }
    let lowercase_hash = content_hash.to_ascii_lowercase();
    let content_path = snapshots_directory(project_directory).join(format!("{lowercase_hash}.{SNAPSHOT_FILE_EXTENSION}"));
    let compressed = fs::read(content_path)?;
    let body = decompress_scene_body(&compressed)?;
    if sha256_hex(body.as_bytes()) != lowercase_hash {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "card snapshot content hash mismatch",
        ));
    }
    Ok(body)
}

fn read_card_manifest(
    project_directory: &Path,
    manifest_hash: &str,
) -> std::io::Result<CardSnapshotManifest> {
    let manifest_path = card_manifest_path(&card_snapshots_folder(project_directory), manifest_hash)?;
    let compressed = fs::read(manifest_path)?;
    let body = decompress_scene_body(&compressed)?;
    let manifest: CardSnapshotManifest =
        serde_json::from_str(&body).map_err(std::io::Error::other)?;
    if manifest.manifest_version != 1 {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "unsupported card snapshot manifest version",
        ));
    }
    Ok(manifest)
}

/// 按项目保留参数清理单项目快照；锁定与回退前留档始终保留，内容寻址文件只在无引用时删除。
pub fn apply_project_snapshot_retention_policy(
    connection: &mut Connection,
    project_directory: &Path,
    project_id: &str,
    parameters: ProjectRetentionParameters,
    now: DateTime<Utc>,
) -> rusqlite::Result<ProjectRetentionReport> {
    let mut statement = connection.prepare(
        "SELECT snapshot_id, scene_id, content_hash, is_locked, reason, created_at
           FROM snapshots WHERE project_id = ?1
          ORDER BY created_at DESC, rowid DESC",
    )?;
    let rows = statement.query_map([project_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, i64>(3)? != 0,
            row.get::<_, Option<String>>(4)?,
            row.get::<_, String>(5)?,
        ))
    })?;
    let mut records = Vec::new();
    for row in rows {
        records.push(row?);
    }
    drop(statement);

    let age_limit = now - Duration::days(i64::from(parameters.retain_days));
    let mut candidate_ids = HashSet::new();
    let mut content_hashes_by_id = HashMap::new();
    let mut kept_count_by_scene: HashMap<String, usize> = HashMap::new();
    for (snapshot_id, scene_id, content_hash, is_locked, reason, created_at) in &records {
        let kept_count = kept_count_by_scene.entry(scene_id.clone()).or_insert(0);
        if (parameters.keep_locked && *is_locked) || reason.as_deref() == Some("before_restore") {
            *kept_count += 1;
            continue;
        }
        let is_expired = created_at
            .parse::<DateTime<Utc>>()
            .ok()
            .is_some_and(|created| created < age_limit);
        if *kept_count >= parameters.max_count_per_scene || is_expired {
            content_hashes_by_id.insert(snapshot_id.clone(), content_hash.clone());
            candidate_ids.insert(snapshot_id.clone());
        } else {
            *kept_count += 1;
        }
    }

    let transaction = connection.transaction()?;
    let mut removed_ids = Vec::new();
    for (snapshot_id, _, content_hash, _, _, _) in &records {
        if !candidate_ids.contains(snapshot_id) {
            continue;
        }
        transaction.execute(
            "DELETE FROM snapshots WHERE project_id = ?1 AND snapshot_id = ?2",
            params![project_id, snapshot_id],
        )?;
        let remaining_references: i64 = transaction.query_row(
            "SELECT COUNT(*) FROM snapshots WHERE content_hash = ?1",
            [content_hash],
            |row| row.get(0),
        )?;
        if remaining_references == 0 {
            let content_path = snapshots_directory(project_directory)
                .join(format!("{content_hash}.{SNAPSHOT_FILE_EXTENSION}"));
            if content_path.exists() {
                fs::remove_file(&content_path)
                    .map_err(|cause| rusqlite::Error::ToSqlConversionFailure(Box::new(cause)))?;
            }
        }
        removed_ids.push(snapshot_id.clone());
    }
    let remaining: i64 = transaction.query_row(
        "SELECT COUNT(*) FROM snapshots WHERE project_id = ?1",
        [project_id],
        |row| row.get(0),
    )?;
    transaction.commit()?;
    Ok(ProjectRetentionReport {
        removed_count: removed_ids.len(),
        remaining_count: remaining as usize,
        removed_snapshot_ids: removed_ids,
    })
}

/// 回退卡片前为当前卡片与大纲目录留档，返回清单哈希供反向回退定位。
pub fn archive_card_files_before_restore(project_directory: &Path) -> std::io::Result<String> {
    Ok(create_card_snapshot(project_directory)?.manifest_hash)
}

fn append_card_snapshot_restore_event(
    connection: &mut Connection,
    project_id: &str,
    summary: String,
    idempotency_key: String,
) -> rusqlite::Result<()> {
    let transaction = connection.transaction()?;
    events::append_idempotent_event(
        &transaction,
        &EventLogInput {
            project_id: project_id.to_string(),
            entity_id: project_id.to_string(),
            entity_type: "card_snapshot".to_string(),
            source: EventSource::Human,
            autonomy_level: "L1".to_string(),
            adoption_status: AdoptionStatus::NotApplicable,
            source_operation_id: None,
            summary,
            idempotency_key: Some(idempotency_key),
        },
    )
    .map_err(|cause| {
        rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_ERROR),
            Some(cause),
        )
    })?;
    transaction.commit()
}

/// 按清单哈希回退卡片/大纲目录；先留回退前档并校验清单全文，再原子写回卡片真源并追加事件日志。
pub fn restore_card_snapshot_with_event(
    project_directory: &Path,
    project_id: &str,
    manifest_hash: &str,
) -> std::io::Result<CardSnapshotManifest> {
    let manifest = restore_card_snapshot(project_directory, manifest_hash)?;
    let mut connection = open_project_db(project_directory).map_err(std::io::Error::other)?;
    append_card_snapshot_restore_event(
        &mut connection,
        project_id,
        format!("回退卡片快照 {manifest_hash}"),
        format!("restore-card-snapshot:{project_id}:{manifest_hash}"),
    )
    .map_err(std::io::Error::other)?;
    Ok(manifest)
}

/// 按清单哈希回退卡片/大纲目录；先留回退前档并校验清单全文，再原子写回卡片真源。
pub fn restore_card_snapshot(
    project_directory: &Path,
    manifest_hash: &str,
) -> std::io::Result<CardSnapshotManifest> {
    let manifest = read_card_manifest(project_directory, manifest_hash)?;
    if manifest.files.keys().any(|relative_path| {
        !CARD_SNAPSHOT_DIRECTORIES
            .iter()
            .any(|directory| relative_path.starts_with(&format!("{directory}/")))
    }) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "card snapshot target is outside card directories",
        ));
    }
    let mut target_bodies = BTreeMap::<PathBuf, String>::new();
    for (relative_path, content_hash) in &manifest.files {
        let target = resolve_card_snapshot_target(project_directory, relative_path)?;
        let body = read_content_addressed_bytes(project_directory, content_hash)?;
        if serde_json::from_str::<Value>(&body).is_err() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "card snapshot file is not valid JSON",
            ));
        }
        target_bodies.insert(target, body);
    }
    archive_card_files_before_restore(project_directory)?;
    let current = collect_card_snapshot_files(project_directory)?;
    for (_, (path, _)) in &current {
        fs::remove_file(path)?;
    }
    for (target, body) in target_bodies {
        write_atomic_text(&target, &body)?;
    }
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_project(label: &str) -> (PathBuf, String) {
        let directory = std::env::temp_dir().join(format!(
            "xiopus-snapshot-test-{}-{label}-{}",
            std::process::id(),
            new_stable_id()
        ));
        fs::create_dir_all(&directory).unwrap();
        let project_id = new_stable_id();
        let connection = open_project_db(&directory).unwrap();
        crate::db::upsert_project(
            &connection,
            &project_id,
            "快照测试作品",
            "novel",
            "novel-default",
            &directory,
        )
        .unwrap();
        drop(connection);
        (directory, project_id)
    }

    #[test]
    fn zstd_round_trip_handles_chinese_text() {
        let body = "沈砚把茶杯放在桌上，林清走进来。".repeat(20);
        let compressed = compress_scene_body(&body).unwrap();
        assert!(compressed.len() < body.len());
        assert_eq!(decompress_scene_body(&compressed).unwrap(), body);
    }

    #[test]
    fn identical_body_deduplicates_to_single_content_file() {
        let (project_directory, project_id) = temp_project("dedup");
        let connection = open_project_db(&project_directory).unwrap();
        let scene_id = new_stable_id();
        let body = "沈砚推开门，灯火摇晃。";
        let first = create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            body,
            None,
            SnapshotReason::Manual,
            false,
        )
        .unwrap();
        let second = create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            body,
            Some("定稿"),
            SnapshotReason::Manual,
            true,
        )
        .unwrap();
        assert_eq!(first.content_hash, second.content_hash);
        assert!(!first.deduplicated);
        assert!(second.deduplicated);
        let files: Vec<_> = fs::read_dir(snapshots_directory(&project_directory))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        assert_eq!(files.len(), 1, "identical content must produce one .zst file");

        let record = load_snapshot_record(&connection, &project_id, &second.snapshot_id)
            .unwrap()
            .unwrap();
        assert_eq!(read_snapshot_body(&project_directory, &record).unwrap(), body);
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn retention_keeps_locked_named_and_recent_and_restores_body() {
        let (project_directory, project_id) = temp_project("retention");
        let mut connection = open_project_db(&project_directory).unwrap();
        let scene_id = new_stable_id();
        let policy = SnapshotRetentionPolicy {
            recent_versions_per_scene: 2,
            keep_daily: 0,
            keep_weekly: 0,
        };
        let mut created_ids = Vec::new();
        for index in 0..6 {
            let body = format!("沈砚第 {index} 版正文，字数内容不同");
            let result = create_snapshot(
                &connection,
                &project_directory,
                &project_id,
                &scene_id,
                &body,
                if index == 1 { Some("关键节点") } else { None },
                SnapshotReason::Manual,
                index == 4,
            )
            .unwrap();
            created_ids.push(result.snapshot_id);
        }
        let report = apply_retention_policy(&mut connection, &project_directory, &policy).unwrap();
        assert_eq!(report.deleted_snapshot_ids.len(), 3);
        let kept = load_snapshot_record(&connection, &project_id, &created_ids[1])
            .unwrap()
            .unwrap();
        assert!(kept.label.is_some());
        let locked = load_snapshot_record(&connection, &project_id, &created_ids[4])
            .unwrap()
            .unwrap();
        assert!(locked.is_locked);
        assert_eq!(
            read_snapshot_body(&project_directory, &locked).unwrap(),
            "沈砚第 4 版正文，字数内容不同"
        );
        assert!(load_snapshot_record(&connection, &project_id, &created_ids[0])
            .unwrap()
            .is_none());
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn before_restore_archives_current_body_as_locked_snapshot() {
        let (project_directory, project_id) = temp_project("before-restore");
        let connection = open_project_db(&project_directory).unwrap();
        let scene_id = new_stable_id();
        let current_body = "回退前的正文：沈砚仍在茶馆";
        let result = archive_before_restore(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            current_body,
        )
        .unwrap();
        let record = load_snapshot_record(&connection, &project_id, &result.snapshot_id)
            .unwrap()
            .unwrap();
        assert!(record.is_locked);
        assert_eq!(record.reason, SnapshotReason::BeforeRestore.as_str());
        assert_eq!(read_snapshot_body(&project_directory, &record).unwrap(), current_body);
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn create_snapshot_with_retention_prunes_old_versions_after_creation() {
        let (project_directory, project_id) = temp_project("create-with-retention");
        let mut connection = open_project_db(&project_directory).unwrap();
        let scene_id = new_stable_id();
        let policy = SnapshotRetentionPolicy {
            recent_versions_per_scene: 2,
            keep_daily: 0,
            keep_weekly: 0,
        };
        for index in 0..4 {
            let body = format!("沈砚第 {index} 版正文，内容不同");
            let (created, retention) = create_snapshot_with_retention(
                &mut connection,
                &project_directory,
                &project_id,
                &scene_id,
                &body,
                None,
                SnapshotReason::Manual,
                &policy,
            )
            .unwrap();
            assert!(!created.snapshot_id.is_empty());
            if index >= 3 {
                assert_eq!(retention.deleted_snapshot_ids.len(), 1);
            }
        }
        let remaining: i64 = connection
            .query_row("SELECT COUNT(*) FROM snapshots", [], |row| row.get(0))
            .unwrap();
        assert_eq!(remaining, 2, "recent_versions_per_scene must keep exactly 2");
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn card_snapshot_archives_and_restores_chinese_named_card_directories() {
        let (project_directory, _) = temp_project("card-roundtrip");
        let character_path = project_directory.join("characters/沈砚.json");
        let outline_path = project_directory.join("outline/cards/第一幕.json");
        files::write_atomic_text(&character_path, r#"{"cardId":"沈砚","name":"沈砚"}"#).unwrap();
        files::write_atomic_text(&outline_path, r#"{"cardId":"第一幕","title":"第一幕"}"#).unwrap();
        let body_path = project_directory.join("scenes/第一场.md");
        files::write_atomic_text(&body_path, "正文真源绝不进入卡片快照").unwrap();

        let first = create_card_snapshot(&project_directory).unwrap();
        assert_eq!(first.file_count, 2);
        assert!(first.manifest_path.ends_with(format!(
            "{}.{SNAPSHOT_FILE_EXTENSION}",
            first.manifest_hash
        )));
        let second = create_card_snapshot(&project_directory).unwrap();
        assert_eq!(second.manifest_hash, first.manifest_hash);

        files::write_atomic_text(&character_path, r#"{"cardId":"沈砚","name":"改后"}"#).unwrap();
        fs::remove_file(&outline_path).unwrap();
        files::write_atomic_text(
            &project_directory.join("outline/cards/新增卡.json"),
            r#"{"cardId":"新增卡"}"#,
        )
        .unwrap();
        let before_restore_hash = archive_card_files_before_restore(&project_directory).unwrap();

        let restored = restore_card_snapshot(&project_directory, &first.manifest_hash).unwrap();
        assert_eq!(restored.files.len(), 2);
        assert_eq!(
            fs::read_to_string(&character_path).unwrap(),
            r#"{"cardId":"沈砚","name":"沈砚"}"#
        );
        assert_eq!(
            fs::read_to_string(&outline_path).unwrap(),
            r#"{"cardId":"第一幕","title":"第一幕"}"#
        );
        assert!(!project_directory.join("outline/cards/新增卡.json").exists());
        assert_eq!(fs::read_to_string(&body_path).unwrap(), "正文真源绝不进入卡片快照");

        restore_card_snapshot(&project_directory, &before_restore_hash).unwrap();
        assert_eq!(
            fs::read_to_string(&character_path).unwrap(),
            r#"{"cardId":"沈砚","name":"改后"}"#
        );
        assert!(!outline_path.exists());
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn card_snapshot_roundtrip_preserves_two_char_chinese_names_and_chinese_project_path() {
        let (project_directory, _) = temp_project("中文路径·两字人名");
        let character_path = project_directory.join("characters/沈砚.json");
        let outline_path = project_directory.join("outline/cards/序章·沈砚.json");
        files::write_atomic_text(&character_path, r#"{"name":"沈砚","role":"主角"}"#).unwrap();
        files::write_atomic_text(&outline_path, r#"{"title":"序章·沈砚"}"#).unwrap();
        let body_path = project_directory.join("scenes/第一场·沈砚.md");
        files::write_atomic_text(&body_path, "沈砚推门，林清抬头。").unwrap();

        let first = create_card_snapshot(&project_directory).unwrap();
        files::write_atomic_text(&character_path, r#"{"name":"沈砚","role":"改后"}"#).unwrap();
        let restored = restore_card_snapshot(&project_directory, &first.manifest_hash).unwrap();
        assert_eq!(restored.files.len(), 2);
        assert_eq!(
            fs::read_to_string(&character_path).unwrap(),
            r#"{"name":"沈砚","role":"主角"}"#
        );
        assert_eq!(fs::read_to_string(&outline_path).unwrap(), r#"{"title":"序章·沈砚"}"#);
        assert_eq!(fs::read_to_string(&body_path).unwrap(), "沈砚推门，林清抬头。");
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn project_retention_policy_honors_lock_before_restore_and_retain_days() {
        let (project_directory, project_id) = temp_project("project-retention");
        let mut connection = open_project_db(&project_directory).unwrap();
        let scene_id = new_stable_id();
        let old_time = (Utc::now() - Duration::days(120)).to_rfc3339();

        let old_created = create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚旧版正文",
            None,
            SnapshotReason::Manual,
            false,
        )
        .unwrap();
        connection
            .execute(
                "UPDATE snapshots SET created_at = ?1 WHERE snapshot_id = ?2",
                params![old_time, old_created.snapshot_id],
            )
            .unwrap();
        let locked = create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚锁定正文",
            None,
            SnapshotReason::Manual,
            true,
        )
        .unwrap();
        let backup = create_snapshot(
            &connection,
            &project_directory,
            &project_id,
            &scene_id,
            "沈砚回退前留档",
            Some("回退前留档"),
            SnapshotReason::BeforeRestore,
            true,
        )
        .unwrap();
        let report = apply_project_snapshot_retention_policy(
            &mut connection,
            &project_directory,
            &project_id,
            ProjectRetentionParameters {
                max_count_per_scene: 2,
                retain_days: 90,
                keep_locked: true,
            },
            Utc::now(),
        )
        .unwrap();
        assert_eq!(report.removed_snapshot_ids, vec![old_created.snapshot_id]);
        assert_eq!(report.removed_count, 1);
        assert_eq!(report.remaining_count, 2);
        assert!(load_snapshot_record(&connection, &project_id, &locked.snapshot_id)
            .unwrap()
            .is_some());
        assert!(load_snapshot_record(&connection, &project_id, &backup.snapshot_id)
            .unwrap()
            .is_some());
        assert!(!snapshots_directory(&project_directory)
            .join(format!("{}.{SNAPSHOT_FILE_EXTENSION}", old_created.content_hash))
            .exists());
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn card_snapshot_restore_appends_traceable_event_without_rewriting_history() {
        let (project_directory, project_id) = temp_project("card-event");
        let character_path = project_directory.join("characters/沈砚.json");
        files::write_atomic_text(&character_path, r#"{"name":"沈砚"}"#).unwrap();
        let first = create_card_snapshot(&project_directory).unwrap();
        files::write_atomic_text(&character_path, r#"{"name":"林清"}"#).unwrap();

        let restored = restore_card_snapshot_with_event(
            &project_directory,
            &project_id,
            &first.manifest_hash,
        )
        .unwrap();
        assert_eq!(restored.files.len(), 1);
        assert_eq!(
            fs::read_to_string(&character_path).unwrap(),
            r#"{"name":"沈砚"}"#
        );
        let connection = open_project_db(&project_directory).unwrap();
        let entries = events::list_project_event_log(&connection, &project_id, 20).unwrap();
        let restore_events: Vec<_> = entries
            .iter()
            .filter(|entry| entry.summary == format!("回退卡片快照 {}", first.manifest_hash))
            .collect();
        assert_eq!(restore_events.len(), 1);
        assert_eq!(restore_events[0].entity_type, "card_snapshot");
        assert_eq!(restore_events[0].source, "human");
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn card_snapshot_rejects_manifest_paths_outside_card_directories() {
        let (project_directory, _) = temp_project("card-guard");
        let card_directory = snapshots_directory(&project_directory).join(CARD_SNAPSHOT_FOLDER);
        fs::create_dir_all(&card_directory).unwrap();
        let forged_manifest = serde_json::to_vec(&CardSnapshotManifest {
            manifest_version: 1,
            created_at: String::new(),
            files: BTreeMap::from([(
                "scenes/第一场.md".to_string(),
                "0000000000000000000000000000000000000000000000000000000000000000".to_string(),
            )]),
        })
        .unwrap();
        let (forged_hash, forged_path, _) =
            write_content_addressed_snapshot(&card_directory, &forged_manifest).unwrap();
        fs::rename(forged_path, card_directory.join(format!("{forged_hash}.{SNAPSHOT_FILE_EXTENSION}"))).unwrap();
        let error = restore_card_snapshot(&project_directory, &forged_hash).unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::InvalidInput);
        fs::remove_dir_all(project_directory).unwrap();
    }
}
