//! The integrity check on a real data folder: what it finds, and repairs that never delete anything.

use std::fs::File;
use std::time::{Duration, SystemTime};

use super::*;
use crate::db::Database;
use crate::paths::AppPaths;
use crate::repo::documents::{self, NewDocument};
use crate::repo::notes::{self, NoteContent, NoteFormat};
use crate::util::new_id;

struct Setup {
    dir: tempfile::TempDir,
    paths: AppPaths,
    database: Database,
    store: FileStore,
}

impl Setup {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("temporary directory");
        let paths = AppPaths::from_data_dir(dir.path().join("data"));
        paths.ensure_directories().expect("directories");
        let database = Database::open(&paths.database_file, &paths.backups_dir)
            .expect("database")
            .0;
        let store = FileStore::new(&paths);
        Self {
            dir,
            paths,
            database,
            store,
        }
    }

    /// A document imported from a file of the user, whose path is returned with its id.
    fn document(&self, name: &str, bytes: &[u8]) -> (String, PathBuf) {
        let source = self.dir.path().join(name);
        fs::write(&source, bytes).expect("source");
        let id = new_id();
        let copied = self.store.import_copy(&source, &id, "pdf").expect("copy");
        self.database
            .write(|transaction| {
                documents::insert(
                    transaction,
                    &NewDocument {
                        stored_filename: copied.stored_filename.clone(),
                        id: id.clone(),
                        title: name.to_owned(),
                        original_filename: name.to_owned(),
                        file_extension: "pdf".to_owned(),
                        mime_type: "application/pdf".to_owned(),
                        file_size: i64::try_from(copied.size).unwrap_or(i64::MAX),
                        content_hash: copied.sha256.clone(),
                        workspace_id: None,
                        folder_id: None,
                        metadata: serde_json::json!({}),
                    },
                )
            })
            .expect("document");
        (id, source)
    }

    fn managed(&self, id: &str) -> PathBuf {
        self.store.path_for(&format!("{id}.pdf")).expect("path")
    }

    /// The check as the command runs it, on a new connection.
    fn check(&self) -> IntegrityReport {
        self.database
            .read_fresh(|connection| check(connection, &self.store))
            .expect("check")
    }
}

/// A file of managed storage that no document refers to, written `age` ago.
fn leftover(setup: &Setup, age: Duration) -> PathBuf {
    let id = new_id();
    let path = setup.store.path_for(&format!("{id}.pdf")).expect("path");
    fs::create_dir_all(path.parent().expect("shard")).expect("shard");
    fs::write(&path, b"left behind").expect("leftover");
    File::options()
        .write(true)
        .open(&path)
        .expect("open")
        .set_modified(SystemTime::now() - age)
        .expect("date");
    path
}

#[test]
fn a_sound_knowledge_base_has_no_problem() {
    let setup = Setup::new();
    setup.document("cours.pdf", b"%PDF cours");
    setup
        .database
        .write(|transaction| {
            notes::create(
                transaction,
                &NoteContent {
                    title: "Montage".to_owned(),
                    content: "Le NE555".to_owned(),
                    content_format: NoteFormat::Plain,
                    content_text: "Le NE555".to_owned(),
                },
                None,
                None,
            )
            .map(|_| ())
        })
        .expect("note");
    let report = setup.check();
    assert!(report.ok, "{:?}", report.problems);
    assert_eq!(report.documents, 1);
}

#[test]
fn broken_references_are_reported_by_table() {
    let setup = Setup::new();
    setup
        .database
        .with_writer(|connection| {
            connection.pragma_update(None, "foreign_keys", "OFF")?;
            connection.execute(
                "INSERT INTO folders (id, workspace_id, name, name_key, created_at, updated_at)
                 VALUES ('f', 'missing-workspace', 'Dossier', 'dossier', 0, 0)",
                [],
            )?;
            connection.pragma_update(None, "foreign_keys", "ON")?;
            Ok(())
        })
        .expect("corrupt on purpose");
    let report = setup.check();
    assert!(!report.ok);
    assert!(
        report
            .problems
            .contains(&IntegrityProblem::BrokenReferences {
                table: "folders".to_owned(),
                count: 1
            })
    );
}

#[test]
fn missing_and_altered_copies_are_named_and_put_back_from_the_same_file_only() {
    let setup = Setup::new();
    let (lost, lost_source) = setup.document("perdu.pdf", b"%PDF perdu");
    let (damaged, damaged_source) = setup.document("abime.pdf", b"%PDF abime");
    fs::remove_file(setup.managed(&lost)).expect("lost");
    fs::write(setup.managed(&damaged), b"%PDF ab").expect("truncated");
    let report = setup.check();
    assert_eq!(
        report.problems,
        vec![
            IntegrityProblem::AlteredFile {
                document_id: damaged.clone(),
                title: "abime.pdf".to_owned(),
                in_trash: false
            },
            IntegrityProblem::MissingFile {
                document_id: lost.clone(),
                title: "perdu.pdf".to_owned(),
                in_trash: false
            },
        ]
    );

    // Another file is refused, and nothing changes.
    let other = setup.dir.path().join("autre.pdf");
    fs::write(&other, b"%PDF autre").expect("other");
    let hash = |id: &str| -> String {
        setup
            .database
            .read(|connection| documents::get(connection, id))
            .expect("document")
            .content_hash
    };
    assert!(
        !setup
            .store
            .restore_copy(&other, &format!("{lost}.pdf"), &hash(&lost))
            .expect("checked")
    );
    assert!(!setup.managed(&lost).exists());
    assert!(
        !setup
            .store
            .restore_copy(&other, &format!("{damaged}.pdf"), &hash(&damaged))
            .expect("checked")
    );
    assert_eq!(fs::read(setup.managed(&damaged)).expect("kept"), b"%PDF ab");

    // The very same files put the copies back; the user's files are untouched.
    assert!(
        setup
            .store
            .restore_copy(&lost_source, &format!("{lost}.pdf"), &hash(&lost))
            .expect("restored")
    );
    assert!(
        setup
            .store
            .restore_copy(&damaged_source, &format!("{damaged}.pdf"), &hash(&damaged))
            .expect("restored")
    );
    assert_eq!(fs::read(&lost_source).expect("source"), b"%PDF perdu");
    assert!(setup.check().ok);
}

#[test]
fn files_no_document_refers_to_are_set_aside_never_deleted() {
    let setup = Setup::new();
    setup.document("cours.pdf", b"%PDF cours");
    let old = leftover(&setup, Duration::from_secs(3600));
    // Younger than ten minutes: perhaps an import being written. Neither reported nor moved.
    let young = leftover(&setup, Duration::from_secs(5));
    let report = setup.check();
    assert_eq!(
        report.problems,
        vec![IntegrityProblem::UnreferencedFiles {
            count: 1,
            bytes: 11
        }]
    );

    let set_aside = setup
        .database
        .read(|connection| {
            set_aside_unreferenced(connection, &setup.store, &setup.paths.backups_dir)
        })
        .expect("set aside");
    assert_eq!(set_aside.count, 1);
    let folder = PathBuf::from(set_aside.folder.expect("folder"));
    assert!(folder.starts_with(&setup.paths.backups_dir));
    let kept = folder
        .join(old.parent().and_then(Path::file_name).expect("shard"))
        .join(old.file_name().expect("name"));
    assert_eq!(fs::read(kept).expect("kept"), b"left behind");
    assert!(!old.exists());
    assert!(young.exists());
    assert!(setup.check().ok);

    // Nothing left to set aside: no folder created.
    let again = setup
        .database
        .read(|connection| {
            set_aside_unreferenced(connection, &setup.store, &setup.paths.backups_dir)
        })
        .expect("nothing");
    assert_eq!((again.count, again.folder), (0, None));
}

#[test]
fn an_incomplete_search_index_is_found_and_built_again() {
    let setup = Setup::new();
    let (document, _) = setup.document("cours.pdf", b"%PDF cours");
    setup
        .database
        .with_writer(|connection| {
            connection.execute(
                "DELETE FROM search_entries WHERE entity_id = ?1",
                [&document],
            )?;
            connection.execute(
                "INSERT INTO search_entries (entity_type, entity_id, index_name, row_id)
                 VALUES ('note', 'gone', 'title', 999999)",
                [],
            )?;
            Ok(())
        })
        .expect("index damaged on purpose");
    assert_eq!(
        setup.check().problems,
        vec![IntegrityProblem::SearchIndex {
            missing: 1,
            stale: 1
        }]
    );
    let indexed = setup.database.write(rebuild_search_index).expect("rebuilt");
    assert_eq!(indexed, 1);
    assert!(setup.check().ok);
}

#[test]
fn a_damaged_database_is_reported_with_sqlite_detail() {
    let setup = Setup::new();
    // A table whose index lost a row: SQLite's structural check notices it.
    setup
        .database
        .with_writer(|connection| {
            connection.execute_batch(
                "CREATE TABLE probe (value TEXT); CREATE INDEX probe_value ON probe (value);
                 INSERT INTO probe VALUES ('a'), ('b');
                 PRAGMA writable_schema = ON;
                 UPDATE sqlite_schema SET sql = 'CREATE INDEX probe_value ON probe (value DESC)'
                   WHERE name = 'probe_value';
                 PRAGMA writable_schema = OFF;",
            )?;
            Ok(())
        })
        .expect("damage on purpose");
    let report = setup.check();
    assert!(
        report
            .problems
            .iter()
            .any(|problem| matches!(problem, IntegrityProblem::DatabaseDamaged { detail } if !detail.is_empty())),
        "{:?}",
        report.problems
    );
}

#[test]
fn the_check_is_not_fooled_by_connections_that_lived_through_writes() {
    // Several documents indexed one by one, then one of them indexed twice more: SQLite's check of the
    // full-text tables, run on a connection that had read them before these writes, reported a checksum
    // mismatch that does not exist. Found by the native validation; the check now runs on a new connection.
    let setup = Setup::new();
    let documents: Vec<String> = (0..7)
        .map(|index| {
            setup
                .document(
                    &format!("document-{index}.pdf"),
                    format!("%PDF numero {index}").as_bytes(),
                )
                .0
        })
        .collect();
    setup
        .database
        .write(|transaction| {
            for (index, id) in documents.iter().enumerate() {
                transaction.execute(
                    "INSERT OR REPLACE INTO document_contents (document_id, content_text, extractor, extracted_at)
                     VALUES (?1, ?2, 'test', 0)",
                    params![id, format!("broches {index} : VCC, numero 8, composant NE555")],
                )?;
                index::sync(transaction, crate::repo::EntityKind::Document, id)?;
            }
            Ok(())
        })
        .expect("texts");
    // Every long-lived reader reads the full-text tables once.
    for _ in 0..8 {
        setup
            .database
            .read(|connection| {
                Ok(connection
                    .query_row("PRAGMA integrity_check", [], |row| row.get::<_, String>(0))?)
            })
            .expect("warm");
    }
    for _ in 0..2 {
        setup
            .database
            .write(|transaction| {
                index::sync(
                    transaction,
                    crate::repo::EntityKind::Document,
                    &documents[0],
                )
            })
            .expect("indexed again");
    }
    let report = setup.check();
    assert!(report.ok, "{:?}", report.problems);
}
