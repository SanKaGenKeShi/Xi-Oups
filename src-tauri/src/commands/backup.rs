use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::params;
use serde::Serialize;

use crate::db::{self, FileToIndexConsistencyCheck};
use crate::commands::state::{open_project_by_id, validate_stable_id};
use crate::files;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexIntegrityPayload {
    pub consistent: bool,
    pub discrepancy_count: u32,
    pub detail: String,
}

#[tauri::command]
pub fn export_manuscript_file(target_path: &str, content: &str) -> Result<String, String> {
    let target = Path::new(target_path);
    if target_path.is_empty()
        || target_path.contains('\0')
        || target.is_dir()
        || target.file_name().is_none()
    {
        return Err("invalid export target path".to_string());
    }
    files::write_atomic_text(target, content).map_err(|cause| cause.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

fn append_directory_to_archive(
    archive: &mut Vec<u8>,
    directory: &Path,
    root: &Path,
) -> Result<(), String> {
    let mut entries: Vec<PathBuf> = fs::read_dir(directory)
        .map_err(|cause| cause.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .collect();
    entries.sort();
    for entry in entries {
        let relative = entry
            .strip_prefix(root)
            .map_err(|cause| cause.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        if entry.is_dir() {
            let header = format!("XiOpusBackupDir\t{relative}\n");
            archive.extend_from_slice(header.as_bytes());
            append_directory_to_archive(archive, &entry, root)?;
        } else if entry.is_file() {
            let bytes = fs::read(&entry).map_err(|cause| cause.to_string())?;
            let header = format!("XiOpusBackupFile\t{relative}\t{}\n", bytes.len());
            archive.extend_from_slice(header.as_bytes());
            archive.extend_from_slice(&bytes);
        }
    }
    Ok(())
}

/// 打包项目目录的正文、设定 JSON、快照与索引；凭据只存系统凭据库，不在项目目录内。
#[tauri::command]
pub fn archive_project_backup(project_id: &str, target_path: &str) -> Result<String, String> {
    let (connection, project_directory) = open_project_by_id(project_id)?;
    drop(connection);
    let target = Path::new(target_path);
    if target_path.is_empty()
        || target_path.contains('\0')
        || target.is_dir()
        || target.file_name().is_none()
    {
        return Err("invalid backup target path".to_string());
    }
    let mut archive = b"XIOPUS_BACKUP_V1\n".to_vec();
    append_directory_to_archive(&mut archive, &project_directory, &project_directory)?;
    files::write_atomic_bytes(target, &archive).map_err(|cause| cause.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

/// 只读核对磁盘正文哈希与索引投影，绝不修改真源或索引。

/// 只读核对磁盘正文哈希与索引投影，绝不修改真源或索引。
#[tauri::command]
pub fn check_index_integrity(project_id: &str) -> Result<IndexIntegrityPayload, String> {
    let (connection, project_directory) = open_project_by_id(project_id)?;
    let report = db::check_file_to_index_consistency(&connection, project_id, &project_directory)
        .map_err(|cause| cause.to_string())?;
    let discrepancy_count = report.total_discrepancies() as u32;
    let detail = serde_json::json!({
        "checkedSceneCount": report.checked_scene_count,
        "missingIndexRows": report.missing_index_rows,
        "missingFiles": report.missing_files,
        "staleIndexRows": report.stale_index_rows,
        "bigramMismatches": report.bigram_mismatches,
    })
    .to_string();
    Ok(IndexIntegrityPayload {
        consistent: report.is_consistent(),
        discrepancy_count,
        detail,
    })
}
