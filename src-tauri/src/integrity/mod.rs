//! Integrity check of the user's data (specification §5.2 and §18.4), from Settings › Storage: the database, the
//! managed copies of the documents and the search index. The check only reads. Each repair is a separate action
//! the user asks for, and none deletes anything: the search index is derived data built again, files no document
//! refers to are set aside in the backups folder, and a lost copy is put back only from the very same file.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use rusqlite::{Connection, Transaction, params};
use serde::Serialize;
use ts_rs::TS;

use crate::error::{AppError, AppResult};
use crate::search::index::{self, INDEX_VERSION};
use crate::storage::FileStore;
use crate::util::now_ms;

/// Documents named one by one in a report; the others are counted.
const LISTED_FILES: usize = 50;
/// A managed file younger than this may belong to an import being written: it is never reported nor moved.
const SETTLE: Duration = Duration::from_secs(10 * 60);
/// Lines of SQLite's own report kept (for the log and support).
const DETAIL_LINES: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IntegrityReport {
    pub ok: bool,
    #[ts(type = "number")]
    pub checked_at: i64,
    /// Documents whose managed copy was checked.
    #[ts(type = "number")]
    pub documents: i64,
    pub problems: Vec<IntegrityProblem>,
}

/// What the check found, in terms the interface explains (specification §18.4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum IntegrityProblem {
    /// SQLite reports damage in the database file. `detail` is SQLite's own report, for the log and support.
    DatabaseDamaged { detail: String },
    /// Rows of a table refer to something that no longer exists.
    BrokenReferences {
        table: String,
        #[ts(type = "number")]
        count: i64,
    },
    /// The managed copy of a document is missing.
    MissingFile {
        #[serde(rename = "documentId")]
        document_id: String,
        title: String,
        #[serde(rename = "inTrash")]
        in_trash: bool,
    },
    /// The managed copy of a document does not have the size recorded at import: damaged or replaced.
    AlteredFile {
        #[serde(rename = "documentId")]
        document_id: String,
        title: String,
        #[serde(rename = "inTrash")]
        in_trash: bool,
    },
    /// More documents with a missing or altered copy than the report names.
    MoreFiles {
        #[ts(type = "number")]
        count: i64,
    },
    /// Files of managed storage that no document refers to (left by an interrupted operation).
    UnreferencedFiles {
        #[ts(type = "number")]
        count: i64,
        #[ts(type = "number")]
        bytes: i64,
    },
    /// Items absent from the search index, or entries of items that no longer exist.
    SearchIndex {
        #[ts(type = "number")]
        missing: i64,
        #[ts(type = "number")]
        stale: i64,
    },
}

/// Files set aside by a repair.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SetAside {
    #[ts(type = "number")]
    pub count: i64,
    /// Where they are, or `None` when there was nothing to set aside.
    pub folder: Option<String>,
}

/// Checks the database, the managed copies and the search index. Reads only.
pub fn check(connection: &Connection, store: &FileStore) -> AppResult<IntegrityReport> {
    let mut problems = database(connection)?;
    let documents = files(connection, store, &mut problems)?;
    problems.extend(search_index(connection)?);
    Ok(IntegrityReport {
        ok: problems.is_empty(),
        checked_at: now_ms(),
        documents,
        problems,
    })
}

fn database(connection: &Connection) -> AppResult<Vec<IntegrityProblem>> {
    let mut problems = Vec::new();
    let messages: Vec<String> = connection
        .prepare("PRAGMA integrity_check")?
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<_, _>>()?;
    let damage: Vec<String> = messages
        .into_iter()
        .filter(|message| message != "ok")
        .collect();
    if !damage.is_empty() {
        log::error!(
            "integrity check: the database reports damage: {}",
            damage.join("; ")
        );
        problems.push(IntegrityProblem::DatabaseDamaged {
            detail: damage
                .into_iter()
                .take(DETAIL_LINES)
                .collect::<Vec<_>>()
                .join("\n"),
        });
    }
    let broken: Vec<(String, i64)> = connection
        .prepare(r#"SELECT "table", count(*) FROM pragma_foreign_key_check GROUP BY "table" ORDER BY "table""#)?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (table, count) in broken {
        log::warn!("integrity check: {count} rows of {table} refer to missing rows");
        problems.push(IntegrityProblem::BrokenReferences { table, count });
    }
    Ok(problems)
}

fn settled(modified: Option<SystemTime>) -> bool {
    modified
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|age| age >= SETTLE)
}

/// Names of the managed files no document refers to, settled for a while (not an import being written).
fn unreferenced(
    connection: &Connection,
    store: &FileStore,
) -> AppResult<Vec<crate::storage::ManagedFile>> {
    let known: HashSet<String> = connection
        .prepare("SELECT stored_filename FROM documents")?
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<_, _>>()?;
    Ok(store
        .managed_files()?
        .into_iter()
        .filter(|file| !known.contains(&file.name) && settled(file.modified))
        .collect())
}

fn files(
    connection: &Connection,
    store: &FileStore,
    problems: &mut Vec<IntegrityProblem>,
) -> AppResult<i64> {
    let documents: Vec<(String, String, String, i64, bool)> = connection
        .prepare(
            "SELECT id, title, stored_filename, file_size, deleted_at IS NOT NULL FROM documents
             ORDER BY title COLLATE NOCASE, id",
        )?
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })?
        .collect::<Result<_, _>>()?;
    let mut listed = 0;
    let mut more = 0;
    for (document_id, title, stored_filename, size, in_trash) in &documents {
        let path = store.path_for(stored_filename)?;
        let problem = match fs::metadata(&path) {
            Ok(metadata) if metadata.is_file() => {
                if i64::try_from(metadata.len()).unwrap_or(i64::MAX) == *size {
                    None
                } else {
                    Some(IntegrityProblem::AlteredFile {
                        document_id: document_id.clone(),
                        title: title.clone(),
                        in_trash: *in_trash,
                    })
                }
            }
            _ => Some(IntegrityProblem::MissingFile {
                document_id: document_id.clone(),
                title: title.clone(),
                in_trash: *in_trash,
            }),
        };
        if let Some(problem) = problem {
            log::warn!(
                "integrity check: the managed copy of document {document_id} is missing or altered"
            );
            if listed < LISTED_FILES {
                problems.push(problem);
                listed += 1;
            } else {
                more += 1;
            }
        }
    }
    if more > 0 {
        problems.push(IntegrityProblem::MoreFiles { count: more });
    }
    let leftovers = unreferenced(connection, store)?;
    if !leftovers.is_empty() {
        let bytes = leftovers.iter().map(|file| file.size).sum::<u64>();
        problems.push(IntegrityProblem::UnreferencedFiles {
            count: i64::try_from(leftovers.len()).unwrap_or(i64::MAX),
            bytes: i64::try_from(bytes).unwrap_or(i64::MAX),
        });
    }
    Ok(i64::try_from(documents.len()).unwrap_or(i64::MAX))
}

fn search_index(connection: &Connection) -> AppResult<Option<IntegrityProblem>> {
    // Every document, note, workspace and tag has one row in the index of titles.
    let missing: i64 = connection.query_row(
        "SELECT
           (SELECT count(*) FROM documents AS item WHERE NOT EXISTS (SELECT 1 FROM search_entries AS entry
              WHERE entry.entity_type = 'document' AND entry.entity_id = item.id AND entry.index_name = 'title'))
         + (SELECT count(*) FROM notes AS item WHERE NOT EXISTS (SELECT 1 FROM search_entries AS entry
              WHERE entry.entity_type = 'note' AND entry.entity_id = item.id AND entry.index_name = 'title'))
         + (SELECT count(*) FROM workspaces AS item WHERE NOT EXISTS (SELECT 1 FROM search_entries AS entry
              WHERE entry.entity_type = 'workspace' AND entry.entity_id = item.id AND entry.index_name = 'title'))
         + (SELECT count(*) FROM tags AS item WHERE NOT EXISTS (SELECT 1 FROM search_entries AS entry
              WHERE entry.entity_type = 'tag' AND entry.entity_id = item.id AND entry.index_name = 'title'))",
        [],
        |row| row.get(0),
    )?;
    let stale: i64 = connection.query_row(
        "SELECT count(*) FROM search_entries AS entry WHERE entry.index_name = 'title' AND CASE entry.entity_type
           WHEN 'document' THEN NOT EXISTS (SELECT 1 FROM documents WHERE id = entry.entity_id)
           WHEN 'note' THEN NOT EXISTS (SELECT 1 FROM notes WHERE id = entry.entity_id)
           WHEN 'workspace' THEN NOT EXISTS (SELECT 1 FROM workspaces WHERE id = entry.entity_id)
           WHEN 'tag' THEN NOT EXISTS (SELECT 1 FROM tags WHERE id = entry.entity_id)
           ELSE 1 END",
        [],
        |row| row.get(0),
    )?;
    Ok((missing > 0 || stale > 0).then_some(IntegrityProblem::SearchIndex { missing, stale }))
}

/// Builds the search index again from the documents, notes, workspaces and tags. Returns the items indexed.
pub fn rebuild_search_index(transaction: &Transaction<'_>) -> AppResult<usize> {
    let count = index::rebuild(transaction)?;
    transaction.execute(
        "UPDATE search_index_state SET version = ?1, built_at = ?2 WHERE id = 1",
        params![INDEX_VERSION, now_ms()],
    )?;
    Ok(count)
}

/// Moves the managed files no document refers to into a new `unreferenced-files-<ms>` folder of `backups_dir`,
/// keeping their names. Nothing is deleted; files younger than ten minutes are left in place.
pub fn set_aside_unreferenced(
    connection: &Connection,
    store: &FileStore,
    backups_dir: &Path,
) -> AppResult<SetAside> {
    let leftovers = unreferenced(connection, store)?;
    if leftovers.is_empty() {
        return Ok(SetAside {
            count: 0,
            folder: None,
        });
    }
    let folder: PathBuf = backups_dir.join(format!("unreferenced-files-{}", now_ms()));
    let mut moved = 0;
    for file in &leftovers {
        let target = folder.join(&file.shard).join(&file.name);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::rename(&file.path, &target).map_err(|error| {
            AppError::Storage(format!("a file could not be set aside: {error}"))
        })?;
        moved += 1;
    }
    log::info!("{moved} unreferenced managed files set aside in backups");
    Ok(SetAside {
        count: moved,
        folder: Some(folder.display().to_string()),
    })
}

#[cfg(test)]
mod tests;
