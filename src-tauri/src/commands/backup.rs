use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::db;
use crate::commands::state::open_project_by_id;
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

fn is_excluded_backup_entry(entry: &Path, target: &Path) -> bool {
    let name = entry.file_name().and_then(|component| component.to_str());
    let is_target = entry
        .canonicalize()
        .ok()
        .zip(target.canonicalize().ok())
        .is_some_and(|(entry_canonical, target_canonical)| entry_canonical == target_canonical);
    is_target
        || name == Some("exports")
        || name.is_some_and(|text| text.starts_with(".xiopus-tmp-backup-"))
}

fn write_archive_entry(writer: &mut impl Write, relative: &str, bytes: &[u8]) -> io::Result<()> {
    let header = format!("XiOpusBackupFile\t{relative}\t{}\n", bytes.len());
    writer.write_all(header.as_bytes())?;
    writer.write_all(bytes)
}

fn stream_directory_to_archive(
    writer: &mut impl Write,
    directory: &Path,
    root: &Path,
    target: &Path,
) -> Result<(), String> {
    let mut entries: Vec<PathBuf> = fs::read_dir(directory)
        .map_err(|cause| cause.to_string())?
        .filter_map(|entry| entry.ok().map(|item| item.path()))
        .collect();
    entries.sort();
    for entry in entries {
        if is_excluded_backup_entry(&entry, target) {
            continue;
        }
        let relative = entry
            .strip_prefix(root)
            .map_err(|cause| cause.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        if entry.is_dir() {
            let header = format!("XiOpusBackupDir\t{relative}\n");
            writer.write_all(header.as_bytes()).map_err(|cause| cause.to_string())?;
            stream_directory_to_archive(writer, &entry, root, target)?;
        } else if entry.is_file() {
            let bytes = fs::read(&entry).map_err(|cause| cause.to_string())?;
            write_archive_entry(writer, &relative, &bytes).map_err(|cause| cause.to_string())?;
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
        || target.parent().is_none_or(|parent| parent.as_os_str().is_empty())
    {
        return Err("invalid backup target path".to_string());
    }
    let temporary_path = target.with_file_name(format!(
        ".xiopus-tmp-backup-{}-{}",
        std::process::id(),
        uuid::Uuid::now_v7()
    ));
    let write_result = (|| -> Result<(), String> {
        let mut file = File::create(&temporary_path).map_err(|cause| cause.to_string())?;
        file.write_all(b"XIOPUS_BACKUP_V1\n").map_err(|cause| cause.to_string())?;
        stream_directory_to_archive(&mut file, &project_directory, &project_directory, target)?;
        file.sync_all().map_err(|cause| cause.to_string())?;
        drop(file);
        fs::rename(&temporary_path, target).map_err(|cause| cause.to_string())?;
        Ok(())
    })();
    if write_result.is_err() {
        let _ = fs::remove_file(&temporary_path);
    }
    write_result?;
    Ok(target.to_string_lossy().into_owned())
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streaming_backup_excludes_exports_and_target_file() {
        let root = std::env::temp_dir().join(format!(
            "xiopus-backup-tests-{}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        let target = root.join("exports").join("旧备份.xiopus");
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::create_dir_all(root.join("scenes")).unwrap();
        fs::write(root.join("scenes").join("0001.md"), "沈砚推开门。").unwrap();
        fs::write(root.join("exports").join("稿件.md"), "导出结果").unwrap();
        fs::write(&target, "XIOPUS_BACKUP_V1\n旧备份内容").unwrap();

        let mut archive = Vec::new();
        stream_directory_to_archive(&mut archive, &root, &root, &target).unwrap();
        let archive_text = String::from_utf8(archive).unwrap();

        assert!(archive_text.contains("scenes/0001.md"));
        assert!(!archive_text.contains("exports/"));
        assert!(!archive_text.contains("旧备份内容"));
        assert!(!archive_text.contains("导出结果"));
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn repeated_backup_to_project_directory_does_not_accumulate() {
        let root = std::env::temp_dir().join(format!(
            "xiopus-backup-tests-{}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        fs::create_dir_all(root.join("scenes")).unwrap();
        fs::write(root.join("scenes").join("0001.md"), "沈砚推开门。").unwrap();
        let target = root.join("作品备份.xiopus");

        let first = (|| -> Result<Vec<u8>, String> {
            let mut file = File::create(&target).map_err(|cause| cause.to_string())?;
            file.write_all(b"XIOPUS_BACKUP_V1\n").map_err(|cause| cause.to_string())?;
            stream_directory_to_archive(&mut file, &root, &root, &target)?;
            Ok(fs::read(&target).unwrap())
        })()
        .unwrap();
        let second = (|| -> Result<Vec<u8>, String> {
            let mut file = File::create(&target).map_err(|cause| cause.to_string())?;
            file.write_all(b"XIOPUS_BACKUP_V1\n").map_err(|cause| cause.to_string())?;
            stream_directory_to_archive(&mut file, &root, &root, &target)?;
            Ok(fs::read(&target).unwrap())
        })()
        .unwrap();

        assert_eq!(first, second);
        assert_eq!(String::from_utf8_lossy(&second).matches("XIOPUS_BACKUP_V1\n").count(), 1);
        assert!(!String::from_utf8_lossy(&second).contains(".xiopus-tmp-backup-"));
        fs::remove_dir_all(&root).unwrap();
    }
}
