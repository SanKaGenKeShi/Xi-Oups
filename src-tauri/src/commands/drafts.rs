use std::path::PathBuf;

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UncleanDraftPayload {
    pub project_id: String,
    pub scene_relative_path: String,
    pub content_hash: String,
    pub marked_at: String,
}

#[tauri::command]
pub fn list_unclean_drafts(data_directory: String) -> Result<Vec<UncleanDraftPayload>, String> {
    let trimmed = data_directory.trim();
    let resolved = if trimmed.is_empty() || trimmed == "." || trimmed == "./" || trimmed == ".\\" {
        crate::app_data_directory()
    } else {
        PathBuf::from(trimmed)
    };
    let drafts = crate::recovery::list_unclean_drafts(&resolved)
        .map_err(|cause| cause.to_string())?;
    Ok(drafts
        .into_iter()
        .map(|draft| UncleanDraftPayload {
            project_id: draft.project_id,
            scene_relative_path: draft.scene_relative_path,
            content_hash: draft.content_hash,
            marked_at: draft.marked_at,
        })
        .collect())
}
