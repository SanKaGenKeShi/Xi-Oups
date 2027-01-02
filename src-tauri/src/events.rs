//! 持久化事件日志与有界自动化执行队列。
//!
//! 版本递增与幂等去重约束在同一事务内完成，保证崩溃或重复触发不会产生重复事件。

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use tokio::sync::{Semaphore, mpsc};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EventSource {
    Human,
    Ai,
}

impl EventSource {
    pub fn as_str(self) -> &'static str {
        match self {
            EventSource::Human => "human",
            EventSource::Ai => "ai",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdoptionStatus {
    Pending,
    Accepted,
    Rejected,
    Edited,
    NotApplicable,
}

impl AdoptionStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            AdoptionStatus::Pending => "pending",
            AdoptionStatus::Accepted => "accepted",
            AdoptionStatus::Rejected => "rejected",
            AdoptionStatus::Edited => "edited",
            AdoptionStatus::NotApplicable => "not_applicable",
        }
    }
}

#[derive(Debug, Clone)]
pub struct EventLogInput {
    pub project_id: String,
    pub entity_id: String,
    pub entity_type: String,
    pub source: EventSource,
    pub autonomy_level: String,
    pub adoption_status: AdoptionStatus,
    pub source_operation_id: Option<String>,
    pub summary: String,
    pub idempotency_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EventAppendOutcome {
    Appended { event_id: String, version: i64 },
    Duplicate { event_id: String, version: i64 },
}

pub fn ensure_event_log_idempotency_index(connection: &mut rusqlite::Connection) -> rusqlite::Result<()> {
    let has_column: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('event_log') WHERE name = 'idempotency_key'",
            [],
            |row| row.get(0),
        )?;
    if has_column == 0 {
        connection.execute_batch("ALTER TABLE event_log ADD COLUMN idempotency_key TEXT;")?;
    }
    connection.execute_batch(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_event_log_idempotency_key
             ON event_log(project_id, idempotency_key)
             WHERE idempotency_key IS NOT NULL;",
    )?;
    ensure_event_log_append_only_triggers(connection)
}

/// 事件日志只能追加：触发器拦住 UPDATE/DELETE，回退必须写入新事件。
pub fn ensure_event_log_append_only_triggers(
    connection: &mut rusqlite::Connection,
) -> rusqlite::Result<()> {
    connection.execute_batch(
        "CREATE TRIGGER IF NOT EXISTS trg_event_log_no_update
             BEFORE UPDATE ON event_log
             BEGIN SELECT RAISE(ABORT, 'event_log is append-only'); END;
         CREATE TRIGGER IF NOT EXISTS trg_event_log_no_delete
             BEFORE DELETE ON event_log
             BEGIN SELECT RAISE(ABORT, 'event_log is append-only'); END;",
    )
}

pub fn next_entity_version(transaction: &Transaction<'_>, project_id: &str, entity_id: &str) -> rusqlite::Result<i64> {
    let current: Option<Option<i64>> = transaction
        .query_row(
            "SELECT MAX(version) FROM event_log WHERE project_id = ?1 AND entity_id = ?2",
            params![project_id, entity_id],
            |row| row.get(0),
        )
        .optional()?;
    Ok(current.flatten().unwrap_or(0) + 1)
}

pub fn append_idempotent_event(
    transaction: &Transaction<'_>,
    input: &EventLogInput,
) -> Result<EventAppendOutcome, String> {
    if let Some(key) = input.idempotency_key.as_deref() {
        if let Some(existing) = find_event_by_idempotency_key(transaction, &input.project_id, key)
            .map_err(|cause| cause.to_string())?
        {
            return Ok(EventAppendOutcome::Duplicate {
                event_id: existing.0,
                version: existing.1,
            });
        }
    }
    let version = next_entity_version(transaction, &input.project_id, &input.entity_id)
        .map_err(|cause| cause.to_string())?;
    let event_id = crate::db::new_stable_id();
    transaction
        .execute(
            "INSERT INTO event_log (
                event_id, project_id, entity_id, entity_type, version, occurred_at,
                source, autonomy_level, adoption_status, source_operation_id, summary, idempotency_key
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                event_id,
                input.project_id,
                input.entity_id,
                input.entity_type,
                version,
                crate::db::now_rfc3339(),
                input.source.as_str(),
                input.autonomy_level,
                input.adoption_status.as_str(),
                input.source_operation_id,
                input.summary,
                input.idempotency_key,
            ],
        )
        .map_err(|cause| cause.to_string())?;
    Ok(EventAppendOutcome::Appended { event_id, version })
}

pub fn find_event_by_idempotency_key(
    connection: &Connection,
    project_id: &str,
    idempotency_key: &str,
) -> rusqlite::Result<Option<(String, i64)>> {
    connection
        .query_row(
            "SELECT event_id, version FROM event_log
             WHERE project_id = ?1 AND idempotency_key = ?2",
            params![project_id, idempotency_key],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventLogEntry {
    pub event_id: String,
    pub entity_id: String,
    pub entity_type: String,
    pub version: i64,
    pub occurred_at: String,
    pub source: String,
    pub autonomy_level: String,
    pub adoption_status: String,
    pub source_operation_id: Option<String>,
    pub summary: String,
}

/// 只读查询事件日志，按发生时间倒序并限流；不修改历史，回退只能通过新事件实现。
pub fn list_project_event_log(
    connection: &Connection,
    project_id: &str,
    limit: i64,
) -> rusqlite::Result<Vec<EventLogEntry>> {
    let mut statement = connection.prepare(
        "SELECT event_id, entity_id, entity_type, version, occurred_at,
                source, autonomy_level, adoption_status, source_operation_id, summary
         FROM event_log
         WHERE project_id = ?1
         ORDER BY occurred_at DESC, event_id DESC
         LIMIT ?2",
    )?;
    let rows = statement.query_map(params![project_id, limit], |row| {
        Ok(EventLogEntry {
            event_id: row.get(0)?,
            entity_id: row.get(1)?,
            entity_type: row.get(2)?,
            version: row.get(3)?,
            occurred_at: row.get(4)?,
            source: row.get(5)?,
            autonomy_level: row.get(6)?,
            adoption_status: row.get(7)?,
            source_operation_id: row.get(8)?,
            summary: row.get(9)?,
        })
    })?;
    rows.collect()
}

#[derive(Debug, Clone)]
pub struct ExecutionQueueConfig {
    pub queue_capacity: usize,
    pub max_concurrent_operations: usize,
}

impl Default for ExecutionQueueConfig {
    fn default() -> Self {
        Self {
            queue_capacity: 64,
            max_concurrent_operations: 2,
        }
    }
}

/// 有界队列与并发槽位分离：队列满时立即拒绝，执行阶段由 Semaphore 限流。
#[derive(Clone)]
pub struct BoundedExecutionQueue {
    sender: mpsc::Sender<String>,
    receiver: Arc<Mutex<Option<mpsc::Receiver<String>>>>,
    permit_holder: Arc<Semaphore>,
    capacity: usize,
    max_concurrent: usize,
}

impl BoundedExecutionQueue {
    pub fn new(config: ExecutionQueueConfig) -> Result<Self, String> {
        if config.queue_capacity == 0 || config.max_concurrent_operations == 0 {
            return Err("queue capacity and concurrency limit must be positive".to_string());
        }
        let (sender, receiver) = mpsc::channel(config.queue_capacity);
        Ok(Self {
            sender,
            receiver: Arc::new(Mutex::new(Some(receiver))),
            permit_holder: Arc::new(Semaphore::new(config.max_concurrent_operations)),
            capacity: config.queue_capacity,
            max_concurrent: config.max_concurrent_operations,
        })
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    pub fn max_concurrent(&self) -> usize {
        self.max_concurrent
    }

    pub fn available_permits(&self) -> usize {
        self.permit_holder.available_permits()
    }

    pub fn try_enqueue(&self, operation_id: String) -> Result<(), String> {
        self.sender
            .try_send(operation_id)
            .map_err(|_| "execution queue is full".to_string())
    }

    pub async fn acquire_slot(&self) -> Result<tokio::sync::SemaphorePermit<'_>, String> {
        self.permit_holder
            .acquire()
            .await
            .map_err(|_| "execution queue closed".to_string())
    }

    pub fn take_receiver(&self) -> Option<mpsc::Receiver<String>> {
        self.receiver.lock().ok()?.take()
    }
}

#[derive(Default)]
pub struct IdempotencyKeyIndex {
    seen: Mutex<HashSet<String>>,
}

impl IdempotencyKeyIndex {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert_if_absent(&self, key: String) -> bool {
        match self.seen.lock() {
            Ok(mut seen) => seen.insert(key),
            Err(_) => false,
        }
    }
}

pub fn deduplicate_operation_keys(keys: &[String], seen: &IdempotencyKeyIndex) -> Vec<String> {
    keys.iter()
        .filter(|key| seen.insert_if_absent((*key).clone()))
        .cloned()
        .collect()
}

#[derive(Default)]
pub struct EntityVersionTracker {
    versions: Mutex<HashMap<(String, String), i64>>,
}

impl EntityVersionTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn next_version(&self, project_id: &str, entity_id: &str) -> i64 {
        let mut versions = match self.versions.lock() {
            Ok(versions) => versions,
            Err(_) => return 1,
        };
        let entry = versions
            .entry((project_id.to_string(), entity_id.to_string()))
            .or_insert(0);
        *entry += 1;
        *entry
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{apply_migrations, configure_connection, new_stable_id, open_project_db, upsert_project};

    fn test_input(project_id: &str, entity_id: &str, key: Option<&str>) -> EventLogInput {
        EventLogInput {
            project_id: project_id.to_string(),
            entity_id: entity_id.to_string(),
            entity_type: "scene".to_string(),
            source: EventSource::Ai,
            autonomy_level: "L1".to_string(),
            adoption_status: AdoptionStatus::Pending,
            source_operation_id: Some("op-1".to_string()),
            summary: "AI 建议待确认".to_string(),
            idempotency_key: key.map(ToString::to_string),
        }
    }

    #[test]
    fn idempotency_key_deduplicates_and_versions_increase_monotonically() {
        let mut connection = rusqlite::Connection::open_in_memory().unwrap();
        configure_connection(&connection).unwrap();
        apply_migrations(&mut connection).unwrap();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
        let project_id = new_stable_id();
        upsert_project(
            &connection,
            &project_id,
            "测试作品",
            "novel",
            "film",
            std::path::Path::new("/tmp/xiopus-events"),
        )
        .unwrap();
        let entity_id = new_stable_id();

        let inserted_key: Option<String> = connection
            .query_row("SELECT idempotency_key FROM event_log LIMIT 1", [], |row| row.get(0))
            .ok()
            .flatten();
        let first = {
            let transaction = connection.transaction().unwrap();
            assert_eq!(find_event_by_idempotency_key(&transaction, &project_id, "rule-1:event-1").unwrap(), None);
            let outcome = append_idempotent_event(
                &transaction,
                &test_input(&project_id, &entity_id, Some("rule-1:event-1")),
            )
            .unwrap();
            assert!(matches!(outcome, EventAppendOutcome::Appended { version: 1, .. }));
            transaction.commit().unwrap();
            outcome
        };
        let second = {
            let transaction = connection.transaction().unwrap();
            let outcome = append_idempotent_event(
                &transaction,
                &test_input(&project_id, &entity_id, Some("rule-1:event-1")),
            )
            .unwrap();
            transaction.commit().unwrap();
            outcome
        };
        let third = {
            let transaction = connection.transaction().unwrap();
            let outcome = append_idempotent_event(
                &transaction,
                &test_input(&project_id, &entity_id, Some("rule-1:event-2")),
            )
            .unwrap();
            transaction.commit().unwrap();
            outcome
        };
        assert_eq!(second, EventAppendOutcome::Duplicate {
            event_id: match &first { EventAppendOutcome::Appended { event_id, .. } => event_id.clone(), _ => unreachable!() },
            version: 1,
        });
        match (first, third) {
            (EventAppendOutcome::Appended { version: 1, .. }, EventAppendOutcome::Appended { version: 2, .. }) => {}
            other => panic!("unexpected versions: {other:?}"),
        }
        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM event_log WHERE project_id = ?1 AND entity_id = ?2",
                params![project_id, entity_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn append_records_source_and_adoption_status() {
        let mut connection = rusqlite::Connection::open_in_memory().unwrap();
        configure_connection(&connection).unwrap();
        apply_migrations(&mut connection).unwrap();
        let project_id = new_stable_id();
        upsert_project(
            &connection,
            &project_id,
            "测试作品",
            "novel",
            "film",
            std::path::Path::new("/tmp/xiopus-events"),
        )
        .unwrap();
        let entity_id = new_stable_id();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
        let transaction = connection.transaction().unwrap();
        append_idempotent_event(&transaction, &test_input(&project_id, &entity_id, None)).unwrap();
        transaction.commit().unwrap();
        let row: (String, String, String, i64) = connection
            .query_row(
                "SELECT source, adoption_status, autonomy_level, version FROM event_log
                 WHERE project_id = ?1 AND entity_id = ?2",
                params![project_id, entity_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(row, ("ai".to_string(), "pending".to_string(), "L1".to_string(), 1));
    }

    #[test]
    fn queue_capacity_rejects_overflow_and_semaphore_limits_concurrency() {
        let queue = BoundedExecutionQueue::new(ExecutionQueueConfig {
            queue_capacity: 2,
            max_concurrent_operations: 1,
        })
        .unwrap();
        assert_eq!(queue.capacity(), 2);
        assert!(queue.try_enqueue("op-1".to_string()).is_ok());
        assert!(queue.try_enqueue("op-2".to_string()).is_ok());
        assert!(queue.try_enqueue("op-3".to_string()).is_err());

        tokio_test_block_on(async {
            let permit = queue.acquire_slot().await.unwrap();
            assert_eq!(queue.available_permits(), 0);
            assert_eq!(queue.available_permits(), 0);
            drop(permit);
            assert_eq!(queue.available_permits(), 1);
            assert!(queue.acquire_slot().await.is_ok());
        });
    }

    #[test]
    fn in_memory_idempotency_index_and_version_tracker() {
        let index = IdempotencyKeyIndex::new();
        assert_eq!(
            deduplicate_operation_keys(
                &["a".to_string(), "a".to_string(), "b".to_string()],
                &index
            ),
            vec!["a".to_string(), "b".to_string()]
        );
        let tracker = EntityVersionTracker::new();
        assert_eq!(tracker.next_version("project", "entity"), 1);
        assert_eq!(tracker.next_version("project", "entity"), 2);
        assert_eq!(tracker.next_version("project", "other"), 1);
    }

    fn tokio_test_block_on<F: std::future::Future>(future: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(future)
    }

    #[test]
    fn ensure_idempotency_index_is_idempotent() {
        let mut connection = rusqlite::Connection::open_in_memory().unwrap();
        configure_connection(&connection).unwrap();
        apply_migrations(&mut connection).unwrap();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
    }

    #[test]
    fn open_project_db_supports_event_append() {
        let directory = std::env::temp_dir().join(format!("xiopus-events-{}", new_stable_id()));
        std::fs::create_dir_all(&directory).unwrap();
        let mut connection = open_project_db(&directory).unwrap();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
        let project_id = new_stable_id();
        upsert_project(
            &connection,
            &project_id,
            "事件作品",
            "novel",
            "film",
            &directory,
        )
        .unwrap();
        let entity_id = new_stable_id();
        let transaction = connection.transaction().unwrap();
        let outcome =
            append_idempotent_event(&transaction, &test_input(&project_id, &entity_id, Some("k-1")))
                .unwrap();
        transaction.commit().unwrap();
        assert!(matches!(outcome, EventAppendOutcome::Appended { version: 1, .. }));
        drop(connection);
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn append_only_history_records_chinese_paths_and_repeated_saves() {
        let directory = std::env::temp_dir().join(format!("xiopus-events-zh-{}", new_stable_id()));
        std::fs::create_dir_all(&directory).unwrap();
        let mut connection = open_project_db(&directory).unwrap();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
        let project_id = new_stable_id();
        upsert_project(
            &connection,
            &project_id,
            "长夜·沈砚作品",
            "novel",
            "novel-default",
            &directory,
        )
        .unwrap();
        let entity_id = new_stable_id();
        let relative_path = "scenes/0001-沈砚与林清·初遇.md";

        for revision in ["沈砚推开门。", "林清合上信。", "沈砚把灯调暗。"] {
            let transaction = connection.transaction().unwrap();
            let mut input = test_input(&project_id, &entity_id, None);
            input.source = EventSource::Human;
            input.autonomy_level = "L1".to_string();
            input.adoption_status = AdoptionStatus::Accepted;
            input.summary = format!("保存场景正文 {relative_path}：{revision}");
            append_idempotent_event(&transaction, &input).unwrap();
            transaction.commit().unwrap();
        }

        let entries = list_project_event_log(&connection, &project_id, 50).unwrap();
        assert_eq!(entries.len(), 3);
        assert_eq!(
            entries.iter().map(|entry| entry.version).collect::<Vec<_>>(),
            vec![3, 2, 1]
        );
        assert!(entries.iter().all(|entry| entry.source == "human"
            && entry.adoption_status == "accepted"
            && entry.autonomy_level == "L1"
            && entry.summary.contains(relative_path)));
        assert_eq!(
            entries[0].summary,
            format!("保存场景正文 {relative_path}：沈砚把灯调暗。")
        );

        assert!(connection
            .execute(
                "UPDATE event_log SET summary = '篡改历史' WHERE project_id = ?1",
                [&project_id],
            )
            .is_err(), "append-only triggers must forbid history mutation");
        assert!(connection
            .execute("DELETE FROM event_log WHERE project_id = ?1", [&project_id])
            .is_err(), "append-only triggers must forbid history deletion");
        assert_eq!(list_project_event_log(&connection, &project_id, 50).unwrap().len(), 3);

        let rolled_back = connection.transaction().unwrap();
        let outcome = append_idempotent_event(
            &rolled_back,
            &EventLogInput {
                project_id: project_id.clone(),
                entity_id: entity_id.clone(),
                entity_type: "scene".to_string(),
                source: EventSource::Human,
                autonomy_level: "L1".to_string(),
                adoption_status: AdoptionStatus::Accepted,
                source_operation_id: None,
                summary: "未提交事务不应留下历史".to_string(),
                idempotency_key: None,
            },
        )
        .unwrap();
        assert!(matches!(outcome, EventAppendOutcome::Appended { version: 4, .. }));
        rolled_back.rollback().unwrap();
        assert_eq!(list_project_event_log(&connection, &project_id, 50).unwrap().len(), 3);
        drop(connection);
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn list_project_event_log_is_read_only_ordered_and_limited() {
        let directory = std::env::temp_dir().join(format!("xiopus-events-list-{}", new_stable_id()));
        std::fs::create_dir_all(&directory).unwrap();
        let mut connection = open_project_db(&directory).unwrap();
        ensure_event_log_idempotency_index(&mut connection).unwrap();
        let project_id = new_stable_id();
        let other_project_id = new_stable_id();
        upsert_project(&connection, &project_id, "事件作品", "novel", "film", &directory).unwrap();
        upsert_project(&connection, &other_project_id, "其他作品", "novel", "film", &directory).unwrap();
        let entity_id = new_stable_id();
        let operation_id = new_stable_id();

        for summary in ["第一条事件", "第二条事件", "第三条事件"] {
            let transaction = connection.transaction().unwrap();
            let mut input = test_input(&project_id, &entity_id, None);
            input.summary = summary.to_string();
            input.source_operation_id = Some(operation_id.clone());
            append_idempotent_event(&transaction, &input).unwrap();
            transaction.commit().unwrap();
        }
        let other_transaction = connection.transaction().unwrap();
        append_idempotent_event(&other_transaction, &test_input(&other_project_id, &entity_id, None))
            .unwrap();
        other_transaction.commit().unwrap();

        let all = list_project_event_log(&connection, &project_id, 50).unwrap();
        assert_eq!(all.len(), 3);
        assert_eq!(all[0].summary, "第三条事件");
        assert_eq!(all[0].version, 3);
        assert_eq!(all[0].source, "ai");
        assert_eq!(all[0].autonomy_level, "L1");
        assert_eq!(all[0].adoption_status, "pending");
        assert_eq!(all[0].source_operation_id.as_deref(), Some(operation_id.as_str()));
        assert!(all[0].occurred_at >= all[2].occurred_at);
        let serialized = serde_json::to_value(&all[0]).unwrap();
        assert!(serialized.get("eventId").is_some());
        assert!(serialized.get("sourceOperationId").is_some());
        assert!(serialized.get("event_id").is_none());

        let limited = list_project_event_log(&connection, &project_id, 2).unwrap();
        assert_eq!(limited.len(), 2);
        assert_eq!(limited[0].event_id, all[0].event_id);
        assert_eq!(
            list_project_event_log(&connection, &project_id, 50).unwrap().len(),
            3,
            "read-only query must not delete history"
        );
        drop(connection);
        std::fs::remove_dir_all(directory).unwrap();
    }
}
