//! 索引库连接、迁移与「文件 ↔ 索引」一致性自检。
//!
//! 正文与设定卡片以项目目录内的纯文本文件为真源；本模块只维护元数据、事件日志、
//! 版本索引、FTS5 倒排与查询投影。所有写操作只更新派生数据，绝不改写真源。

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::fts::register_cjk_tokenizer;

pub const INDEX_FILE_NAME: &str = "index.sqlite";
pub const BUSY_TIMEOUT_MS: i64 = 5000;

const MIGRATIONS: &[(i64, &str, &str)] = &[
    (
        1,
        "initial_schema",
        r#"
CREATE TABLE IF NOT EXISTS projects (
    project_id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    creation_mode TEXT NOT NULL CHECK (creation_mode IN ('novel', 'screenplay', 'hybrid')),
    default_format_preset_id TEXT NOT NULL,
    target_word_count INTEGER NOT NULL DEFAULT 0 CHECK (target_word_count >= 0),
    language TEXT NOT NULL DEFAULT 'zh-CN',
    summary TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    project_directory TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);

CREATE TABLE IF NOT EXISTS structure_nodes (
    node_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    parent_node_id TEXT REFERENCES structure_nodes(node_id) ON DELETE CASCADE,
    level_kind TEXT NOT NULL CHECK (level_kind IN ('act', 'sequence', 'scene', 'branch')),
    display_title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'concept',
    narrative_order INTEGER NOT NULL CHECK (narrative_order >= 0),
    story_time_json TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    scene_file_relative_path TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_structure_nodes_project_order
    ON structure_nodes(project_id, narrative_order);
CREATE UNIQUE INDEX IF NOT EXISTS idx_structure_nodes_project_file
    ON structure_nodes(project_id, scene_file_relative_path)
    WHERE scene_file_relative_path IS NOT NULL;

CREATE TABLE IF NOT EXISTS scene_cards (
    scene_id TEXT PRIMARY KEY NOT NULL REFERENCES structure_nodes(node_id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    card_file_relative_path TEXT NOT NULL,
    view_point TEXT,
    location TEXT,
    cast_json TEXT NOT NULL DEFAULT '[]',
    story_time_json TEXT,
    goal TEXT NOT NULL DEFAULT '',
    conflict TEXT NOT NULL DEFAULT '',
    turning_point TEXT NOT NULL DEFAULT '',
    tension INTEGER,
    emotion TEXT NOT NULL DEFAULT '',
    transition TEXT NOT NULL DEFAULT '',
    hook TEXT NOT NULL DEFAULT '',
    card_sha256 TEXT,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_scene_cards_project ON scene_cards(project_id);

CREATE TABLE IF NOT EXISTS state_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    character_id TEXT NOT NULL,
    scene_id TEXT REFERENCES structure_nodes(node_id) ON DELETE SET NULL,
    event_kind TEXT NOT NULL,
    story_time_json TEXT,
    payload_json TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_state_events_project_character
    ON state_events(project_id, character_id);

CREATE TABLE IF NOT EXISTS event_log (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    entity_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    occurred_at TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('human', 'ai')),
    autonomy_level TEXT NOT NULL DEFAULT 'L0',
    adoption_status TEXT NOT NULL DEFAULT 'not_applicable'
        CHECK (adoption_status IN ('pending', 'accepted', 'rejected', 'edited', 'not_applicable')),
    source_operation_id TEXT,
    summary TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_log_project_time
    ON event_log(project_id, occurred_at, event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_log_entity_version
    ON event_log(project_id, entity_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_log_idempotency_key
    ON event_log(project_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS snapshots (
    snapshot_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
    scene_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    compressed_bytes INTEGER NOT NULL CHECK (compressed_bytes > 0),
    uncompressed_bytes INTEGER NOT NULL CHECK (uncompressed_bytes >= 0),
    label TEXT,
    reason TEXT NOT NULL,
    is_locked INTEGER NOT NULL DEFAULT 0 CHECK (is_locked IN (0, 1)),
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_snapshots_project_scene_time
    ON snapshots(project_id, scene_id, created_at, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_snapshots_content_hash ON snapshots(content_hash);

CREATE TABLE IF NOT EXISTS settings (
    scope TEXT NOT NULL,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    PRIMARY KEY (scope, key)
);

CREATE TABLE IF NOT EXISTS scene_fts (
    scene_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    body TEXT NOT NULL,
    content_sha256 TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scene_fts_project ON scene_fts(project_id);

CREATE VIRTUAL TABLE IF NOT EXISTS scene_fts_index USING fts5(
    body,
    content='scene_fts',
    content_rowid='rowid',
    tokenize='cjk'
);

CREATE TRIGGER IF NOT EXISTS scene_fts_insert AFTER INSERT ON scene_fts BEGIN
    INSERT INTO scene_fts_index(rowid, body) VALUES (new.rowid, new.body);
END;
CREATE TRIGGER IF NOT EXISTS scene_fts_delete AFTER DELETE ON scene_fts BEGIN
    INSERT INTO scene_fts_index(scene_fts_index, rowid, body)
        VALUES ('delete', old.rowid, old.body);
END;
CREATE TRIGGER IF NOT EXISTS scene_fts_update AFTER UPDATE OF body ON scene_fts BEGIN
    INSERT INTO scene_fts_index(scene_fts_index, rowid, body)
        VALUES ('delete', old.rowid, old.body);
    INSERT INTO scene_fts_index(rowid, body) VALUES (new.rowid, new.body);
END;

CREATE TABLE IF NOT EXISTS scene_bigram_fallback (
    bigram TEXT NOT NULL,
    scene_id TEXT NOT NULL,
    occurrence_count INTEGER NOT NULL CHECK (occurrence_count > 0),
    PRIMARY KEY (bigram, scene_id)
);
CREATE INDEX IF NOT EXISTS idx_scene_bigram_fallback_scene ON scene_bigram_fallback(scene_id);
"#,
    ),
    (
        2,
        "scene_writing_format_columns",
        r#"
ALTER TABLE structure_nodes ADD COLUMN format_preset_id TEXT;
ALTER TABLE structure_nodes ADD COLUMN writing_mode TEXT CHECK (writing_mode IN ('prose', 'screenplay'));
"#,
    ),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileToIndexDiscrepancy {
    pub kind: String,
    pub scene_id: Option<String>,
    pub file_path: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileToIndexConsistencyCheck {
    pub project_id: String,
    pub checked_scene_count: usize,
    pub missing_index_rows: Vec<FileToIndexDiscrepancy>,
    pub missing_files: Vec<FileToIndexDiscrepancy>,
    pub stale_index_rows: Vec<FileToIndexDiscrepancy>,
    pub bigram_mismatches: Vec<String>,
}

impl FileToIndexConsistencyCheck {
    pub fn is_consistent(&self) -> bool {
        self.missing_index_rows.is_empty()
            && self.missing_files.is_empty()
            && self.stale_index_rows.is_empty()
            && self.bigram_mismatches.is_empty()
    }

    pub fn total_discrepancies(&self) -> usize {
        self.missing_index_rows.len()
            + self.missing_files.len()
            + self.stale_index_rows.len()
            + self.bigram_mismatches.len()
    }
}

pub fn open_connection(database_path: &Path) -> rusqlite::Result<Connection> {
    if let Some(parent_directory) = database_path.parent() {
        fs::create_dir_all(parent_directory)?;
    }
    let connection = Connection::open(database_path)?;
    configure_connection(&connection)?;
    Ok(connection)
}

pub fn configure_connection(connection: &Connection) -> rusqlite::Result<()> {
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.busy_timeout(std::time::Duration::from_millis(BUSY_TIMEOUT_MS as u64))?;
    connection.pragma_update(None, "foreign_keys", "ON")?;
    register_cjk_tokenizer(connection)?;
    Ok(())
}

pub fn open_project_db(project_directory: &Path) -> rusqlite::Result<Connection> {
    let mut connection = open_connection(&project_directory.join(INDEX_FILE_NAME))?;
    apply_migrations(&mut connection)?;
    crate::events::ensure_event_log_append_only_triggers(&mut connection)?;
    Ok(connection)
}

pub fn apply_migrations(connection: &mut Connection) -> rusqlite::Result<()> {
    let transaction = connection.transaction()?;
    transaction.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            checksum TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )?;

    let mut applied_versions = Vec::<i64>::new();
    {
        let mut statement = transaction.prepare("SELECT version FROM schema_migrations ORDER BY version")?;
        let rows = statement.query_map([], |row| row.get::<_, i64>(0))?;
        for version_result in rows {
            applied_versions.push(version_result?);
        }
    }

    for &(version, name, sql) in MIGRATIONS {
        let checksum = migration_checksum(sql);
        if let Some(applied) = applied_versions.iter().position(|candidate| *candidate == version) {
            let stored_checksum: String = transaction.query_row(
                "SELECT checksum FROM schema_migrations WHERE version = ?1",
                [version],
                |row| row.get(0),
            )?;
            if stored_checksum != checksum {
                return Err(rusqlite::Error::SqliteFailure(
                    rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CONSTRAINT),
                    Some(format!("migration {version} ({name}) diverged from applied checksum")),
                ));
            }
            applied_versions.remove(applied);
        } else {
            transaction.execute_batch(sql)?;
            transaction.execute(
                "INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (?1, ?2, ?3, ?4)",
                params![version, name, checksum, now_rfc3339()],
            )?;
        }
    }

    if let Some(unexpected_version) = applied_versions.first() {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CONSTRAINT),
            Some(format!("unknown applied migration version {unexpected_version}")),
        ));
    }
    transaction.commit()
}

fn migration_checksum(sql: &str) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(sql.as_bytes());
    let mut encoded = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        encoded.push_str(&format!("{byte:02x}"));
    }
    encoded
}

pub fn new_stable_id() -> String {
    Uuid::now_v7().to_string()
}

pub fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub fn upsert_project(
    connection: &Connection,
    project_id: &str,
    title: &str,
    creation_mode: &str,
    default_format_preset_id: &str,
    project_directory: &Path,
) -> rusqlite::Result<()> {
    let now = now_rfc3339();
    let directory_string = project_directory.to_string_lossy().into_owned();
    connection.execute(
        "INSERT INTO projects (
            project_id, title, creation_mode, default_format_preset_id,
            project_directory, created_at, updated_at, version
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, 1)
        ON CONFLICT(project_id) DO UPDATE SET
            title = excluded.title,
            creation_mode = excluded.creation_mode,
            default_format_preset_id = excluded.default_format_preset_id,
            project_directory = excluded.project_directory,
            updated_at = excluded.updated_at,
            version = projects.version + 1",
        params![
            project_id,
            title,
            creation_mode,
            default_format_preset_id,
            directory_string,
            now
        ],
    )?;
    Ok(())
}

pub fn upsert_scene_projection(
    transaction: &Transaction<'_>,
    project_id: &str,
    scene_id: &str,
    relative_path: &str,
    body: &str,
    content_sha256: &str,
) -> rusqlite::Result<()> {
    let now = now_rfc3339();
    transaction.execute(
        "INSERT INTO scene_fts(project_id, scene_id, body, content_sha256, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(scene_id) DO UPDATE SET
            body = excluded.body,
            content_sha256 = excluded.content_sha256,
            updated_at = excluded.updated_at",
        params![project_id, scene_id, body, content_sha256, now],
    )?;
    transaction.execute(
        "INSERT INTO structure_nodes (
            node_id, project_id, level_kind, display_title, narrative_order,
            scene_file_relative_path, created_at, updated_at, version
        ) VALUES (?1, ?2, 'scene', ?3, 0, ?4, ?5, ?5, 1)
        ON CONFLICT(node_id) DO UPDATE SET
            scene_file_relative_path = excluded.scene_file_relative_path,
            updated_at = excluded.updated_at,
            version = structure_nodes.version + 1",
        params![scene_id, project_id, relative_path, relative_path, now],
    )?;
    transaction.execute(
        "DELETE FROM scene_bigram_fallback WHERE scene_id = ?1",
        [scene_id],
    )?;
    let mut insert_bigram = transaction.prepare(
        "INSERT INTO scene_bigram_fallback(bigram, scene_id, occurrence_count)
         VALUES (?1, ?2, 1)
         ON CONFLICT(bigram, scene_id) DO UPDATE SET
            occurrence_count = occurrence_count + 1",
    )?;
    for bigram in extract_cjk_bigrams(body) {
        insert_bigram.execute(params![bigram, scene_id])?;
    }
    Ok(())
}

pub fn extract_cjk_bigrams(body: &str) -> Vec<String> {
    let mut result = Vec::new();
    let mut previous: Option<char> = None;
    for character in body.chars() {
        if let Some(first) = previous {
            if is_cjk_character(first) && is_cjk_character(character) {
                let mut pair = String::with_capacity(first.len_utf8() + character.len_utf8());
                pair.push(first);
                pair.push(character);
                result.push(pair);
            }
        }
        previous = Some(character);
    }
    result
}

fn is_cjk_character(character: char) -> bool {
    matches!(character,
        '\u{3400}'..='\u{4DBF}'
        | '\u{4E00}'..='\u{9FFF}'
        | '\u{F900}'..='\u{FAFF}'
        | '\u{20000}'..='\u{2EBEF}'
    )
}

pub fn append_event_log(
    transaction: &Transaction<'_>,
    project_id: &str,
    entity_id: &str,
    entity_type: &str,
    version: i64,
    source: &str,
    autonomy_level: &str,
    adoption_status: &str,
    source_operation_id: Option<&str>,
    summary: &str,
) -> rusqlite::Result<String> {
    let event_id = new_stable_id();
    transaction.execute(
        "INSERT INTO event_log (
            event_id, project_id, entity_id, entity_type, version, occurred_at,
            source, autonomy_level, adoption_status, source_operation_id, summary
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            event_id,
            project_id,
            entity_id,
            entity_type,
            version,
            now_rfc3339(),
            source,
            autonomy_level,
            adoption_status,
            source_operation_id,
            summary
        ],
    )?;
    Ok(event_id)
}

pub fn list_scene_files(project_directory: &Path) -> rusqlite::Result<Vec<(String, PathBuf)>> {
    let scenes_directory = project_directory.join("scenes");
    if !scenes_directory.exists() {
        return Ok(Vec::new());
    }
    let mut discovered = Vec::new();
    collect_scene_files(&scenes_directory, project_directory, &mut discovered)?;
    discovered.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(discovered)
}

fn collect_scene_files(
    directory: &Path,
    project_directory: &Path,
    discovered: &mut Vec<(String, PathBuf)>,
) -> rusqlite::Result<()> {
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let entry_path = entry.path();
        if entry_path.is_dir() {
            collect_scene_files(&entry_path, project_directory, discovered)?;
        } else if entry_path.is_file() && !is_temporary_file(&entry_path) {
            let relative_path = entry_path
                .strip_prefix(project_directory)
                .map_err(|cause| rusqlite::Error::ToSqlConversionFailure(Box::new(cause)))?
                .to_string_lossy()
                .replace('\\', "/");
            discovered.push((relative_path, entry_path));
        }
    }
    Ok(())
}

pub fn is_temporary_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with(".xiopus-tmp-"))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(bytes);
    let mut encoded = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        encoded.push_str(&format!("{byte:02x}"));
    }
    encoded
}

fn read_scene_id_from_filename(path: &Path) -> Option<String> {
    let file_stem = path.file_stem()?.to_str()?;
    let first_dash = file_stem.find('-')?;
    let candidate = &file_stem[first_dash + 1..];
    uuid::Uuid::parse_str(candidate).ok().map(|identifier| identifier.to_string())
}

/// 启动时核对「文件 ↔ 索引」：缺索引行、缺文件、正文哈希过期与 2 字回退表不同步均上报。
pub fn check_file_to_index_consistency(
    connection: &Connection,
    project_id: &str,
    project_directory: &Path,
) -> rusqlite::Result<FileToIndexConsistencyCheck> {
    let disk_files = list_scene_files(project_directory)?;
    let disk_by_relative_path: std::collections::BTreeMap<String, PathBuf> =
        disk_files.into_iter().collect();

    let mut indexed_by_relative_path: std::collections::BTreeMap<String, (String, String, String)> =
        std::collections::BTreeMap::new();
    {
        let mut statement = connection.prepare(
            "SELECT scene_id, body, content_sha256
               FROM scene_fts WHERE project_id = ?1",
        )?;
        let rows = statement.query_map([project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
        })?;
        for row_result in rows {
            let (scene_id, body, stored_hash) = row_result?;
            let relative_path: Option<String> = connection
                .query_row(
                    "SELECT scene_file_relative_path FROM structure_nodes
                      WHERE node_id = ?1 AND project_id = ?2",
                    params![scene_id, project_id],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(path) = relative_path {
                indexed_by_relative_path.insert(path, (scene_id, body, stored_hash));
            }
        }
    }

    let mut check = FileToIndexConsistencyCheck {
        project_id: project_id.to_string(),
        checked_scene_count: disk_by_relative_path.len(),
        missing_index_rows: Vec::new(),
        missing_files: Vec::new(),
        stale_index_rows: Vec::new(),
        bigram_mismatches: Vec::new(),
    };

    for (relative_path, absolute_path) in &disk_by_relative_path {
        let body = fs::read_to_string(absolute_path)?;
        let scene_id = read_scene_id_from_filename(absolute_path)
            .unwrap_or_else(new_stable_id);
        match indexed_by_relative_path.get(relative_path) {
            None => check.missing_index_rows.push(FileToIndexDiscrepancy {
                kind: "missing_index_row".to_string(),
                scene_id: Some(scene_id),
                file_path: relative_path.clone(),
                description: "scene text file has no scene_fts projection".to_string(),
            }),
            Some((indexed_scene_id, indexed_body, stored_hash)) => {
                let actual_hash = sha256_hex(body.as_bytes());
                if stored_hash != &actual_hash || indexed_body != &body {
                    check.stale_index_rows.push(FileToIndexDiscrepancy {
                        kind: "stale_index_row".to_string(),
                        scene_id: Some(indexed_scene_id.clone()),
                        file_path: relative_path.clone(),
                        description: "indexed body differs from text file".to_string(),
                    });
                }
            }
        }
    }

    let disk_paths: HashSet<&String> = disk_by_relative_path.keys().collect();
    for (relative_path, (scene_id, _, _)) in &indexed_by_relative_path {
        if !disk_paths.contains(relative_path) {
            check.missing_files.push(FileToIndexDiscrepancy {
                kind: "missing_file".to_string(),
                scene_id: Some(scene_id.clone()),
                file_path: relative_path.clone(),
                description: "scene_fts row points to a missing text file".to_string(),
            });
        }
    }

    {
        let mut statement = connection.prepare(
            "SELECT scene_id, body FROM scene_fts WHERE project_id = ?1",
        )?;
        let rows = statement.query_map([project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        for row_result in rows {
            let (scene_id, body) = row_result?;
            let expected: HashSet<String> = extract_cjk_bigrams(&body).into_iter().collect();
            let mut fallback_statement = connection.prepare(
                "SELECT bigram FROM scene_bigram_fallback WHERE scene_id = ?1",
            )?;
            let actual: HashSet<String> = fallback_statement
                .query_map([&scene_id], |row| row.get::<_, String>(0))?
                .collect::<rusqlite::Result<HashSet<String>>>()?;
            if expected != actual {
                check.bigram_mismatches.push(scene_id);
            }
        }
    }

    let mut orphan_statement = connection.prepare(
        "SELECT DISTINCT fallback.scene_id
           FROM scene_bigram_fallback AS fallback
           LEFT JOIN scene_fts AS indexed ON indexed.scene_id = fallback.scene_id
          WHERE indexed.scene_id IS NULL",
    )?;
    let orphan_rows = orphan_statement.query_map([], |row| row.get::<_, String>(0))?;
    let mut orphans = Vec::<String>::new();
    for orphan_result in orphan_rows {
        orphans.push(orphan_result?);
    }
    for orphan_scene_id in orphans {
        if !check.bigram_mismatches.contains(&orphan_scene_id) {
            check.bigram_mismatches.push(orphan_scene_id);
        }
    }

    Ok(check)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_project_directory(label: &str) -> PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "xiopus-db-test-{}-{}-{label}",
            std::process::id(),
            new_stable_id()
        ));
        fs::create_dir_all(directory.join("scenes")).unwrap();
        directory
    }

    #[test]
    fn pragma_configuration_and_schema_objects_are_present() {
        let project_directory = temp_project_directory("pragmas");
        let connection = open_project_db(&project_directory).unwrap();

        let journal_mode: String = connection
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        assert_eq!(journal_mode, "wal");
        let busy_timeout: i64 = connection
            .query_row("PRAGMA busy_timeout", [], |row| row.get(0))
            .unwrap();
        assert_eq!(busy_timeout, BUSY_TIMEOUT_MS);
        let foreign_keys: i64 = connection
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .unwrap();
        assert_eq!(foreign_keys, 1);
        let has_idempotency_column: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('event_log') WHERE name = 'idempotency_key'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(has_idempotency_column, 1);

        for table in [
            "projects",
            "structure_nodes",
            "scene_cards",
            "state_events",
            "event_log",
            "snapshots",
            "settings",
            "scene_fts",
            "scene_fts_index",
            "scene_bigram_fallback",
        ] {
            let exists: i64 = connection
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?1",
                    [table],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(exists, 1, "missing schema object {table}");
        }
    }

    #[test]
    fn migrations_are_idempotent_and_detect_divergence() {
        let project_directory = temp_project_directory("migrations");
        let mut connection = open_project_db(&project_directory).unwrap();
        apply_migrations(&mut connection).unwrap();
        let count: i64 = connection
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, MIGRATIONS.len() as i64);

        connection
            .execute(
                "UPDATE schema_migrations SET checksum = 'diverged' WHERE version = 1",
                [],
            )
            .unwrap();
        assert!(apply_migrations(&mut connection).is_err());
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn consistency_check_reports_missing_rows_stale_rows_and_missing_files() {
        let project_directory = temp_project_directory("consistency");
        let mut connection = open_project_db(&project_directory).unwrap();
        let project_id = new_stable_id();
        upsert_project(
            &connection,
            &project_id,
            "测试作品",
            "novel",
            "novel-default",
            &project_directory,
        )
        .unwrap();

        let scene_id = new_stable_id();
        let relative_path = format!("scenes/0001-{scene_id}.md");
        let body = "沈砚把茶杯放在桌上";
        fs::write(project_directory.join(&relative_path), body).unwrap();
        let transaction = connection.transaction().unwrap();
        upsert_scene_projection(
            &transaction,
            &project_id,
            &scene_id,
            &relative_path,
            body,
            &sha256_hex(body.as_bytes()),
        )
        .unwrap();
        append_event_log(
            &transaction,
            &project_id,
            &scene_id,
            "scene",
            1,
            "human",
            "L0",
            "not_applicable",
            None,
            "创建场景",
        )
        .unwrap();
        transaction.commit().unwrap();

        let clean = check_file_to_index_consistency(&connection, &project_id, &project_directory)
            .unwrap();
        assert!(clean.is_consistent(), "unexpected discrepancies: {clean:?}");

        fs::write(project_directory.join(&relative_path), "沈砚把茶杯放在桌上，林清走进来").unwrap();
        let stale = check_file_to_index_consistency(&connection, &project_id, &project_directory)
            .unwrap();
        assert_eq!(stale.stale_index_rows.len(), 1);
        assert!(stale.missing_index_rows.is_empty());

        let bigram_hits: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM scene_bigram_fallback WHERE bigram = '沈砚'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(bigram_hits, 1, "2-char Chinese exact fallback must index 沈砚");
        connection
            .execute(
                "INSERT INTO scene_bigram_fallback(bigram, scene_id, occurrence_count)
                 VALUES ('孤行', ?1, 1)",
                [&scene_id],
            )
            .unwrap();
        let orphan = check_file_to_index_consistency(&connection, &project_id, &project_directory)
            .unwrap();
        assert!(
            orphan.bigram_mismatches.contains(&scene_id),
            "orphan bigram fallback row must be reported"
        );
        connection
            .execute(
                "DELETE FROM scene_bigram_fallback WHERE bigram = '孤行' AND scene_id = ?1",
                [&scene_id],
            )
            .unwrap();

        fs::remove_file(project_directory.join(&relative_path)).unwrap();
        let missing_file = check_file_to_index_consistency(&connection, &project_id, &project_directory)
            .unwrap();
        assert_eq!(missing_file.missing_files.len(), 1);
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn event_log_is_append_only_with_monotonic_versions() {
        let project_directory = temp_project_directory("events");
        let mut connection = open_project_db(&project_directory).unwrap();
        let project_id = new_stable_id();
        upsert_project(&connection, &project_id, "事件作品", "screenplay", "film", &project_directory)
            .unwrap();
        let entity_id = new_stable_id();
        let transaction = connection.transaction().unwrap();
        let first = append_event_log(
            &transaction, &project_id, &entity_id, "scene", 1, "human", "L0", "not_applicable", None, "初稿",
        )
        .unwrap();
        let second = append_event_log(
            &transaction, &project_id, &entity_id, "scene", 2, "ai", "L1", "accepted", Some("op-1"), "润色建议采纳",
        )
        .unwrap();
        transaction.commit().unwrap();
        assert_ne!(first, second);
        let count: i64 = connection
            .query_row("SELECT COUNT(*) FROM event_log WHERE entity_id = ?1", [entity_id], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 2);
        assert!(Uuid::parse_str(&first).is_ok());
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn bigram_fallback_counts_repeated_occurrences() {
        let project_directory = temp_project_directory("bigram-count");
        let mut connection = open_project_db(&project_directory).unwrap();
        let project_id = new_stable_id();
        upsert_project(&connection, &project_id, "计数作品", "novel", "novel-default", &project_directory)
            .unwrap();
        let scene_id = new_stable_id();
        let relative_path = format!("scenes/0001-{scene_id}.md");
        let body = "沈砚把茶杯放在桌上，沈砚又拿起茶杯";
        fs::write(project_directory.join(&relative_path), body).unwrap();
        let transaction = connection.transaction().unwrap();
        upsert_scene_projection(
            &transaction,
            &project_id,
            &scene_id,
            &relative_path,
            body,
            &sha256_hex(body.as_bytes()),
        )
        .unwrap();
        transaction.commit().unwrap();

        let shen_yan_count: i64 = connection
            .query_row(
                "SELECT occurrence_count FROM scene_bigram_fallback
                  WHERE bigram = '沈砚' AND scene_id = ?1",
                [&scene_id],
                |row| row.get(0),
            )
            .unwrap();
        let cha_bei_count: i64 = connection
            .query_row(
                "SELECT occurrence_count FROM scene_bigram_fallback
                  WHERE bigram = '茶杯' AND scene_id = ?1",
                [&scene_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(shen_yan_count, 2, "2-char word appearing twice must count 2");
        assert_eq!(cha_bei_count, 2, "2-char word appearing twice must count 2");
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }

    #[test]
    fn first_open_supports_idempotent_event_writes_without_helper() {
        let project_directory = temp_project_directory("idempotency");
        let mut connection = open_project_db(&project_directory).unwrap();
        let project_id = new_stable_id();
        upsert_project(&connection, &project_id, "幂等作品", "novel", "novel-default", &project_directory)
            .unwrap();
        let entity_id = new_stable_id();
        let idempotency_key = format!("{project_id}:rule-1:source-1");
        let input = crate::events::EventLogInput {
            project_id: project_id.clone(),
            entity_id: entity_id.clone(),
            entity_type: "scene".to_string(),
            source: crate::events::EventSource::Human,
            adoption_status: crate::events::AdoptionStatus::NotApplicable,
            autonomy_level: "L0".to_string(),
            source_operation_id: None,
            summary: "自动化规则执行".to_string(),
            idempotency_key: Some(idempotency_key.clone()),
        };
        let transaction = connection.transaction().unwrap();
        let first = crate::events::append_idempotent_event(&transaction, &input).unwrap();
        let second = crate::events::append_idempotent_event(&transaction, &input).unwrap();
        transaction.commit().unwrap();
        assert!(matches!(first, crate::events::EventAppendOutcome::Appended { version: 1, .. }));
        assert!(matches!(second, crate::events::EventAppendOutcome::Duplicate { version: 1, .. }));
        assert_eq!(
            crate::events::find_event_by_idempotency_key(&connection, &project_id, &idempotency_key)
                .unwrap()
                .unwrap()
                .1,
            1
        );
        drop(connection);
        fs::remove_dir_all(project_directory).unwrap();
    }
}

/// 解析项目标识对应的项目目录：优先读项目表登记路径，否则回退到候选目录发现。
pub fn resolve_project_directory(project_id: &str) -> rusqlite::Result<Option<PathBuf>> {
    #[cfg(test)]
    if let Some(registered) = crate::commands::registered_test_project_directory(project_id) {
        return Ok(Some(registered));
    }
    for directory in crate::commands::candidate_project_directories().into_values() {
        let connection = open_project_db(&directory)?;
        let registered: Option<String> = connection
            .query_row(
                "SELECT project_directory FROM projects WHERE project_id = ?1",
                [project_id],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(path_string) = registered {
            let direct = PathBuf::from(&path_string);
            if direct.join(INDEX_FILE_NAME).is_file() {
                return Ok(Some(direct));
            }
            return Ok(Some(directory));
        }
    }
    Ok(None)
}

pub fn lock_projects_root_env() -> &'static std::sync::Mutex<()> {
    static PROJECTS_ROOT_ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    &PROJECTS_ROOT_ENV_LOCK
}

/// 只读查询某项目的快照元数据，按创建时间倒序返回最多 `limit` 条。
pub fn list_snapshots_for_project(
    connection: &Connection,
    project_id: &str,
    limit: i64,
) -> rusqlite::Result<Vec<crate::snapshot::SnapshotRecord>> {
    if limit <= 0 {
        return Ok(Vec::new());
    }
    let mut statement = connection.prepare(
        "SELECT snapshot_id, project_id, scene_id, content_hash, compressed_bytes,
                uncompressed_bytes, label, reason, is_locked, created_at, version
           FROM snapshots WHERE project_id = ?1
          ORDER BY created_at DESC, snapshot_id DESC LIMIT ?2",
    )?;
    let rows = statement.query_map(params![project_id, limit], |row| {
        Ok(crate::snapshot::SnapshotRecord {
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
    rows.collect()
}

/// 按项目与快照标识只读查询单条快照元数据。
pub fn get_snapshot_record(
    connection: &Connection,
    project_id: &str,
    snapshot_id: &str,
) -> rusqlite::Result<Option<crate::snapshot::SnapshotRecord>> {
    connection
        .query_row(
            "SELECT snapshot_id, project_id, scene_id, content_hash, compressed_bytes,
                    uncompressed_bytes, label, reason, is_locked, created_at, version
               FROM snapshots WHERE project_id = ?1 AND snapshot_id = ?2",
            params![project_id, snapshot_id],
            |row| {
                Ok(crate::snapshot::SnapshotRecord {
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

