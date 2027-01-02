//! 崩溃恢复候选：对照 dirty 标记中的 SHA-256 与磁盘正文哈希，只报告状态，绝不自动覆写真源。

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::db;
use crate::files;
use crate::recovery::{self, UncleanDraft};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DraftRecoveryStatus {
    Unchanged,
    Modified,
    Missing,
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UncleanDraftRecoveryCandidate {
    pub project_id: String,
    pub scene_relative_path: String,
    pub marked_at: String,
    pub marker_hash: String,
    pub current_hash: Option<String>,
    pub status: DraftRecoveryStatus,
}

pub fn evaluate_draft_recovery(
    marker_hash: &str,
    current_hash: Option<&str>,
) -> DraftRecoveryStatus {
    if !recovery::is_valid_content_hash(marker_hash) {
        return DraftRecoveryStatus::Conflict;
    }
    match current_hash {
        None => DraftRecoveryStatus::Missing,
        Some(hash) if hash == marker_hash => DraftRecoveryStatus::Unchanged,
        Some(hash) if recovery::is_valid_content_hash(hash) => DraftRecoveryStatus::Modified,
        Some(_) => DraftRecoveryStatus::Conflict,
    }
}

pub fn read_current_scene_hash(project_root: &Path, relative_path: &str) -> Option<String> {
    let resolved = files::resolve_scene_path(project_root, relative_path).ok()?;
    let body = fs::read_to_string(resolved).ok()?;
    Some(db::sha256_hex(body.as_bytes()))
}

/// 自动保存前核对磁盘正文哈希：与编辑器加载基线不同则阻断，防止静默覆写外部编辑。
pub fn verify_scene_save_baseline(
    project_root: &Path,
    relative_path: &str,
    expected_content_hash: &str,
) -> Result<(), String> {
    let current_hash = read_current_scene_hash(project_root, relative_path)
        .ok_or_else(|| format!("scene source missing before autosave: {relative_path}"))?;
    if current_hash != expected_content_hash {
        return Err(format!(
            "external scene modification detected before autosave: {relative_path}"
        ));
    }
    Ok(())
}

pub fn collect_draft_recovery_candidates(
    data_directory: &Path,
) -> Result<Vec<UncleanDraftRecoveryCandidate>, String> {
    let drafts: Vec<UncleanDraft> = recovery::list_unclean_drafts(data_directory)
        .map_err(|cause| cause.to_string())?;
    let mut candidates = Vec::with_capacity(drafts.len());
    for draft in drafts {
        let project_root = db::resolve_project_directory(&draft.project_id)
            .map_err(|cause| cause.to_string())?;
        let current_hash = project_root
            .as_deref()
            .and_then(|root| read_current_scene_hash(root, &draft.scene_relative_path));
        let status = evaluate_draft_recovery(&draft.content_hash, current_hash.as_deref());
        candidates.push(UncleanDraftRecoveryCandidate {
            project_id: draft.project_id,
            scene_relative_path: draft.scene_relative_path,
            marked_at: draft.marked_at,
            marker_hash: draft.content_hash,
            current_hash,
            status,
        });
    }
    Ok(candidates)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluate_status_covers_all_cases() {
        let hash = db::sha256_hex("沈砚推开门".as_bytes());
        assert_eq!(evaluate_draft_recovery(&hash, Some(&hash)), DraftRecoveryStatus::Unchanged);
        let other = db::sha256_hex("林清走进来".as_bytes());
        assert_eq!(evaluate_draft_recovery(&hash, Some(&other)), DraftRecoveryStatus::Modified);
        assert_eq!(evaluate_draft_recovery(&hash, None), DraftRecoveryStatus::Missing);
        assert_eq!(evaluate_draft_recovery("bad", Some(&hash)), DraftRecoveryStatus::Conflict);
    }

    #[test]
    fn collect_candidates_uses_chinese_path_and_marker_hash() {
        let root = std::env::temp_dir().join(format!(
            "xiopus-draft-recovery-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        let data_directory = root.join("数据");
        let project_directory = root.join("长夜作品");
        let relative_path = "scenes/0001-沈砚与林清·初遇.md";
        let body = "沈砚推开门，林清抬起头。";
        let marker_hash = db::sha256_hex(body.as_bytes());
        let project_id = db::new_stable_id();
        fs::create_dir_all(project_directory.join("scenes")).unwrap();
        crate::commands::register_test_project_directory(&project_id, project_directory.clone());
        {
            let connection = db::open_project_db(&project_directory).unwrap();
            db::upsert_project(
                &connection,
                &project_id,
                "恢复测试作品",
                "novel",
                "novel-default",
                &project_directory,
            )
            .unwrap();
        }
        files::write_scene_text(&project_directory, relative_path, body).unwrap();
        recovery::mark_scene_dirty(
            &data_directory,
            &project_id,
            relative_path,
            &marker_hash,
            "2027-01-01T00:00:00Z",
        )
        .unwrap();

        let unchanged = collect_draft_recovery_candidates(&data_directory).unwrap();
        assert_eq!(unchanged.len(), 1);
        assert_eq!(unchanged[0].project_id, project_id);
        assert_eq!(unchanged[0].scene_relative_path, relative_path);
        assert_eq!(unchanged[0].status, DraftRecoveryStatus::Unchanged);
        assert_eq!(unchanged[0].current_hash.as_deref(), Some(marker_hash.as_str()));

        files::write_scene_text(&project_directory, relative_path, "外部编辑器改写了正文").unwrap();
        let modified = collect_draft_recovery_candidates(&data_directory).unwrap();
        assert_eq!(modified[0].status, DraftRecoveryStatus::Modified);
        assert_eq!(modified[0].marker_hash, marker_hash);

        crate::commands::set_test_projects_root_override(None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn verify_scene_save_baseline_blocks_external_overwrite_and_missing_source() {
        let root = std::env::temp_dir().join(format!(
            "xiopus-save-baseline-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        let project_directory = root.join("长夜作品");
        let relative_path = "scenes/0001-沈砚·初遇.md";
        let original = "沈砚推开门，林清抬起头。";
        fs::create_dir_all(project_directory.join("scenes")).unwrap();
        files::write_scene_text(&project_directory, relative_path, original).unwrap();
        let baseline = db::sha256_hex(original.as_bytes());

        assert!(verify_scene_save_baseline(&project_directory, relative_path, &baseline).is_ok());
        assert!(verify_scene_save_baseline(&project_directory, "../escape.md", &baseline).is_err());

        files::write_scene_text(&project_directory, relative_path, "外部编辑器抢先写入").unwrap();
        assert!(verify_scene_save_baseline(&project_directory, relative_path, &baseline).is_err());

        fs::remove_file(project_directory.join(relative_path)).unwrap();
        assert!(verify_scene_save_baseline(&project_directory, relative_path, &baseline).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
