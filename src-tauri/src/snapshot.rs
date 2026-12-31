//! 快照文件命名为 `<sha256>.zst`，同一正文重复打点只落一份压缩文件；
//! 索引保存命名、锁定、时间与保留策略所需元数据，正文恢复始终以快照解压内容为准。

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db::{new_stable_id, now_rfc3339, open_project_db, sha256_hex};

pub const SNAPSHOTS_DIRECTORY: &str = "snapshots";
pub const SNAPSHOT_FILE_EXTENSION: &str = "zst";
pub const ZSTD_COMPRESSION_LEVEL: i32 = 3;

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

pub fn snapshots_directory(project_directory: &Path) -> PathBuf {
    project_directory.join(SNAPSHOTS_DIRECTORY)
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
) -> std::collections::HashSet<String> {
    let mut grouped: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    for record in records {
        let day_key: String = record.created_at.chars().take(10).collect();
        grouped.entry(day_key).or_insert(record.snapshot_id.clone());
    }
    let day_representatives: Vec<String> = grouped.into_values().collect();

    let mut protected = std::collections::HashSet::new();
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

    let mut protected_ids = std::collections::HashSet::new();
    let mut recent_count_by_scene: std::collections::HashMap<String, usize> =
        std::collections::HashMap::new();
    let per_project_records: std::collections::HashMap<String, Vec<SnapshotRecord>> = {
        let mut grouped: std::collections::HashMap<String, Vec<SnapshotRecord>> =
            std::collections::HashMap::new();
        for record in &all_records {
            grouped
                .entry(record.project_id.clone())
                .or_default()
                .push(record.clone());
        }
        grouped
    };
    let protected_daily_ids: std::collections::HashSet<String> = per_project_records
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
        label.is_some(),
    )?;
    let transaction = connection.transaction()?;
    let digest = sha256_hex(body.as_bytes());
    crate::db::upsert_scene_projection(&transaction, project_id, scene_id, &relative_path, body, &digest)?;
    transaction.commit()?;
    Ok(created)
}

/// 创建快照后按保留策略清理旧版，返回本次创建结果与清理报告供命令接线。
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
}
