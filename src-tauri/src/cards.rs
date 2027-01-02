//! 设定与规划卡片以项目目录内的单文件 JSON 为真源，绝不改 scenes/ 下的正文文件。
//! 文件名固定为 <稳定ID>.json；每次写入与删除都在短事务内追加事件日志。

#[cfg(test)]
use rusqlite::OptionalExtension;
#[cfg(test)]
use std::collections::BTreeMap;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::db;
use crate::files::{self, write_atomic_text};

const CARD_FILE_EXTENSION: &str = "json";

// 卡片类型与项目目录内相对目录一一对应，白名单阻止任意路径拼接。
const CARD_DIRECTORIES: &[(&str, &str)] = &[
    ("character", "characters"),
    ("scene", "outline/cards"),
    ("location", "settings/location"),
    ("faction", "settings/faction"),
    ("item", "settings/item"),
    ("term", "settings/term"),
    ("world_rule", "settings/rule"),
    ("foreshadow", "outline/cards"),
    ("plot_line", "outline/cards"),
    ("timeline_event", "outline/cards"),
    ("act_blueprint", "outline/cards"),
    ("annotation", "annotations"),
    ("relation_event", "relation_events"),
    ("scrapbook", "settings/scrapbook"),
    ("smart_view_store", "settings/persistence/smart-view-store"),
    ("context_preset_store", "settings/persistence/context-preset-store"),
    ("operation_history_store", "settings/persistence/operation-history-store"),
    ("usage_summary_store", "settings/persistence/usage-summary-store"),
    ("keymap_binding_store", "settings/persistence/keymap-binding-store"),
    ("appearance_setting_store", "settings/persistence/appearance-setting-store"),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardFileRecord {
    pub card_type: String,
    pub card_id: String,
    pub relative_path: String,
    pub content: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCardsPayload {
    pub project_id: String,
    pub cards: Vec<CardFileRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardWriteResult {
    pub card_type: String,
    pub card_id: String,
    pub relative_path: String,
    pub version: i64,
    pub event_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardDeleteResult {
    pub card_type: String,
    pub card_id: String,
    pub relative_path: String,
    pub version: i64,
    pub event_id: String,
    pub deleted: bool,
}

fn card_directory(card_type: &str) -> Result<&'static str, String> {
    CARD_DIRECTORIES
        .iter()
        .find(|(candidate, _)| *candidate == card_type)
        .map(|(_, directory)| *directory)
        .ok_or_else(|| format!("unsupported card type: {card_type}"))
}

// ID 同时作为文件名，拒绝分隔符、控制字符、Windows 保留名与 . / .. 逃逸。
fn validate_card_id(card_id: &str) -> Result<(), String> {
    files::validate_single_path_component(card_id)
        .map_err(|_| "card id must be a single safe path component".to_string())?;
    if card_id.starts_with('.') || card_id.ends_with('.') {
        return Err("card id must not start or end with a dot".to_string());
    }
    if card_id.chars().any(|character| {
        character.is_control()
            || matches!(character, '<' | '>' | '"' | '|' | '?' | '*' | ':' | '\\' | '/')
    }) {
        return Err("card id contains illegal filename characters".to_string());
    }
    let stem = card_id.rsplit_once('.').map_or(card_id, |(before, _)| before);
    let uppercase_stem = stem.to_ascii_uppercase();
    if matches!(
        uppercase_stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    ) {
        return Err("card id is a reserved Windows file name".to_string());
    }
    Ok(())
}

fn extract_card_id(content: &Value) -> Result<String, String> {
    for field in [
        "cardId", "id", "locationId", "factionId", "ruleId", "entityId", "annotationId", "eventId",
        "entryId", "settingKey",
    ] {
        if let Some(candidate) = content.get(field).and_then(Value::as_str) {
            validate_card_id(candidate)?;
            return Ok(candidate.to_string());
        }
    }
    Err("card JSON must contain a stable id field (cardId, id, locationId, factionId, ruleId, entityId, annotationId, eventId, entryId or settingKey)".to_string())
}

fn card_relative_path(card_type: &str, card_id: &str) -> Result<String, String> {
    validate_card_id(card_id)?;
    let directory = card_directory(card_type)?;
    Ok(format!("{directory}/{card_id}.{CARD_FILE_EXTENSION}"))
}

fn resolve_card_path(project_directory: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let resolved = files::resolve_scene_path(project_directory, relative_path)
        .map_err(|cause| cause.to_string())?;
    let canonical_root = project_directory
        .canonicalize()
        .map_err(|cause| cause.to_string())?;
    let canonical_resolved = match resolved.canonicalize() {
        Ok(path) => path,
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => resolved.clone(),
        Err(cause) => return Err(cause.to_string()),
    };
    if !canonical_resolved.starts_with(&canonical_root) {
        return Err("card path escapes project directory".to_string());
    }
    Ok(resolved)
}

#[cfg(test)]
thread_local! {
    static TEST_PROJECT_DIRECTORY: std::cell::RefCell<Option<PathBuf>> =
        const { std::cell::RefCell::new(None) };
}

// 按 project_id 解析目录，避免前端传入任意路径绕过项目边界。
fn open_project_by_id(project_id: &str) -> Result<(rusqlite::Connection, PathBuf), String> {
    validate_uuid(project_id, "projectId")?;
    #[cfg(test)]
    if let Some(directory) = TEST_PROJECT_DIRECTORY.with(|cell| cell.borrow().clone()) {
        let connection = db::open_project_db(&directory).map_err(|cause| cause.to_string())?;
        let found: Option<String> = connection
            .query_row(
                "SELECT project_id FROM projects WHERE project_id = ?1",
                rusqlite::params![project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|cause| cause.to_string())?;
        if found.is_some() {
            return Ok((connection, directory));
        }
    }
    crate::commands::open_project_by_id(project_id)
}

fn validate_uuid(identifier: &str, field_name: &str) -> Result<(), String> {
    if Uuid::parse_str(identifier).is_ok() {
        return Ok(());
    }
    Err(format!("invalid {field_name}: expected UUIDv7"))
}

fn next_entity_version(
    connection: &rusqlite::Connection,
    project_id: &str,
    entity_id: &str,
) -> Result<i64, String> {
    let maximum: i64 = connection
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM event_log
              WHERE project_id = ?1 AND entity_id = ?2",
            rusqlite::params![project_id, entity_id],
            |row| row.get(0),
        )
        .map_err(|cause| cause.to_string())?;
    Ok(maximum + 1)
}

fn append_card_event(
    transaction: &rusqlite::Transaction<'_>,
    project_id: &str,
    card_type: &str,
    card_id: &str,
    version: i64,
    summary: &str,
) -> Result<String, String> {
    db::append_event_log(
        transaction,
        project_id,
        card_id,
        card_type,
        version,
        "human",
        "L0",
        "not_applicable",
        None,
        summary,
    )
    .map_err(|cause| cause.to_string())
}

// outline/cards 混放多类规划卡，按内容中的 ID 字段区分；其余目录由目录名唯一决定类型。
fn classify_card_type(directory: &str, content: &Value) -> String {
    if directory == "outline/cards" {
        return match content {
            Value::Object(fields) if fields.contains_key("foreshadowId") => "foreshadow".to_string(),
            Value::Object(fields) if fields.contains_key("plotLineId") => "plot_line".to_string(),
            Value::Object(fields) if fields.contains_key("eventId") => "timeline_event".to_string(),
            Value::Object(fields) if fields.contains_key("blueprintId") => "act_blueprint".to_string(),
            _ => "scene".to_string(),
        };
    }
    CARD_DIRECTORIES
        .iter()
        .find(|(_, candidate)| *candidate == directory)
        .map(|(card_type, _)| (*card_type).to_string())
        .unwrap_or_default()
}

fn read_cards_from_directory(
    project_directory: &Path,
    directory: &str,
    cards: &mut Vec<CardFileRecord>,
) -> Result<(), String> {
    let absolute_directory = project_directory.join(directory);
    if !absolute_directory.exists() {
        return Ok(());
    }
    let mut entries: Vec<PathBuf> = fs::read_dir(&absolute_directory)
        .map_err(|cause| cause.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && !db::is_temporary_file(path))
        .collect();
    entries.sort();
    for absolute_path in entries {
        let Some(file_name) = absolute_path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let Some(card_id) = file_name.strip_suffix(&format!(".{CARD_FILE_EXTENSION}")) else {
            continue;
        };
        if validate_card_id(card_id).is_err() {
            continue;
        }
        let relative_path = format!("{directory}/{file_name}");
        let body = fs::read_to_string(&absolute_path).map_err(|cause| cause.to_string())?;
        let content: Value = serde_json::from_str(&body)
            .map_err(|cause| format!("invalid card JSON at {relative_path}: {cause}"))?;
        cards.push(CardFileRecord {
            card_type: classify_card_type(directory, &content),
            card_id: card_id.to_string(),
            relative_path,
            content,
        });
    }
    Ok(())
}

#[tauri::command]
pub fn load_project_cards(project_id: String) -> Result<ProjectCardsPayload, String> {
    let (_, project_directory) = open_project_by_id(&project_id)?;
    let mut directories: BTreeSet<&'static str> = BTreeSet::new();
    for &(_, directory) in CARD_DIRECTORIES {
        directories.insert(directory);
    }
    let mut cards = Vec::new();
    for directory in directories {
        read_cards_from_directory(&project_directory, directory, &mut cards)?;
    }
    cards.sort_by(|left, right| {
        left.relative_path
            .cmp(&right.relative_path)
            .then(left.card_id.cmp(&right.card_id))
    });
    Ok(ProjectCardsPayload { project_id, cards })
}

fn write_card_json(
    project_id: &str,
    card_type: &str,
    card_json: Value,
    summary: &str,
) -> Result<CardWriteResult, String> {
    let (mut connection, project_directory) = open_project_by_id(project_id)?;
    let card_id = extract_card_id(&card_json)?;
    let relative_path = card_relative_path(card_type, &card_id)?;
    let absolute_path = resolve_card_path(&project_directory, &relative_path)?;
    let serialized = serde_json::to_string_pretty(&card_json).map_err(|cause| cause.to_string())?;
    write_atomic_text(&absolute_path, &serialized).map_err(|cause| cause.to_string())?;

    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    let version = next_entity_version(&transaction, project_id, &card_id)?;
    let event_id = append_card_event(&transaction, project_id, card_type, &card_id, version, summary)?;
    transaction.commit().map_err(|cause| cause.to_string())?;
    Ok(CardWriteResult {
        card_type: card_type.to_string(),
        card_id,
        relative_path,
        version,
        event_id,
    })
}

#[tauri::command]
pub fn save_character_card(project_id: String, card_json: Value) -> Result<CardWriteResult, String> {
    write_card_json(&project_id, "character", card_json, "保存角色卡")
}

#[tauri::command]
pub fn save_scene_card(project_id: String, card_json: Value) -> Result<CardWriteResult, String> {
    write_card_json(&project_id, "scene", card_json, "保存场景卡")
}

#[tauri::command]
pub fn save_world_card(
    project_id: String,
    card_type: String,
    card_json: Value,
) -> Result<CardWriteResult, String> {
    let summary = format!("保存设定卡·{card_type}");
    write_card_json(&project_id, &card_type, card_json, &summary)
}

#[tauri::command]
pub fn delete_card(
    project_id: String,
    card_type: String,
    card_id: String,
) -> Result<CardDeleteResult, String> {
    let (mut connection, project_directory) = open_project_by_id(&project_id)?;
    let relative_path = card_relative_path(&card_type, &card_id)?;
    let absolute_path = resolve_card_path(&project_directory, &relative_path)?;
    let deleted = match fs::remove_file(&absolute_path) {
        Ok(()) => true,
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => false,
        Err(cause) => return Err(cause.to_string()),
    };
    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    let version = next_entity_version(&transaction, &project_id, &card_id)?;
    let summary = format!("删除卡片·{card_type}");
    let event_id = append_card_event(&transaction, &project_id, &card_type, &card_id, version, &summary)?;
    transaction.commit().map_err(|cause| cause.to_string())?;
    Ok(CardDeleteResult {
        card_type,
        card_id,
        relative_path,
        version,
        event_id,
        deleted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_test_project(project_name: &str, title: &str) -> (PathBuf, String) {
        let parent = std::env::temp_dir().join(format!(
            "xiopus-cards-test-{}-{}",
            std::process::id(),
            db::new_stable_id()
        ));
        fs::create_dir_all(&parent).unwrap();
        let _ = project_name;
        let project_id = db::new_stable_id();
        let metadata = files::ProjectMetadataFile {
            project_id: project_id.clone(),
            title: title.to_string(),
            ..Default::default()
        };
        let project_directory = files::initialize_project_layout(&parent, project_name, &metadata).unwrap();
        let connection = db::open_project_db(&project_directory).unwrap();
        db::upsert_project(
            &connection,
            &project_id,
            &metadata.title,
            &metadata.creation_mode,
            &metadata.default_format_preset_id,
            &project_directory,
        )
        .unwrap();
        drop(connection);
        TEST_PROJECT_DIRECTORY.with(|cell| *cell.borrow_mut() = Some(project_directory.canonicalize().unwrap()));
        (parent, project_id)
    }

    #[test]
    fn chinese_path_two_char_names_and_roundtrip_across_all_card_types() {
        let (parent, project_id) = create_test_project("长夜与沈砚·第一卷", "长夜与沈砚");

        let character_id = db::new_stable_id();
        let character_card = serde_json::json!({
            "id": character_id,
            "version": 1,
            "canonicalName": "沈砚",
            "displayName": "沈砚"
        });
        let saved_character = save_character_card(project_id.clone(), character_card.clone()).unwrap();
        assert_eq!(saved_character.relative_path, format!("characters/{character_id}.json"));
        assert_eq!(saved_character.version, 1);

        let scene_id = db::new_stable_id();
        let scene_card = serde_json::json!({
            "cardId": scene_id,
            "nodeId": db::new_stable_id(),
            "location": "旧宅",
            "tension": 4
        });
        let saved_scene = save_scene_card(project_id.clone(), scene_card.clone()).unwrap();
        assert_eq!(saved_scene.relative_path, format!("outline/cards/{scene_id}.json"));

        let item_id = db::new_stable_id();
        let item_card = serde_json::json!({
            "id": item_id,
            "version": 1,
            "name": "茶杯"
        });
        let saved_item = save_world_card(project_id.clone(), "item".to_string(), item_card.clone()).unwrap();
        assert_eq!(saved_item.relative_path, format!("settings/item/{item_id}.json"));

        let location_id = db::new_stable_id();
        let location_card = serde_json::json!({
            "locationId": location_id,
            "version": 1,
            "canonicalName": "茶馆"
        });
        save_world_card(project_id.clone(), "location".to_string(), location_card.clone()).unwrap();

        let faction_id = db::new_stable_id();
        let faction_card = serde_json::json!({
            "factionId": faction_id,
            "version": 1,
            "fullName": "藏书阁"
        });
        save_world_card(project_id.clone(), "faction".to_string(), faction_card.clone()).unwrap();

        let rule_id = db::new_stable_id();
        let rule_card = serde_json::json!({
            "ruleId": rule_id,
            "version": 1,
            "title": "禁语",
            "category": "taboo"
        });
        save_world_card(project_id.clone(), "world_rule".to_string(), rule_card.clone()).unwrap();

        let loaded = load_project_cards(project_id.clone()).unwrap();
        assert_eq!(loaded.cards.len(), 6);
        let by_path: BTreeMap<&str, &Value> = loaded
            .cards
            .iter()
            .map(|record| (record.relative_path.as_str(), &record.content))
            .collect();
        assert_eq!(by_path[saved_character.relative_path.as_str()], &character_card);
        assert_eq!(by_path[saved_scene.relative_path.as_str()], &scene_card);
        assert_eq!(by_path[saved_item.relative_path.as_str()], &item_card);
        assert_eq!(
            by_path[format!("settings/location/{location_id}.json").as_str()],
            &location_card
        );
        assert_eq!(
            by_path[format!("settings/faction/{faction_id}.json").as_str()],
            &faction_card
        );
        assert_eq!(
            by_path[format!("settings/rule/{rule_id}.json").as_str()],
            &rule_card
        );

        let overwritten = save_character_card(project_id.clone(), serde_json::json!({
            "id": character_id,
            "version": 2,
            "canonicalName": "沈砚",
            "displayName": "沈砚·掌灯人"
        }))
        .unwrap();
        assert_eq!(overwritten.version, 2);

        let deleted = delete_card(project_id.clone(), "character".to_string(), character_id.clone()).unwrap();
        assert!(deleted.deleted);
        assert_eq!(deleted.version, 3);
        let after_delete = load_project_cards(project_id.clone()).unwrap();
        assert_eq!(after_delete.cards.len(), 5);
        assert!(!after_delete.cards.iter().any(|card| card.card_id == character_id));
        let delete_again = delete_card(project_id, "character".to_string(), character_id).unwrap();
        assert!(!delete_again.deleted);
        assert_eq!(delete_again.version, 4);

        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn annotation_card_roundtrip_event_log_and_rejection() {
        let (parent, project_id) = create_test_project("批注落盘作品", "批注测试");
        let annotation_id = db::new_stable_id();
        let annotation_card = serde_json::json!({
            "annotationId": annotation_id,
            "sceneId": db::new_stable_id(),
            "startOffset": 2,
            "endOffset": 5,
            "body": "沈砚在此停顿",
            "status": "pending",
            "anchorHash": "a1b2c3d4"
        });

        let saved = save_world_card(
            project_id.clone(),
            "annotation".to_string(),
            annotation_card.clone(),
        )
        .unwrap();
        assert_eq!(saved.card_type, "annotation");
        assert_eq!(saved.card_id, annotation_id);
        assert_eq!(saved.relative_path, format!("annotations/{annotation_id}.json"));
        assert_eq!(saved.version, 1);

        let loaded = load_project_cards(project_id.clone()).unwrap();
        assert_eq!(loaded.cards.len(), 1);
        assert_eq!(loaded.cards[0].card_type, "annotation");
        assert_eq!(loaded.cards[0].card_id, annotation_id);
        assert_eq!(loaded.cards[0].relative_path, saved.relative_path);
        assert_eq!(loaded.cards[0].content, annotation_card);

        let (connection, _) = open_project_by_id(&project_id).unwrap();
        let events: Vec<(String, i64)> = {
            let mut statement = connection
                .prepare(
                    "SELECT entity_type, version FROM event_log
                      WHERE project_id = ?1 AND entity_id = ?2 ORDER BY version",
                )
                .unwrap();
            statement
                .query_map(rusqlite::params![project_id, annotation_id], |row| {
                    Ok((row.get(0)?, row.get(1)?))
                })
                .unwrap()
                .collect::<rusqlite::Result<Vec<(String, i64)>>>()
                .unwrap()
        };
        assert_eq!(events, vec![("annotation".to_string(), 1)]);
        drop(connection);

        for illegal_id in ["../outside", "..\\outside", "a/b", ".", "..", "CON", ""] {
            let payload = serde_json::json!({ "annotationId": illegal_id, "body": "非法批注" });
            assert!(
                save_world_card(project_id.clone(), "annotation".to_string(), payload).is_err(),
                "annotation id must be rejected: {illegal_id}"
            );
            assert!(
                delete_card(project_id.clone(), "annotation".to_string(), illegal_id.to_string()).is_err(),
                "annotation delete id must be rejected: {illegal_id}"
            );
        }
        assert!(
            save_world_card(
                project_id.clone(),
                "../annotations".to_string(),
                serde_json::json!({ "annotationId": db::new_stable_id() }),
            )
            .is_err()
        );
        assert_eq!(load_project_cards(project_id.clone()).unwrap().cards.len(), 1);

        let deleted = delete_card(project_id.clone(), "annotation".to_string(), annotation_id.clone()).unwrap();
        assert!(deleted.deleted);
        assert_eq!(deleted.version, 2);
        assert!(load_project_cards(project_id).unwrap().cards.is_empty());

        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn relation_event_card_roundtrip_and_illegal_event_id_rejection() {
        let (parent, project_id) = create_test_project("关系事件作品", "关系测试");
        let event_id = db::new_stable_id();
        let relation_event = serde_json::json!({
            "eventId": event_id,
            "relationEntryId": db::new_stable_id(),
            "ownerCharacterId": db::new_stable_id(),
            "targetCharacterId": db::new_stable_id(),
            "startSceneId": db::new_stable_id(),
            "narrativeOrder": 3,
            "publicAttitude": "敬而远之",
            "trueAttitude": "戒备",
            "trustDelta": -2,
            "powerDifferenceDelta": 1
        });

        let saved = save_world_card(
            project_id.clone(),
            "relation_event".to_string(),
            relation_event.clone(),
        )
        .unwrap();
        assert_eq!(saved.card_type, "relation_event");
        assert_eq!(saved.card_id, event_id);
        assert_eq!(saved.relative_path, format!("relation_events/{event_id}.json"));
        assert_eq!(saved.version, 1);

        let loaded = load_project_cards(project_id.clone()).unwrap();
        assert_eq!(loaded.cards.len(), 1);
        assert_eq!(loaded.cards[0].card_type, "relation_event");
        assert_eq!(loaded.cards[0].card_id, event_id);
        assert_eq!(loaded.cards[0].relative_path, saved.relative_path);
        assert_eq!(loaded.cards[0].content, relation_event);

        let (connection, _) = open_project_by_id(&project_id).unwrap();
        let event_types: Vec<String> = {
            let mut statement = connection
                .prepare(
                    "SELECT entity_type FROM event_log
                      WHERE project_id = ?1 AND entity_id = ?2 ORDER BY version",
                )
                .unwrap();
            statement
                .query_map(rusqlite::params![project_id, event_id], |row| row.get(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<String>>>()
                .unwrap()
        };
        assert_eq!(event_types, vec!["relation_event".to_string()]);
        drop(connection);

        for illegal_id in ["../outside", "..\\outside", "a/b", ".", "..", "CON", ""] {
            let payload = serde_json::json!({ "eventId": illegal_id, "trustDelta": 1 });
            assert!(
                save_world_card(project_id.clone(), "relation_event".to_string(), payload).is_err(),
                "relation event id must be rejected: {illegal_id}"
            );
            assert!(
                delete_card(project_id.clone(), "relation_event".to_string(), illegal_id.to_string()).is_err(),
                "relation event delete id must be rejected: {illegal_id}"
            );
        }
        assert_eq!(load_project_cards(project_id.clone()).unwrap().cards.len(), 1);

        let deleted = delete_card(project_id.clone(), "relation_event".to_string(), event_id.clone()).unwrap();
        assert!(deleted.deleted);
        assert_eq!(deleted.version, 2);
        assert!(load_project_cards(project_id).unwrap().cards.is_empty());

        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn delete_relation_event_removes_only_its_own_file_and_appends_version() {
        let (parent, project_id) = create_test_project("关系删除作品", "删除测试");
        let first_id = db::new_stable_id();
        let second_id = db::new_stable_id();
        let first_relative_path = format!("relation_events/{first_id}.json");
        save_world_card(
            project_id.clone(),
            "relation_event".to_string(),
            serde_json::json!({ "eventId": first_id, "trustDelta": 1 }),
        )
        .unwrap();
        save_world_card(
            project_id.clone(),
            "relation_event".to_string(),
            serde_json::json!({ "eventId": second_id, "trustDelta": -1 }),
        )
        .unwrap();

        let deleted = delete_card(
            project_id.clone(),
            "relation_event".to_string(),
            first_id.clone(),
        )
        .unwrap();
        assert!(deleted.deleted);
        assert_eq!(deleted.card_type, "relation_event");
        assert_eq!(deleted.card_id, first_id);
        assert_eq!(deleted.relative_path, first_relative_path);
        assert_eq!(deleted.version, 2);

        let project_directory = parent.join("关系删除作品");
        assert!(!project_directory.join(&first_relative_path).exists());
        assert!(project_directory.join(format!("relation_events/{second_id}.json")).exists());
        let loaded = load_project_cards(project_id.clone()).unwrap();
        assert_eq!(loaded.cards.len(), 1);
        assert_eq!(loaded.cards[0].card_id, second_id);

        let (connection, _) = open_project_by_id(&project_id).unwrap();
        let versions: Vec<i64> = {
            let mut statement = connection
                .prepare(
                    "SELECT version FROM event_log
                      WHERE project_id = ?1 AND entity_id = ?2 ORDER BY version",
                )
                .unwrap();
            statement
                .query_map(rusqlite::params![project_id, first_id], |row| row.get(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<i64>>>()
                .unwrap()
        };
        assert_eq!(versions, vec![1, 2]);
        drop(connection);

        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn scrapbook_card_roundtrip_and_illegal_entry_id_rejection() {
        let (parent, project_id) = create_test_project("素材箱作品", "素材箱测试");
        let entry_id = db::new_stable_id();
        let scrapbook_card = serde_json::json!({
            "entryId": entry_id,
            "text": "旧宅门环上有青苔",
            "tags": ["氛围", "细节"],
            "sourceSceneId": db::new_stable_id()
        });

        let saved = save_world_card(
            project_id.clone(),
            "scrapbook".to_string(),
            scrapbook_card.clone(),
        )
        .unwrap();
        assert_eq!(saved.card_type, "scrapbook");
        assert_eq!(saved.card_id, entry_id);
        assert_eq!(saved.relative_path, format!("settings/scrapbook/{entry_id}.json"));
        assert_eq!(saved.version, 1);

        let loaded = load_project_cards(project_id.clone()).unwrap();
        assert_eq!(loaded.cards.len(), 1);
        assert_eq!(loaded.cards[0].card_type, "scrapbook");
        assert_eq!(loaded.cards[0].card_id, entry_id);
        assert_eq!(loaded.cards[0].relative_path, saved.relative_path);
        assert_eq!(loaded.cards[0].content, scrapbook_card);

        for illegal_id in ["../outside", "..\\outside", "a/b", ".", "..", "CON", ""] {
            let payload = serde_json::json!({ "entryId": illegal_id, "text": "非法素材" });
            assert!(
                save_world_card(project_id.clone(), "scrapbook".to_string(), payload).is_err(),
                "scrapbook entry id must be rejected: {illegal_id}"
            );
            assert!(
                delete_card(project_id.clone(), "scrapbook".to_string(), illegal_id.to_string()).is_err(),
                "scrapbook delete id must be rejected: {illegal_id}"
            );
        }
        assert!(
            save_world_card(
                project_id.clone(),
                "../settings/scrapbook".to_string(),
                serde_json::json!({ "entryId": db::new_stable_id() }),
            )
            .is_err()
        );
        assert_eq!(load_project_cards(project_id.clone()).unwrap().cards.len(), 1);

        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn path_escape_and_unknown_card_type_are_rejected() {
        let (parent, project_id) = create_test_project("路径逃逸作品", "逃逸测试");

        let escape_ids = ["../outside", "..\\outside", "a/b", "a\\b", ".", "..", "CON", "", "bad:name"];
        for escape_id in escape_ids {
            let payload = serde_json::json!({ "id": escape_id, "version": 1 });
            assert!(
                save_character_card(project_id.clone(), payload.clone()).is_err(),
                "card id must be rejected: {escape_id}"
            );
            assert!(
                delete_card(project_id.clone(), "character".to_string(), escape_id.to_string()).is_err(),
                "delete card id must be rejected: {escape_id}"
            );
        }
        assert!(
            save_world_card(
                project_id.clone(),
                "../../scenes".to_string(),
                serde_json::json!({ "id": db::new_stable_id() }),
            )
            .is_err()
        );
        assert!(
            delete_card(project_id.clone(), "../characters".to_string(), db::new_stable_id()).is_err()
        );
        let project_directory = parent.join("路径逃逸作品");
        assert!(
            fs::read_to_string(project_directory.join("project.json"))
                .unwrap()
                .contains("逃逸测试")
        );
        assert_eq!(
            fs::read_dir(project_directory.join("scenes")).unwrap().count(),
            0,
            "正文真源目录不得被卡片写入触碰"
        );

        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn card_writes_append_increasing_event_versions() {
        let (parent, project_id) = create_test_project("事件版本作品", "版本测试");
        let card_id = db::new_stable_id();

        let first = save_character_card(
            project_id.clone(),
            serde_json::json!({ "id": card_id, "version": 1, "canonicalName": "林清" }),
        )
        .unwrap();
        let second = save_character_card(
            project_id.clone(),
            serde_json::json!({ "id": card_id, "version": 2, "canonicalName": "林清" }),
        )
        .unwrap();
        let third = delete_card(project_id.clone(), "character".to_string(), card_id.clone()).unwrap();
        assert_eq!([first.version, second.version, third.version], [1, 2, 3]);

        let (connection, _) = open_project_by_id(&project_id).unwrap();
        let versions: Vec<i64> = {
            let mut statement = connection
                .prepare(
                    "SELECT version FROM event_log WHERE project_id = ?1 AND entity_id = ?2
                      ORDER BY version",
                )
                .unwrap();
            statement
                .query_map(rusqlite::params![project_id, card_id], |row| row.get(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<i64>>>()
                .unwrap()
        };
        assert_eq!(versions, vec![1, 2, 3]);
        drop(connection);

        fs::remove_dir_all(parent).unwrap();
    }
}
