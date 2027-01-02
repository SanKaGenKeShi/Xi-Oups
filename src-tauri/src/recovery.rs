//! 未正常关闭的草稿恢复标记：只记录场景相对路径与内容哈希，绝不落盘正文或凭据。
//! 标记文件位于应用数据目录并按场景相对路径编码命名，供启动恢复识别未确认草稿。

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::files::{validate_scene_relative_segments, write_atomic_text};

const DIRTY_MARKERS_DIRECTORY: &str = "dirty-scenes";
const MARKER_FILE_EXTENSION: &str = "json";
const HEX_DIGITS: &[u8; 16] = b"0123456789abcdef";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DirtySceneMarker {
    pub project_id: String,
    pub scene_relative_path: String,
    pub content_hash: String,
    pub marked_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UncleanDraft {
    pub project_id: String,
    pub scene_relative_path: String,
    pub content_hash: String,
    pub marked_at: String,
}

pub fn dirty_markers_directory(data_directory: &Path) -> PathBuf {
    data_directory.join(DIRTY_MARKERS_DIRECTORY)
}

/// 标记中只保存 64 位小写十六进制 SHA-256 摘要，防止把正文片段误写成恢复信息。
pub fn is_valid_content_hash(content_hash: &str) -> bool {
    content_hash.len() == 64 && content_hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn encode_scene_relative_path(relative_path: &str) -> String {
    let mut encoded = String::with_capacity(relative_path.len() * 2);
    for byte in relative_path.as_bytes() {
        encoded.push(char::from(HEX_DIGITS[(byte >> 4) as usize]));
        encoded.push(char::from(HEX_DIGITS[(byte & 0x0f) as usize]));
    }
    encoded
}

fn marker_file_path(data_directory: &Path, marker: &DirtySceneMarker) -> PathBuf {
    dirty_markers_directory(data_directory)
        .join(format!("{}.{MARKER_FILE_EXTENSION}", encode_scene_relative_path(&marker.scene_relative_path)))
}

pub fn mark_scene_dirty(
    data_directory: &Path,
    project_id: &str,
    scene_relative_path: &str,
    content_hash: &str,
    marked_at: &str,
) -> std::io::Result<PathBuf> {
    validate_scene_relative_segments(scene_relative_path)?;
    if project_id.is_empty() || !is_valid_content_hash(content_hash) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "dirty marker requires a project id and a sha256 hex content hash",
        ));
    }
    let marker = DirtySceneMarker {
        project_id: project_id.to_string(),
        scene_relative_path: scene_relative_path.to_string(),
        content_hash: content_hash.to_ascii_lowercase(),
        marked_at: marked_at.to_string(),
    };
    let marker_path = marker_file_path(data_directory, &marker);
    let serialized = serde_json::to_string_pretty(&marker).map_err(std::io::Error::other)?;
    write_atomic_text(&marker_path, &serialized)?;
    Ok(marker_path)
}

pub fn clear_scene_dirty(data_directory: &Path, scene_relative_path: &str) -> std::io::Result<bool> {
    validate_scene_relative_segments(scene_relative_path)?;
    let marker_path = dirty_markers_directory(data_directory)
        .join(format!("{}.{MARKER_FILE_EXTENSION}", encode_scene_relative_path(scene_relative_path)));
    match fs::remove_file(&marker_path) {
        Ok(()) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

/// 清脏标记 IPC 的纯内部入口：先校验场景相对路径，再由调用方传入应用数据目录。
/// 不在此处解析 `data_directory` 环境变量，命令注册仍由公共入口统一处理。
pub fn clear_scene_dirty_for_app_data(scene_relative_path: &str) -> Result<bool, String> {
    clear_scene_dirty(&crate::app_data_directory(), scene_relative_path)
        .map_err(|cause| cause.to_string())
}

pub fn list_unclean_drafts(data_directory: &Path) -> std::io::Result<Vec<UncleanDraft>> {
    let directory = dirty_markers_directory(data_directory);
    let entries = match fs::read_dir(&directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut drafts = Vec::new();
    for entry in entries {
        let entry = entry?;
        if entry.path().extension().and_then(|ext| ext.to_str()) != Some(MARKER_FILE_EXTENSION) {
            continue;
        }
        let content = fs::read_to_string(entry.path())?;
        let marker: DirtySceneMarker = serde_json::from_str(&content).map_err(std::io::Error::other)?;
        if validate_scene_relative_segments(&marker.scene_relative_path).is_err()
            || !is_valid_content_hash(&marker.content_hash)
        {
            continue;
        }
        drafts.push(UncleanDraft {
            project_id: marker.project_id,
            scene_relative_path: marker.scene_relative_path,
            content_hash: marker.content_hash,
            marked_at: marker.marked_at,
        });
    }
    drafts.sort_by(|first, second| {
        first
            .project_id
            .cmp(&second.project_id)
            .then_with(|| first.scene_relative_path.cmp(&second.scene_relative_path))
    });
    Ok(drafts)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_data_directory(label: &str) -> PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "xiopus-recovery-test-{}-{label}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        fs::create_dir_all(&directory).unwrap();
        directory
    }

    #[test]
    fn dirty_marker_round_trip_and_clear_with_chinese_path() {
        let directory = temp_data_directory("chinese");
        let relative_path = "scenes/0001-沈砚与林清·初遇.md";
        let content_hash = crate::db::sha256_hex("沈砚推开门".as_bytes());
        assert_eq!(list_unclean_drafts(&directory).unwrap(), Vec::new());
        assert!(!clear_scene_dirty(&directory, relative_path).unwrap());

        let marker_path = mark_scene_dirty(
            &directory,
            "project-uuid",
            relative_path,
            &content_hash,
            "2027-01-01T00:00:00Z",
        )
        .unwrap();
        let persisted = fs::read_to_string(&marker_path).unwrap();
        assert!(persisted.contains(relative_path));
        assert!(!persisted.contains("沈砚推开门"));

        let drafts = list_unclean_drafts(&directory).unwrap();
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].scene_relative_path, relative_path);
        assert_eq!(drafts[0].content_hash, content_hash);
        assert_eq!(drafts[0].project_id, "project-uuid");

        assert!(clear_scene_dirty(&directory, relative_path).unwrap());
        assert!(!clear_scene_dirty(&directory, relative_path).unwrap());
        assert_eq!(list_unclean_drafts(&directory).unwrap(), Vec::new());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn dirty_markers_are_isolated_by_relative_path_and_reject_invalid_input() {
        let directory = temp_data_directory("isolation");
        let hash = crate::db::sha256_hex("draft".as_bytes());
        mark_scene_dirty(&directory, "project-a", "scenes/甲.md", &hash, "t1").unwrap();
        mark_scene_dirty(&directory, "project-b", "scenes/乙.md", &hash, "t2").unwrap();
        let drafts = list_unclean_drafts(&directory).unwrap();
        assert_eq!(drafts.len(), 2);
        assert_eq!(drafts[0].scene_relative_path, "scenes/甲.md");

        assert!(mark_scene_dirty(&directory, "project-a", "../escape.md", &hash, "t3").is_err());
        assert!(mark_scene_dirty(&directory, "project-a", "scenes/甲.md", "not-a-hash", "t3").is_err());
        assert!(clear_scene_dirty(&directory, "../escape.md").is_err());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn unclean_drafts_survive_restart_and_only_store_path_and_hash() {
        let directory = temp_data_directory("restart");
        let relative_path = "scenes/0002-长夜.md";
        let content_hash = crate::db::sha256_hex("正文机密内容绝不落盘".as_bytes());
        mark_scene_dirty(&directory, "project-id", relative_path, &content_hash, "t1").unwrap();

        let drafts = list_unclean_drafts(&directory).unwrap();
        assert_eq!(drafts.len(), 1);
        let persisted = fs::read_to_string(dirty_markers_directory(&directory).join(format!(
            "{}.{MARKER_FILE_EXTENSION}",
            encode_scene_relative_path(relative_path)
        )))
        .unwrap();
        assert!(!persisted.contains("正文机密内容绝不落盘"));
        assert_eq!(drafts[0].content_hash, content_hash);
        fs::remove_dir_all(directory).unwrap();
    }
}
