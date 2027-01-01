use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use chrono::Datelike;

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::commands::ai::load_scene_rows;
use crate::commands::import::count_manuscript_characters;
use crate::commands::state::{SceneRow, open_project_by_id, validate_stable_id};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum WordCountGranularity {
    Scene,
    Sequence,
    Act,
    Book,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum WordCountPeriod {
    Day,
    Week,
    Month,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchWordCountArgs {
    project_id: String,
    granularity: WordCountGranularity,
    node_id: Option<String>,
    period: Option<WordCountPeriod>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WordCountBucket {
    node_id: String,
    display_title: String,
    prose_count: usize,
    dialogue_count: usize,
    annotation_count: usize,
    total_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchWordCountResult {
    buckets: Vec<WordCountBucket>,
    total_count: usize,
}

// 基础投影计数只剔除 HTML 注释块；对白/叙述/批注的语义分桶由上层 TS core 按格式预设计算。
pub(crate) fn classify_word_counts(body: &str) -> (usize, usize, usize) {
    (count_manuscript_characters(&strip_html_comments(body)), 0, 0)
}

fn strip_html_comments(body: &str) -> String {
    let mut result = String::with_capacity(body.len());
    let mut remaining = body;
    while let Some(start) = remaining.find("<!--") {
        result.push_str(&remaining[..start]);
        if let Some(end_offset) = remaining[start..].find("-->") {
            remaining = &remaining[start + end_offset + 3..];
        } else {
            remaining = "";
        }
    }
    result.push_str(remaining);
    result
}

fn make_bucket(
    node_id: String,
    display_title: String,
    prose_count: usize,
    dialogue_count: usize,
    annotation_count: usize,
) -> WordCountBucket {
    WordCountBucket {
        node_id,
        display_title,
        prose_count,
        dialogue_count,
        annotation_count,
        total_count: prose_count + dialogue_count + annotation_count,
    }
}

fn period_start(period: WordCountPeriod) -> Option<chrono::DateTime<chrono::Utc>> {
    let now = chrono::Utc::now();
    let today = now.date_naive();
    match period {
        WordCountPeriod::Day => now.date_naive().and_hms_opt(0, 0, 0).map(|moment| moment.and_utc()),
        WordCountPeriod::Week => {
            let days_from_monday = today.weekday().num_days_from_monday() as i64;
            (today - chrono::Duration::days(days_from_monday))
                .and_hms_opt(0, 0, 0)
                .map(|moment| moment.and_utc())
        }
        WordCountPeriod::Month => now
            .date_naive()
            .with_day(1)
            .and_then(|first| first.and_hms_opt(0, 0, 0))
            .map(|moment| moment.and_utc()),
    }
}

fn parse_event_time(value: &str) -> Option<chrono::DateTime<chrono::Utc>> {
    chrono::DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|moment| moment.with_timezone(&chrono::Utc))
}

#[tauri::command]
pub fn fetch_word_count(args: FetchWordCountArgs) -> Result<FetchWordCountResult, String> {
    let (connection, project_directory) = open_project_by_id(&args.project_id)?;
    if let Some(node_id) = args.node_id.as_deref() {
        validate_stable_id(node_id, "nodeId")?;
    }
    let scenes = load_scene_rows(&connection, &args.project_id, &project_directory, None)?;
    let mut statement = connection
        .prepare(
            "SELECT node_id, parent_node_id, level_kind, display_title, updated_at
               FROM structure_nodes WHERE project_id = ?1 ORDER BY narrative_order, node_id",
        )
        .map_err(|cause| cause.to_string())?;
    let node_rows = statement
        .query_map([&args.project_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .map_err(|cause| cause.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|cause| cause.to_string())?;
    let mut children_by_parent: HashMap<String, Vec<String>> = HashMap::new();
    let mut node_title_by_id = HashMap::new();
        for (node_id, parent_node_id, _, display_title, _) in &node_rows {
        node_title_by_id.insert(node_id.clone(), display_title.clone());
                if let Some(parent_id) = parent_node_id {
            children_by_parent.entry(parent_id.clone()).or_default().push(node_id.clone());
        }
    }
    let descendants = |root_id: &str| -> BTreeSet<String> {
        let mut result = BTreeSet::new();
        let mut stack = vec![root_id.to_string()];
        while let Some(current) = stack.pop() {
            for child in children_by_parent.get(&current).into_iter().flatten() {
                if result.insert(child.clone()) {
                    stack.push(child.clone());
                }
            }
        }
        result
    };
    let period_threshold = args.period.and_then(period_start);
    let scene_counts: HashMap<String, (usize, usize, usize)> = scenes
        .iter()
        .filter(|scene| {
            period_threshold.as_ref().is_none_or(|start| {
                parse_event_time(&scene.updated_at).is_none_or(|updated| updated >= *start)
            })
        })
        .map(|scene| (scene.scene_id.clone(), classify_word_counts(&scene.body)))
        .collect();

    let mut buckets = Vec::new();
    match args.granularity {
        WordCountGranularity::Scene => {
            for scene in &scenes {
                let (prose, dialogue, annotation) = scene_counts.get(&scene.scene_id).copied().unwrap_or((0, 0, 0));
                let title = if scene.display_title.is_empty() {
                    scene.relative_path.clone()
                } else {
                    scene.display_title.clone()
                };
                buckets.push(make_bucket(scene.scene_id.clone(), title, prose, dialogue, annotation));
            }
        }
        WordCountGranularity::Sequence | WordCountGranularity::Act => {
            let wanted_level = if args.granularity == WordCountGranularity::Sequence {
                "sequence"
            } else {
                "act"
            };
            for (node_id, _, level_kind, display_title, _) in &node_rows {
                if level_kind != wanted_level {
                    continue;
                }
                let (mut prose, mut dialogue, mut annotation) = (0, 0, 0);
                for scene_id in descendants(node_id) {
                    if let Some((scene_prose, scene_dialogue, scene_annotation)) = scene_counts.get(&scene_id) {
                        prose += scene_prose;
                        dialogue += scene_dialogue;
                        annotation += scene_annotation;
                    }
                }
                buckets.push(make_bucket(node_id.clone(), display_title.clone(), prose, dialogue, annotation));
            }
        }
        WordCountGranularity::Book => {
            let title: String = connection
                .query_row("SELECT title FROM projects WHERE project_id = ?1", [&args.project_id], |row| row.get(0))
                .map_err(|cause| cause.to_string())?;
            let (mut prose, mut dialogue, mut annotation) = (0, 0, 0);
            for (scene_prose, scene_dialogue, scene_annotation) in scene_counts.values() {
                prose += scene_prose;
                dialogue += scene_dialogue;
                annotation += scene_annotation;
            }
            buckets.push(make_bucket(args.project_id.clone(), title, prose, dialogue, annotation));
        }
    }
    if let Some(target_node_id) = args.node_id.as_deref() {
        let included: HashSet<String> = if target_node_id == args.project_id {
            buckets.iter().map(|bucket| bucket.node_id.clone()).collect()
        } else {
            descendants(target_node_id).into_iter().collect()
        };
        buckets.retain(|bucket| included.contains(&bucket.node_id));
    }
    let total_count = buckets.iter().map(|bucket| bucket.total_count).sum();
    Ok(FetchWordCountResult {
        buckets,
        total_count,
    })
}
