use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::{self, FileToIndexConsistencyCheck};
use crate::events::{self, AdoptionStatus, EventLogInput, EventSource};
use crate::files;
use crate::snapshot::{self, SnapshotReason};
use crate::commands::ai::{append_human_scene_event, load_scene_rows};
use crate::commands::state::{CommandState, SceneRow, candidate_project_directories, open_project_by_id, validate_stable_id};

const MAX_SEARCH_HITS: usize = 200;
const MAX_REMEMBERED_SEARCHES: usize = 8;
const MAX_HIT_STORE_ENTRIES: usize = 1600;
const SNIPPET_RADIUS_CHARS: usize = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchScope {
    Manuscript,
    CharacterCard,
    Outline,
    Annotation,
    DiscardedDraft,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchRangeArgs {
    from_narrative_order: Option<i64>,
    to_narrative_order: Option<i64>,
    scene_ids: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchManuscriptArgs {
    project_id: String,
    query: String,
    #[serde(default)]
    use_regex: bool,
    #[serde(default)]
    match_whole_word: bool,
    #[serde(default = "default_search_scopes")]
    scopes: Vec<SearchScope>,
    range: Option<SearchRangeArgs>,
    #[serde(default = "default_search_limit")]
    limit: usize,
    replacement_preview: Option<String>,
}

fn default_search_scopes() -> Vec<SearchScope> {
    vec![SearchScope::Manuscript]
}

fn default_search_limit() -> usize {
    50
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ManuscriptSearchHit {
    pub(crate) hit_id: String,
    pub(crate) scene_id: String,
    pub(crate) scope: SearchScope,
    pub(crate) matched_text: String,
    snippet: String,
    pub(crate) start_utf16_offset: usize,
    pub(crate) end_utf16_offset: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    replacement_preview: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchManuscriptResult {
    hits: Vec<ManuscriptSearchHit>,
    total_count: usize,
}

#[derive(Debug, Clone)]
pub(crate) struct StoredHit {
    pub(crate) hit_id: String,
    pub(crate) scene_id: String,
    pub(crate) scope: SearchScope,
    pub(crate) start_byte_offset: usize,
    pub(crate) end_byte_offset: usize,
    pub(crate) matched_text: String,
}

impl StoredHit {
    pub(crate) fn to_response(&self, body: &str, replacement_preview: Option<&str>) -> ManuscriptSearchHit {
        let start_char = body[..self.start_byte_offset].chars().count();
        let end_char = start_char + self.matched_text.chars().count();
        let body_char_count = body.chars().count();
        let snippet_start = start_char.saturating_sub(SNIPPET_RADIUS_CHARS);
        let snippet_end = (end_char + SNIPPET_RADIUS_CHARS).min(body_char_count);
        let (snippet, prefix) = slice_by_char_range(body, snippet_start, snippet_end);
        let prefix_utf16 = prefix.encode_utf16().count();
        // CodeMirror offsets are UTF-16 code units, so surrogate pairs before the hit must count as two.
        let hit_start_utf16 = prefix_utf16 + snippet
            .chars()
            .take(start_char - snippet_start)
            .map(char::len_utf16)
            .sum::<usize>();
        ManuscriptSearchHit {
            hit_id: self.hit_id.clone(),
            scene_id: self.scene_id.clone(),
            scope: self.scope,
            matched_text: self.matched_text.clone(),
            snippet,
            start_utf16_offset: hit_start_utf16,
            end_utf16_offset: hit_start_utf16 + self.matched_text.encode_utf16().count(),
            replacement_preview: replacement_preview.map(ToString::to_string),
        }
    }
}

fn slice_by_char_range(body: &str, start_char: usize, end_char: usize) -> (String, String) {
    let mut prefix = String::new();
    let mut slice = String::new();
    for (index, character) in body.chars().enumerate() {
        if index < start_char {
            prefix.push(character);
        } else if index < end_char {
            slice.push(character);
        } else {
            break;
        }
    }
    (slice, prefix)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceManuscriptArgs {
    project_id: String,
    hit_ids: Vec<String>,
    replacement_text: String,
    undo_snapshot_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceManuscriptResult {
    undo_snapshot_id: String,
    replaced_count: usize,
    affected_scene_ids: Vec<String>,
}

#[derive(Default)]
pub(crate) struct HitStore {
    search_batches: VecDeque<Vec<String>>,
    ordered_hit_ids: Vec<String>,
    by_id: HashMap<String, StoredHit>,
}

impl HitStore {
    fn remember(&mut self, hits: Vec<StoredHit>) {
        let mut batch_ids = Vec::with_capacity(hits.len());
        for hit in hits {
            let hit_id = hit.hit_id.clone();
            if !self.by_id.contains_key(&hit_id) {
                self.ordered_hit_ids.push(hit_id.clone());
                self.by_id.insert(hit_id.clone(), hit);
            }
            batch_ids.push(hit_id);
        }
        self.search_batches.push_back(batch_ids);
        while self.search_batches.len() > MAX_REMEMBERED_SEARCHES {
            let Some(expired_batch) = self.search_batches.pop_front() else {
                break;
            };
            for hit_id in expired_batch {
                self.by_id.remove(&hit_id);
            }
        }
        self.ordered_hit_ids.retain(|hit_id| self.by_id.contains_key(hit_id));
        let overflow = self.ordered_hit_ids.len().saturating_sub(MAX_HIT_STORE_ENTRIES);
        if overflow > 0 {
            let removed: Vec<String> = self.ordered_hit_ids.drain(..overflow).collect();
            for hit_id in removed {
                self.by_id.remove(&hit_id);
            }
        }
    }

    fn get(&self, hit_id: &str) -> Option<&StoredHit> {
        self.by_id.get(hit_id)
    }
}

pub(crate) fn is_single_safe_component(component: &str) -> bool {
    !component.is_empty()
        && component != "."
        && component != ".."
        && !component.contains('/')
        && !component.contains('\\')
        && !component.contains('\0')
}

fn scoped_project_file(
    project_directory: &Path,
    subdirectory: &str,
    file_name: &str,
) -> Result<Option<PathBuf>, String> {
    if !is_single_safe_component(file_name) || !is_single_safe_component(subdirectory) {
        return Err("unsafe scoped file component".to_string());
    }
    let candidate = project_directory.join(subdirectory).join(file_name);
    let canonical_root = project_directory
        .canonicalize()
        .map_err(|cause| cause.to_string())?;
    let canonical_candidate = match candidate.canonicalize() {
        Ok(path) => path,
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(cause) => return Err(cause.to_string()),
    };
    if !canonical_candidate.starts_with(&canonical_root) {
        return Err("scoped file escapes project directory".to_string());
    }
    Ok(canonical_candidate.is_file().then_some(canonical_candidate))
}

fn range_allows(range: Option<&SearchRangeArgs>, scene_id: &str, narrative_order: i64) -> bool {
    let Some(range) = range else {
        return true;
    };
    if range.from_narrative_order.is_some_and(|from| narrative_order < from) {
        return false;
    }
    if range.to_narrative_order.is_some_and(|to| narrative_order > to) {
        return false;
    }
    if let Some(scene_ids) = range.scene_ids.as_ref() {
        if !scene_ids.iter().any(|candidate| candidate == scene_id) {
            return false;
        }
    }
    true
}

fn is_word_char(character: char) -> bool {
    character.is_alphanumeric() || character == '_'
}

fn is_cjk_query_char(character: char) -> bool {
    matches!(character,
        '\u{3400}'..='\u{4DBF}'
        | '\u{4E00}'..='\u{9FFF}'
        | '\u{F900}'..='\u{FAFF}'
        | '\u{20000}'..='\u{2EBEF}'
    )
}

fn is_genuine_hit(
    body: &str,
    start_byte: usize,
    end_byte: usize,
    query: &str,
    match_whole_word: bool,
) -> bool {
    if start_byte >= end_byte
        || end_byte > body.len()
        || !body.is_char_boundary(start_byte)
        || !body.is_char_boundary(end_byte)
    {
        return false;
    }
    if &body[start_byte..end_byte] != query {
        return false;
    }
    if !match_whole_word {
        return true;
    }
    let before = body[..start_byte].chars().next_back();
    let after = body[end_byte..].chars().next();
    !before.is_some_and(is_word_char) && !after.is_some_and(is_word_char)
}

fn fts_query_for(query: &str, match_whole_word: bool) -> Option<String> {
    let characters: Vec<char> = query.chars().collect();
    if characters.is_empty() {
        return None;
    }
    if characters.iter().all(|character| character.is_ascii_alphanumeric() || *character == '_') {
        let escaped: String = characters
            .iter()
            .map(|character| format!("\"{character}\""))
            .collect::<Vec<_>>()
            .join(" ");
        return Some(if match_whole_word {
            escaped
        } else {
            format!("\"{query}\"")
        });
    }
    if characters.iter().copied().all(is_cjk_query_char) {
        let bigrams: Vec<String> = characters
            .windows(2)
            .map(|pair| format!("\"{}\"", pair.iter().collect::<String>()))
            .collect();
        return Some(if bigrams.is_empty() {
            format!("\"{query}\"")
        } else {
            bigrams.join(" AND ")
        });
    }
    Some(format!("\"{}\"", query.replace('"', "\"\"")))
}

fn fts_candidate_ranges(
    connection: &Connection,
    scene_id: &str,
    body: &str,
    query: &str,
    match_whole_word: bool,
) -> Result<Vec<(usize, usize)>, String> {
    // FTS5 门控可能漏召回混排查询；精确扫描兜底保证逐字存在的命中不丢失。
    let exact = exact_ranges(body, query, match_whole_word);
    if !exact.is_empty() {
        return Ok(exact);
    }
    if let Some(fts_expression) = fts_query_for(query, match_whole_word) {
        // scene_fts_index is an external-content FTS5 table with only a body column, so scene_id
        // must come from the content table via the shared rowid.
        let matched: Option<String> = connection
            .query_row(
                "SELECT content.scene_id
                   FROM scene_fts_index
                   JOIN scene_fts AS content ON content.rowid = scene_fts_index.rowid
                  WHERE scene_fts_index MATCH ?1 AND content.scene_id = ?2",
                params![fts_expression, scene_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|cause| cause.to_string())?;
        if matched.is_some() {
            return Ok(exact_ranges(body, query, match_whole_word));
        }
    }
    let bigrams = db::extract_cjk_bigrams(query);
    if bigrams.len() == 1 {
        let present: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM scene_bigram_fallback WHERE bigram = ?1 AND scene_id = ?2",
                params![&bigrams[0], scene_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|cause| cause.to_string())?
            .unwrap_or(0);
        if present > 0 {
            return Ok(exact_ranges(body, query, match_whole_word));
        }
    }
    Ok(Vec::new())
}

pub(crate) fn exact_ranges(body: &str, query: &str, match_whole_word: bool) -> Vec<(usize, usize)> {
    body.match_indices(query)
        .map(|(start, matched)| (start, start + matched.len()))
        .filter(|(start, end)| is_genuine_hit(body, *start, *end, query, match_whole_word))
        .collect()
}

pub(crate) fn regex_ranges(body: &str, pattern_text: &str) -> Result<Vec<(usize, usize)>, String> {
    let pattern = regex::Regex::new(pattern_text).map_err(|cause| format!("invalid regex: {cause}"))?;
    Ok(pattern.find_iter(body).map(|found| (found.start(), found.end())).collect())
}


fn scope_body(
    connection: &Connection,
    project_directory: &Path,
    project_id: &str,
    scene: &SceneRow,
    scope: SearchScope,
) -> Result<Option<String>, String> {
    match scope {
        SearchScope::Manuscript => Ok(Some(scene.body.clone())),
        SearchScope::Annotation => {
            let annotations: Vec<String> = connection
                .prepare(
                    "SELECT text FROM scene_annotations
                      WHERE project_id = ?1 AND scene_id = ?2 ORDER BY created_at, annotation_id",
                )
                .and_then(|mut statement| {
                    let rows = statement.query_map(params![project_id, scene.scene_id], |row| row.get::<_, String>(0))?;
                    rows.collect()
                })
                .unwrap_or_default();
            Ok((!annotations.is_empty()).then(|| annotations.join("\n")))
        }
        SearchScope::CharacterCard | SearchScope::Outline | SearchScope::DiscardedDraft => {
            let relative = scene.relative_path.replace('\\', "/");
            let prefix = match scope {
                SearchScope::CharacterCard => "characters/",
                SearchScope::Outline => "outline/",
                SearchScope::DiscardedDraft => "drafts/",
                _ => unreachable!(),
            };
            let Some(file_name) = relative.strip_prefix("scenes/") else {
                return Ok(None);
            };
            let subdirectory = prefix.trim_end_matches('/');
            let Some(candidate) = scoped_project_file(project_directory, subdirectory, file_name)? else {
                return Ok(None);
            };
            Ok(Some(fs::read_to_string(candidate).map_err(|cause| cause.to_string())?))
        }
    }
}

#[tauri::command]
pub fn search_manuscript(
    state: tauri::State<'_, CommandState>,
    args: SearchManuscriptArgs,
) -> Result<SearchManuscriptResult, String> {
    validate_stable_id(&args.project_id, "projectId")?;
    if args.query.is_empty() || args.scopes.is_empty() || args.limit == 0 {
        return Err("invalid search arguments".to_string());
    }
    if let Some(range) = args.range.as_ref() {
        if let (Some(from), Some(to)) = (range.from_narrative_order, range.to_narrative_order) {
            if from > to {
                return Err("起始叙事顺序不得大于结束叙事顺序".to_string());
            }
        }
        for scene_id in range.scene_ids.iter().flatten() {
            validate_stable_id(scene_id, "sceneIds")?;
        }
    }
    if args.use_regex {
        regex::Regex::new(&args.query).map_err(|cause| format!("invalid regex: {cause}"))?;
    }
    let limit = args.limit.min(MAX_SEARCH_HITS);
    let (connection, project_directory) = open_project_by_id(&args.project_id)?;
    let scene_filter = args
        .range
        .as_ref()
        .and_then(|range| range.scene_ids.as_ref())
        .map(|scene_ids| scene_ids.iter().cloned().collect::<HashSet<_>>());
    let scenes = load_scene_rows(&connection, &args.project_id, &project_directory, scene_filter.as_ref())?;
    let mut stored_hits = Vec::new();
    let mut response_hits = Vec::new();
    for scene in &scenes {
        if response_hits.len() >= limit {
            break;
        }
        if !range_allows(args.range.as_ref(), &scene.scene_id, scene.narrative_order) {
            continue;
        }
        for &scope in &args.scopes {
            if response_hits.len() >= limit {
                break;
            }
            let Some(body) = scope_body(&connection, &project_directory, &args.project_id, scene, scope)? else {
                continue;
            };
            let ranges = if args.use_regex {
                regex_ranges(&body, &args.query)?
            } else if scope == SearchScope::Manuscript && !args.match_whole_word {
                fts_candidate_ranges(&connection, &scene.scene_id, &body, &args.query, false)?
            } else {
                exact_ranges(&body, &args.query, args.match_whole_word)
            };
            for (start_byte, end_byte) in ranges {
                if response_hits.len() >= limit {
                    break;
                }
                if !is_genuine_hit(&body, start_byte, end_byte, &args.query, args.match_whole_word) {
                    continue;
                }
                let stored = StoredHit {
                    hit_id: db::new_stable_id(),
                    scene_id: scene.scene_id.clone(),
                    scope,
                    start_byte_offset: start_byte,
                    end_byte_offset: end_byte,
                    matched_text: body[start_byte..end_byte].to_string(),
                };
                response_hits.push(stored.to_response(&body, args.replacement_preview.as_deref()));
                stored_hits.push(stored);
            }
        }
    }
    let total_count = response_hits.len();
    if let Ok(mut hit_store) = state.hit_store().lock() {
        hit_store.remember(stored_hits);
    }
    Ok(SearchManuscriptResult {
        hits: response_hits,
        total_count,
    })
}

#[tauri::command]
pub fn replace_manuscript(
    state: tauri::State<'_, CommandState>,
    args: ReplaceManuscriptArgs,
) -> Result<ReplaceManuscriptResult, String> {
    if args.hit_ids.is_empty() || args.hit_ids.len() > 200 {
        return Err("invalid hitIds count".to_string());
    }
    if let Some(undo_snapshot_id) = args.undo_snapshot_id.as_deref() {
        validate_stable_id(undo_snapshot_id, "undoSnapshotId")?;
    }
    let selected: Vec<StoredHit> = {
        let hit_store = state.hit_store().lock().map_err(|_| "hit store poisoned".to_string())?;
        args.hit_ids
            .iter()
            .map(|hit_id| hit_store.get(hit_id).cloned().ok_or_else(|| "hitId not found".to_string()))
            .collect::<Result<Vec<_>, String>>()?
    };
    let (connection, project_directory) = open_project_by_id(&args.project_id)?;
    let selected_scene_ids: HashSet<String> = selected.iter().map(|hit| hit.scene_id.clone()).collect();
    let scenes = load_scene_rows(
        &connection,
        &args.project_id,
        &project_directory,
        Some(&selected_scene_ids),
    )?;
    let mut grouped_by_scene: BTreeMap<String, Vec<StoredHit>> = BTreeMap::new();
    for hit in selected {
        grouped_by_scene.entry(hit.scene_id.clone()).or_default().push(hit);
    }
    for hits in grouped_by_scene.values_mut() {
        hits.sort_by(|left, right| right.start_byte_offset.cmp(&left.start_byte_offset));
        hits.dedup_by(|left, right| left.start_byte_offset == right.start_byte_offset);
    }
    let mut changed_scenes: Vec<(String, String, String, String)> = Vec::new();
    for scene in &scenes {
        let Some(hits) = grouped_by_scene.get(&scene.scene_id) else {
            continue;
        };
        let mut updated = scene.body.clone();
        let mut applied_any = false;
        for hit in hits {
            if hit.start_byte_offset <= updated.len()
                && updated.is_char_boundary(hit.start_byte_offset)
                && updated.is_char_boundary(hit.end_byte_offset)
                && &updated[hit.start_byte_offset..hit.end_byte_offset] == hit.matched_text
            {
                updated.replace_range(hit.start_byte_offset..hit.end_byte_offset, &args.replacement_text);
                applied_any = true;
            }
        }
        if applied_any {
            changed_scenes.push((
                scene.scene_id.clone(),
                scene.relative_path.clone(),
                scene.body.clone(),
                updated,
            ));
        }
    }
    if changed_scenes.is_empty() {
        return Err("no scene text matched the selected hits".to_string());
    }

    let undo_snapshot_id = args.undo_snapshot_id.unwrap_or_else(db::new_stable_id);
    let mut first_snapshot_id = None;
    for (scene_id, _, current_body, _) in &changed_scenes {
        let snapshot_result = if first_snapshot_id.is_none() {
            snapshot::create_snapshot_for_project(
                &project_directory,
                &args.project_id,
                scene_id,
                current_body,
                Some("批量替换撤销点"),
                SnapshotReason::BeforeRestore,
            )
            .map_err(|cause| cause.to_string())?
        } else {
            snapshot::archive_before_restore(
                &connection,
                &project_directory,
                &args.project_id,
                scene_id,
                current_body,
            )
            .map_err(|cause| cause.to_string())?
        };
        if first_snapshot_id.is_none() {
            first_snapshot_id = Some(snapshot_result.snapshot_id);
        }
    }
    let returned_snapshot_id = first_snapshot_id.unwrap_or(undo_snapshot_id);

    for (_, relative_path, _, updated) in &changed_scenes {
        files::write_scene_text(&project_directory, relative_path, updated)
            .map_err(|cause| cause.to_string())?;
    }
    let mut connection = connection;
    let transaction = connection.transaction().map_err(|cause| cause.to_string())?;
    for (scene_id, relative_path, _, updated) in &changed_scenes {
        let digest = db::sha256_hex(updated.as_bytes());
        db::upsert_scene_projection(&transaction, &args.project_id, scene_id, relative_path, updated, &digest)
            .map_err(|cause| cause.to_string())?;
        append_human_scene_event(
            &transaction,
            &args.project_id,
            scene_id,
            &format!("替换命中文本，撤销快照 {returned_snapshot_id}"),
            Some(format!("replace:{returned_snapshot_id}:{scene_id}")),
        )?;
    }
    transaction.commit().map_err(|cause| cause.to_string())?;

    if let Ok(mut hit_store) = state.hit_store().lock() {
        let removed: Vec<String> = args.hit_ids.iter().filter_map(|hit_id| hit_store.by_id.remove(hit_id).map(|_| hit_id.clone())).collect();
        let removed_set: HashSet<String> = removed.into_iter().collect();
        hit_store.ordered_hit_ids.retain(|hit_id| !removed_set.contains(hit_id));
    }
    Ok(ReplaceManuscriptResult {
        undo_snapshot_id: returned_snapshot_id,
        replaced_count: args.hit_ids.len(),
        affected_scene_ids: changed_scenes.into_iter().map(|(scene_id, _, _, _)| scene_id).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::state::{register_test_project_directory, set_test_projects_root_override};

    struct SearchFixture {
        project_id: String,
        scene_id: String,
        project_directory: PathBuf,
        parent_directory: PathBuf,
        connection: Connection,
    }

    impl SearchFixture {
        fn setup(label: &str, body: &str) -> Self {
            let parent_directory = std::env::temp_dir().join(format!(
                "xiopus-search-{label}-{}-{:?}",
                db::new_stable_id(),
                std::thread::current().id()
            ));
            let project_id = db::new_stable_id();
            let metadata = files::ProjectMetadataFile {
                project_id: project_id.clone(),
                title: format!("检索测试·{label}"),
                ..Default::default()
            };
            let project_directory =
                files::initialize_project_layout(&parent_directory, "检索作品", &metadata).unwrap();
            let project_directory = fs::canonicalize(project_directory).unwrap();
            let mut connection = db::open_project_db(&project_directory).unwrap();
            db::upsert_project(
                &connection,
                &project_id,
                &metadata.title,
                "novel",
                "novel-default",
                &project_directory,
            )
            .unwrap();
            let scene_id = db::new_stable_id();
            let relative_path = files::scene_relative_path(7, &scene_id);
            fs::write(project_directory.join(&relative_path), body).unwrap();
            let digest = db::sha256_hex(body.as_bytes());
            let transaction = connection.transaction().unwrap();
            db::upsert_scene_projection(
                &transaction,
                &project_id,
                &scene_id,
                &relative_path,
                body,
                &digest,
            )
            .unwrap();
            transaction.commit().unwrap();
            register_test_project_directory(&project_id, project_directory.clone());
            set_test_projects_root_override(Some(parent_directory.clone()));
            Self {
                project_id,
                scene_id,
                project_directory,
                parent_directory,
                connection,
            }
        }
    }

    impl Drop for SearchFixture {
        fn drop(&mut self) {
            set_test_projects_root_override(None);
            drop(&self.connection);
            let _ = fs::remove_dir_all(&self.parent_directory);
        }
    }

    #[test]
    fn fts_candidate_ranges_uses_rowid_to_resolve_scene_id() {
        let fixture = SearchFixture::setup("fts-rowid", "沈砚把茶杯放在桌上，林清走进来");
        assert_eq!(fts_query_for("沈砚", false).as_deref(), Some("\"沈砚\""));
        assert_eq!(
            fts_candidate_ranges(&fixture.connection, &fixture.scene_id, "沈砚把茶杯放在桌上，林清走进来", "沈砚", false)
                .unwrap(),
            vec![(0, 6)]
        );
        assert_eq!(fts_query_for("hello", false).as_deref(), Some("\"hello\""));
        assert_eq!(
            fts_candidate_ranges(&fixture.connection, &fixture.scene_id, "沈砚把茶杯放在桌上，林清走进来", "hello", false)
                .unwrap(),
            Vec::<(usize, usize)>::new()
        );
    }

    #[test]
    fn utf16_offsets_beyond_emoji_are_code_units() {
        let body = "沈砚 😀 茶杯";
        let (start, end) = exact_ranges(body, "茶杯", false)[0];
        let hit = StoredHit {
            hit_id: db::new_stable_id(),
            scene_id: db::new_stable_id(),
            scope: SearchScope::Manuscript,
            start_byte_offset: start,
            end_byte_offset: end,
            matched_text: "茶杯".to_string(),
        };
        let response = hit.to_response(body, None);
        assert_eq!(response.start_utf16_offset, 6);
        assert_eq!(response.end_utf16_offset, 8);
        assert_eq!(response.snippet, body);
    }

    #[test]
    fn fts_recalls_two_char_chinese_and_ascii_without_sql_error() {
        let body = "沈砚把茶杯放在桌上，林清走进来。code 查询";
        let fixture = SearchFixture::setup("fts-recall", body);
        for query in ["沈砚", "茶杯", "code"] {
            let ranges = fts_candidate_ranges(&fixture.connection, &fixture.scene_id, body, query, false)
                .unwrap();
            assert!(!ranges.is_empty(), "query {query} must be recalled without SQL error");
            assert_eq!(&body[ranges[0].0..ranges[0].1], query);
        }
    }
}
