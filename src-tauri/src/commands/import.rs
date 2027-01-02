use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db;
use crate::events::{self, AdoptionStatus, EventLogInput, EventSource};
use crate::files;
use crate::snapshot::{self, SnapshotReason};
use crate::commands::ai::{append_human_scene_event, load_scene_rows};
use crate::commands::state::{CommandState, open_project_by_id, validate_stable_id};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ExternalImportFormat {
    Markdown,
    Txt,
    Fountain,
    Fdx,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum DetectedEncoding {
    Utf8,
    Gb18030,
    Utf16Le,
    Utf16Be,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ExternalImportEncoding {
    #[default]
    Auto,
    Utf8,
    Gb18030,
    Utf16Le,
    Utf16Be,
}

impl DetectedEncoding {
    fn as_str(self) -> &'static str {
        match self {
            Self::Utf8 => "utf-8",
            Self::Gb18030 => "gb18030",
            Self::Utf16Le => "utf-16le",
            Self::Utf16Be => "utf-16be",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportExternalManuscriptArgs {
    project_id: String,
    source_path: String,
    format: ExternalImportFormat,
    #[serde(default)]
    encoding: ExternalImportEncoding,
    #[serde(default = "default_preview_only")]
    preview_only: bool,
    import_preview_id: Option<String>,
}

fn default_preview_only() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum StructureLevelKind {
    Act,
    Sequence,
    Scene,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportStructureNodePreview {
    level_kind: StructureLevelKind,
    display_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_path_hint: Option<String>,
    character_count: usize,
}

struct ParsedImportNode {
    level_kind: StructureLevelKind,
    display_title: String,
    source_path_hint: Option<String>,
    body: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportExternalManuscriptResult {
    import_preview_id: String,
    detected_encoding: DetectedEncoding,
    nodes: Vec<ImportStructureNodePreview>,
    applied: bool,
}

pub(crate) fn detect_encoding(raw_bytes: &[u8]) -> DetectedEncoding {
    if raw_bytes.starts_with(&[0xFF, 0xFE]) {
        return DetectedEncoding::Utf16Le;
    }
    if raw_bytes.starts_with(&[0xFE, 0xFF]) {
        return DetectedEncoding::Utf16Be;
    }
    if raw_bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return DetectedEncoding::Utf8;
    }
    if std::str::from_utf8(raw_bytes).is_ok() {
        return DetectedEncoding::Utf8;
    }
    if raw_bytes.len() >= 4 && raw_bytes.len() % 2 == 0 {
        let even_zeros = raw_bytes.iter().skip(1).step_by(2).filter(|byte| **byte == 0).count();
        let odd_zeros = raw_bytes.iter().step_by(2).filter(|byte| **byte == 0).count();
        if even_zeros > raw_bytes.len() / 8 && odd_zeros == 0 {
            return DetectedEncoding::Utf16Le;
        }
        if odd_zeros > raw_bytes.len() / 8 && even_zeros == 0 {
            return DetectedEncoding::Utf16Be;
        }
    }
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(raw_bytes, true);
    let guessed = detector.guess(None, true);
    if guessed == encoding_rs::UTF_16LE {
        return DetectedEncoding::Utf16Le;
    }
    if guessed == encoding_rs::UTF_16BE {
        return DetectedEncoding::Utf16Be;
    }
    DetectedEncoding::Gb18030
}

pub(crate) fn decode_import_bytes(
    raw_bytes: &[u8],
    requested: ExternalImportEncoding,
) -> Result<(DetectedEncoding, String), String> {
    let detected = match requested {
        ExternalImportEncoding::Utf8 => DetectedEncoding::Utf8,
        ExternalImportEncoding::Gb18030 => DetectedEncoding::Gb18030,
        ExternalImportEncoding::Utf16Le => DetectedEncoding::Utf16Le,
        ExternalImportEncoding::Utf16Be => DetectedEncoding::Utf16Be,
        ExternalImportEncoding::Auto => detect_encoding(raw_bytes),
    };
    let encoding = match detected {
        DetectedEncoding::Utf8 => encoding_rs::UTF_8,
        DetectedEncoding::Gb18030 => encoding_rs::GB18030,
        DetectedEncoding::Utf16Le => encoding_rs::UTF_16LE,
        DetectedEncoding::Utf16Be => encoding_rs::UTF_16BE,
    };
    let (cow, _, had_errors) = encoding.decode(raw_bytes);
    if had_errors {
        return Err(format!("{} decoding failed", detected.as_str()));
    }
    Ok((detected, cow.into_owned()))
}


fn parse_external_manuscript(
    body: &str,
    format: ExternalImportFormat,
    source_path: &str,
) -> Vec<ParsedImportNode> {
    match format {
        ExternalImportFormat::Fountain => parse_fountain_nodes(body, source_path),
        ExternalImportFormat::Fdx => parse_fdx_nodes(body, source_path),
        ExternalImportFormat::Markdown | ExternalImportFormat::Txt => {
            parse_heading_nodes(body, format == ExternalImportFormat::Markdown, source_path)
        }
    }
}

fn parse_heading_nodes(body: &str, markdown_headings: bool, source_path: &str) -> Vec<ParsedImportNode> {
    let mut nodes = Vec::new();
    let mut current: Option<ParsedImportNode> = None;
    for line in body.lines() {
        let heading = if markdown_headings {
            let trimmed = line.trim_start();
            let level = trimmed.bytes().take_while(|byte| *byte == b'#').count();
            if level > 0 && trimmed.as_bytes().get(level) == Some(&b' ') {
                Some((level, trimmed[level..].trim().to_string()))
            } else {
                None
            }
        } else {
            let trimmed = line.trim();
            let is_chapter = (trimmed.starts_with("第") && trimmed.contains("章"))
                || (trimmed.starts_with("第") && trimmed.contains("卷"));
            if is_chapter && trimmed.chars().count() <= 40 {
                Some((1, trimmed.to_string()))
            } else {
                None
            }
        };
        if let Some((level, title)) = heading {
            if let Some(previous) = current.take() {
                nodes.push(previous);
            }
            let level_kind = match level {
                1 => StructureLevelKind::Act,
                2 => StructureLevelKind::Sequence,
                _ => StructureLevelKind::Scene,
            };
            current = Some(ParsedImportNode {
                level_kind,
                display_title: if title.is_empty() { "未命名场景".to_string() } else { title },
                source_path_hint: Some(source_path.to_string()),
                body: String::new(),
            });
        } else if let Some(active) = current.as_mut() {
            active.body.push_str(line);
            active.body.push('\n');
        }
    }
    if let Some(last) = current.take() {
        nodes.push(last);
    }
    if nodes.is_empty() && !body.trim().is_empty() {
        nodes.push(ParsedImportNode {
            level_kind: StructureLevelKind::Scene,
            display_title: "导入正文".to_string(),
            source_path_hint: Some(source_path.to_string()),
            body: body.to_string(),
        });
    }
    nodes
}

fn parse_fountain_nodes(body: &str, source_path: &str) -> Vec<ParsedImportNode> {
    let mut nodes = Vec::new();
    let mut current: Option<ParsedImportNode> = None;
    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("===") {
            if let Some(previous) = current.take() {
                nodes.push(previous);
            }
            let title = trimmed.trim_matches('=').trim();
            current = Some(ParsedImportNode {
                level_kind: StructureLevelKind::Act,
                display_title: if title.is_empty() { "幕".to_string() } else { title.to_string() },
                source_path_hint: Some(source_path.to_string()),
                body: String::new(),
            });
        } else if trimmed.starts_with('.') && !trimmed.starts_with("..") {
            if let Some(previous) = current.take() {
                nodes.push(previous);
            }
            current = Some(ParsedImportNode {
                level_kind: StructureLevelKind::Scene,
                display_title: trimmed[1..].trim().to_string(),
                source_path_hint: Some(source_path.to_string()),
                body: String::new(),
            });
        } else if let Some(active) = current.as_mut() {
            active.body.push_str(line);
            active.body.push('\n');
        }
    }
    if let Some(last) = current.take() {
        nodes.push(last);
    }
    if nodes.is_empty() && !body.trim().is_empty() {
        nodes.push(ParsedImportNode {
            level_kind: StructureLevelKind::Scene,
            display_title: "导入剧本".to_string(),
            source_path_hint: Some(source_path.to_string()),
            body: body.to_string(),
        });
    }
    nodes
}

fn parse_fdx_nodes(body: &str, source_path: &str) -> Vec<ParsedImportNode> {
    let mut nodes = Vec::new();
    let mut in_scene_heading = false;
    let mut current: Option<ParsedImportNode> = None;
    let mut text_buffer = String::new();
    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed == "<Paragraph Type=\"Scene Heading\">" {
            if let Some(previous) = current.take() {
                nodes.push(previous);
            }
            current = Some(ParsedImportNode {
                level_kind: StructureLevelKind::Scene,
                display_title: "未命名场次".to_string(),
                source_path_hint: Some(source_path.to_string()),
                body: String::new(),
            });
            text_buffer.clear();
            in_scene_heading = true;
        } else if trimmed == "</Paragraph>" {
            if in_scene_heading {
                if let Some(active) = current.as_mut() {
                    let heading = text_buffer.trim();
                    if !heading.is_empty() {
                        active.display_title = heading.to_string();
                    }
                }
                in_scene_heading = false;
            } else if let Some(active) = current.as_mut() {
                active.body.push_str(text_buffer.trim());
                active.body.push('\n');
            }
            text_buffer.clear();
        } else if let Some(inner) = trimmed.strip_prefix("<Text>") {
            text_buffer.push_str(inner.trim_end_matches("</Text>"));
        }
    }
    if let Some(last) = current.take() {
        nodes.push(last);
    }
    if nodes.is_empty() && !body.trim().is_empty() {
        nodes.push(ParsedImportNode {
            level_kind: StructureLevelKind::Scene,
            display_title: "导入 FDX 剧本".to_string(),
            source_path_hint: Some(source_path.to_string()),
            body: body.to_string(),
        });
    }
    nodes
}

pub(crate) fn count_manuscript_characters(body: &str) -> usize {
    body.chars()
        .filter(|character| !character.is_whitespace() && !character.is_control())
        .count()
}

fn validate_import_source_extension(source_path: &Path) -> Result<(), String> {
    let extension = source_path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .ok_or_else(|| "import source must have a manuscript extension: md, markdown, txt, fountain or fdx".to_string())?;
    if !matches!(extension.as_str(), "md" | "markdown" | "txt" | "fountain" | "fdx") {
        return Err(format!(
            "unsupported import source extension .{extension}; expected md, markdown, txt, fountain or fdx"
        ));
    }
    Ok(())
}

fn validate_import_source_path(canonical_root: &Path, canonical_source: &Path) -> Result<(), String> {
    if !canonical_source.starts_with(canonical_root) || !canonical_source.is_file() {
        return Err("source path must be a file inside the registered project directory".to_string());
    }
    // A symlink inside the project can resolve to a non-manuscript file such as index.sqlite.
    validate_import_source_extension(canonical_source)
}

#[tauri::command]
pub fn import_external_manuscript(
    args: ImportExternalManuscriptArgs,
) -> Result<ImportExternalManuscriptResult, String> {
    validate_stable_id(&args.project_id, "projectId")?;
    let import_preview_id = args.import_preview_id.unwrap_or_else(db::new_stable_id);
    validate_stable_id(&import_preview_id, "importPreviewId")?;
    let source_path = PathBuf::from(&args.source_path);
    validate_import_source_extension(&source_path)?;
    let (_, project_directory) = open_project_by_id(&args.project_id)?;
    let canonical_root = project_directory
        .canonicalize()
        .map_err(|cause| cause.to_string())?;
    let canonical_source = source_path
        .canonicalize()
        .map_err(|_| "source file not found".to_string())?;
    validate_import_source_path(&canonical_root, &canonical_source)?;
    let raw_bytes = fs::read(&canonical_source).map_err(|cause| cause.to_string())?;
    let (detected_encoding, body) = decode_import_bytes(&raw_bytes, args.encoding)?;
    let parsed_nodes = parse_external_manuscript(&body, args.format, &args.source_path);
    let nodes: Vec<ImportStructureNodePreview> = parsed_nodes
        .iter()
        .map(|node| ImportStructureNodePreview {
            level_kind: node.level_kind,
            display_title: node.display_title.clone(),
            source_path_hint: node.source_path_hint.clone(),
            character_count: count_manuscript_characters(&node.body),
        })
        .collect();

    if !args.preview_only {
        let (connection, _) = open_project_by_id(&args.project_id)?;
        let current_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM structure_nodes WHERE project_id = ?1 AND level_kind = 'scene'",
                [&args.project_id],
                |row| row.get(0),
            )
            .map_err(|cause| cause.to_string())?;
        let mut order = current_count.max(0) as u32;
        let mut created_scenes = Vec::new();
        for node in &parsed_nodes {
            let scene_id = db::new_stable_id();
            let relative_path = files::scene_relative_path(order, &scene_id);
            order += 1;
            created_scenes.push((scene_id, relative_path, order - 1, node.body.clone(), node.display_title.clone()));
        }
        for (_, relative_path, _, body, _) in &created_scenes {
            files::write_scene_text(&project_directory, relative_path, body)
                .map_err(|cause| cause.to_string())?;
        }
        let mut connection = connection;
        let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
        for (scene_id, relative_path, narrative_order, body, display_title) in &created_scenes {
            let digest = db::sha256_hex(body.as_bytes());
            transaction.execute(
                "INSERT INTO structure_nodes (
                    node_id, project_id, level_kind, display_title, narrative_order,
                    scene_file_relative_path, created_at, updated_at, version
                 ) VALUES (?1, ?2, 'scene', ?3, ?4, ?5, ?6, ?6, 1)",
                params![
                    scene_id,
                    args.project_id,
                    display_title,
                    narrative_order,
                    relative_path,
                    db::now_rfc3339()
                ],
            ).map_err(|cause| cause.to_string())?;
            db::upsert_scene_projection(&transaction, &args.project_id, scene_id, relative_path, body, &digest)
                .map_err(|cause| cause.to_string())?;
            append_human_scene_event(
                &transaction,
                &args.project_id,
                scene_id,
                &format!("导入外部正文，预览 {import_preview_id}"),
                Some(format!("import:{import_preview_id}:{scene_id}")),
            )?;
        }
        transaction.commit().map_err(|cause| cause.to_string())?;
    }

    Ok(ImportExternalManuscriptResult {
        import_preview_id,
        detected_encoding,
        nodes,
        applied: !args.preview_only,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn isolated_project_dir(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "xiopus-import-tests-{}-{label}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn import_source_whitelist_rejects_index_sqlite_and_allows_manuscript_extensions() {
        let root = isolated_project_dir("whitelist");
        fs::create_dir_all(root.join("scenes")).unwrap();
        fs::write(root.join("index.sqlite"), "SQLite format 3\0正文").unwrap();
        fs::write(root.join("project.json"), "{\"title\":\"中文作品\"}").unwrap();
        fs::write(root.join("scenes").join("第一章·夜雨.MD"), "沈砚推开门").unwrap();

        assert!(validate_import_source_extension(&root.join("scenes/第一章·夜雨.MD")).is_ok());
        assert!(validate_import_source_extension(&root.join("草稿.fountain")).is_ok());
        assert!(validate_import_source_extension(&root.join("草稿.FDX")).is_ok());
        assert!(validate_import_source_extension(&root.join("草稿.markdown")).is_ok());
        assert!(validate_import_source_extension(&root.join("草稿.txt")).is_ok());
        assert!(validate_import_source_extension(&root.join("index.sqlite")).is_err());
        assert!(validate_import_source_extension(&root.join("project.json")).is_err());
        assert!(validate_import_source_extension(&root.join("无扩展名")).is_err());
        assert!(validate_import_source_path(&root, &root.join("index.sqlite")).is_err());
        assert!(validate_import_source_path(
            &root,
            &root.join("scenes/第一章·夜雨.MD")
        )
        .is_ok());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn chinese_path_with_utf16_bom_decodes_and_parses_headings() {
        let root = isolated_project_dir("chinese-utf16");
        let source = root.join("草稿·沈砚.utf16.txt");
        let mut source_bytes = vec![0xFE, 0xFF];
        source_bytes.extend(
            "# 第一章·夜雨\n沈砚推开门。"
                .encode_utf16()
                .flat_map(|unit| unit.to_be_bytes()),
        );
        fs::write(&source, source_bytes).unwrap();

        let raw_bytes = fs::read(&source).unwrap();
        assert_eq!(detect_encoding(&raw_bytes), DetectedEncoding::Utf16Be);
        let (detected_encoding, body) = decode_import_bytes(&raw_bytes, ExternalImportEncoding::Auto).unwrap();
        assert_eq!(detected_encoding, DetectedEncoding::Utf16Be);

        let nodes = parse_external_manuscript(&body, ExternalImportFormat::Markdown, "草稿·沈砚.utf16.txt");
        assert_eq!(nodes.len(), 1);
        assert_eq!(nodes[0].display_title, "第一章·夜雨");
        assert_eq!(nodes[0].body, "沈砚推开门。\n");
        assert_eq!(count_manuscript_characters(&nodes[0].body), 6);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn utf8_and_gb18030_chinese_paths_decode_without_utf16_offsets() {
        let root = isolated_project_dir("chinese-utf8-gb18030");
        let utf8_source = root.join("正文·沈砚.md");
        fs::write(&utf8_source, "# 第一幕\n沈砚 😀 茶杯".as_bytes()).unwrap();
        let raw_bytes = fs::read(&utf8_source).unwrap();
        assert_eq!(detect_encoding(&raw_bytes), DetectedEncoding::Utf8);
        let (_, body) = decode_import_bytes(&raw_bytes, ExternalImportEncoding::Auto).unwrap();
        assert_eq!(body, "# 第一幕\n沈砚 😀 茶杯");
        let hit_line = body.lines().nth(1).unwrap();
        assert_eq!(hit_line.encode_utf16().count(), 8);
        assert_eq!(hit_line.chars().count(), 7);

        let gb18030_source = root.join("旧稿·茶杯.txt");
        let (gb_bytes, _, _) = encoding_rs::GB18030.encode("第一章\n沈砚把茶杯放在桌上");
        fs::write(&gb18030_source, &gb_bytes).unwrap();
        let (_, decoded) = decode_import_bytes(&gb_bytes, ExternalImportEncoding::Auto).unwrap();
        assert_eq!(decoded, "第一章\n沈砚把茶杯放在桌上");
        fs::remove_dir_all(&root).unwrap();
    }
}
