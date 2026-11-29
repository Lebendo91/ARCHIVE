//! Application settings (specification §15): typed values stored as JSON under a key.

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

use crate::ai::retrieval::ContextSize;
use crate::error::{AppError, AppResult};
use crate::util::now_ms;

const LANGUAGE_KEY: &str = "general.language";
const STARTUP_PAGE_KEY: &str = "general.startup_page";
const DEFAULT_WORKSPACE_KEY: &str = "general.default_workspace";
const NOTIFICATION_DURATION_KEY: &str = "notifications.duration";
const NOTIFICATION_CONFIRMATIONS_KEY: &str = "notifications.confirmations";
const TEXT_SIZE_KEY: &str = "appearance.text_size";
const MOTION_KEY: &str = "appearance.motion";
const ASSISTANT_CONTEXT_KEY: &str = "assistant.context_size";
const ASSISTANT_HISTORY_KEY: &str = "assistant.share_history";
/// Identifiers are UUIDs: anything longer is not one.
const ID_MAX: usize = 64;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Language {
    #[default]
    Fr,
    En,
}

/// The page the application opens on (specification §15.1).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum StartupPage {
    #[default]
    Overview,
    Library,
    Notes,
    /// The page shown when the application was last closed (remembered by the interface).
    LastPage,
}

/// How long notifications stay on screen (specification §15.1; WCAG 2.2.1, adjustable timing).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum NotificationDuration {
    #[default]
    Standard,
    /// Twice the standard time.
    Long,
    /// Until the user closes them.
    UntilClosed,
}

/// Size of the interface text (specification §15.2: limited customization, the brand unchanged).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TextSize {
    #[default]
    Standard,
    Large,
    Larger,
}

/// Animations of the interface: as the operating system asks, or always reduced.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Motion {
    #[default]
    System,
    Reduced,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppSettings {
    pub language: Language,
    pub startup_page: StartupPage,
    /// Where documents imported and notes created outside a workspace go, if anywhere. Only an existing
    /// workspace that is not archived: otherwise they stay outside any workspace.
    pub default_workspace: Option<String>,
    pub notification_duration: NotificationDuration,
    /// Whether the confirmations of completed actions are shown. Errors and warnings always are.
    pub notification_confirmations: bool,
    pub text_size: TextSize,
    pub motion: Motion,
    /// How much of the knowledge base goes with each question to the AI provider.
    pub assistant_context: ContextSize,
    /// Whether the conversation so far is sent with each question.
    pub assistant_history: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: Language::default(),
            startup_page: StartupPage::default(),
            default_workspace: None,
            notification_duration: NotificationDuration::default(),
            notification_confirmations: true,
            text_size: TextSize::default(),
            motion: Motion::default(),
            assistant_context: ContextSize::default(),
            assistant_history: true,
        }
    }
}

/// A field that may be absent (unchanged), `null` (cleared) or a value: `Some(None)` for `null`.
fn present<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct SettingsPatch {
    #[serde(default)]
    #[ts(optional)]
    pub language: Option<Language>,
    #[serde(default)]
    #[ts(optional)]
    pub startup_page: Option<StartupPage>,
    /// A workspace id, or `null` for none.
    #[serde(default, deserialize_with = "present")]
    #[ts(optional)]
    pub default_workspace: Option<Option<String>>,
    #[serde(default)]
    #[ts(optional)]
    pub notification_duration: Option<NotificationDuration>,
    #[serde(default)]
    #[ts(optional)]
    pub notification_confirmations: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub text_size: Option<TextSize>,
    #[serde(default)]
    #[ts(optional)]
    pub motion: Option<Motion>,
    #[serde(default)]
    #[ts(optional)]
    pub assistant_context: Option<ContextSize>,
    #[serde(default)]
    #[ts(optional)]
    pub assistant_history: Option<bool>,
}

fn read_value<T: for<'de> Deserialize<'de>>(
    connection: &Connection,
    key: &str,
) -> AppResult<Option<T>> {
    let stored: Option<String> = connection
        .query_row(
            "SELECT setting_value FROM app_settings WHERE setting_key = ?1",
            [key],
            |row| row.get(0),
        )
        .optional()?;
    Ok(stored.and_then(|text| match serde_json::from_str(&text) {
        Ok(value) => Some(value),
        Err(error) => {
            // A value that this version cannot read must not block the application: the default applies.
            log::warn!("ignoring invalid setting {key}: {error}");
            None
        }
    }))
}

fn write_value<T: Serialize>(transaction: &Transaction<'_>, key: &str, value: &T) -> AppResult<()> {
    let text = serde_json::to_string(value)
        .map_err(|error| crate::error::AppError::Internal(error.to_string()))?;
    transaction.execute(
        "INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at",
        params![key, text, now_ms()],
    )?;
    Ok(())
}

/// Whether `id` names a workspace that new content can go into: it exists and is not archived.
fn usable_workspace(connection: &Connection, id: &str) -> AppResult<bool> {
    Ok(connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM workspaces WHERE id = ?1 AND is_archived = 0)",
        [id],
        |row| row.get(0),
    )?)
}

/// Settings in force: stored values, or defaults for the missing ones.
pub fn load(connection: &Connection) -> AppResult<AppSettings> {
    let defaults = AppSettings::default();
    // A default workspace deleted or archived since (or absent from a restored backup) no longer applies.
    let default_workspace = match read_value::<String>(connection, DEFAULT_WORKSPACE_KEY)? {
        Some(id) if usable_workspace(connection, &id)? => Some(id),
        _ => None,
    };
    Ok(AppSettings {
        language: read_value(connection, LANGUAGE_KEY)?.unwrap_or(defaults.language),
        startup_page: read_value(connection, STARTUP_PAGE_KEY)?.unwrap_or(defaults.startup_page),
        default_workspace,
        notification_duration: read_value(connection, NOTIFICATION_DURATION_KEY)?
            .unwrap_or(defaults.notification_duration),
        notification_confirmations: read_value(connection, NOTIFICATION_CONFIRMATIONS_KEY)?
            .unwrap_or(defaults.notification_confirmations),
        text_size: read_value(connection, TEXT_SIZE_KEY)?.unwrap_or(defaults.text_size),
        motion: read_value(connection, MOTION_KEY)?.unwrap_or(defaults.motion),
        assistant_context: read_value(connection, ASSISTANT_CONTEXT_KEY)?
            .unwrap_or(defaults.assistant_context),
        assistant_history: read_value(connection, ASSISTANT_HISTORY_KEY)?
            .unwrap_or(defaults.assistant_history),
    })
}

pub fn update(transaction: &Transaction<'_>, patch: &SettingsPatch) -> AppResult<AppSettings> {
    if let Some(language) = patch.language {
        write_value(transaction, LANGUAGE_KEY, &language)?;
    }
    if let Some(page) = patch.startup_page {
        write_value(transaction, STARTUP_PAGE_KEY, &page)?;
    }
    match &patch.default_workspace {
        None => {}
        Some(None) => {
            transaction.execute(
                "DELETE FROM app_settings WHERE setting_key = ?1",
                [DEFAULT_WORKSPACE_KEY],
            )?;
        }
        Some(Some(id)) => {
            if id.len() > ID_MAX || !usable_workspace(transaction, id)? {
                return Err(AppError::InvalidInput(
                    "the default workspace must be an existing workspace that is not archived"
                        .to_owned(),
                ));
            }
            write_value(transaction, DEFAULT_WORKSPACE_KEY, id)?;
        }
    }
    if let Some(duration) = patch.notification_duration {
        write_value(transaction, NOTIFICATION_DURATION_KEY, &duration)?;
    }
    if let Some(confirmations) = patch.notification_confirmations {
        write_value(transaction, NOTIFICATION_CONFIRMATIONS_KEY, &confirmations)?;
    }
    if let Some(size) = patch.text_size {
        write_value(transaction, TEXT_SIZE_KEY, &size)?;
    }
    if let Some(motion) = patch.motion {
        write_value(transaction, MOTION_KEY, &motion)?;
    }
    if let Some(context) = patch.assistant_context {
        write_value(transaction, ASSISTANT_CONTEXT_KEY, &context)?;
    }
    if let Some(history) = patch.assistant_history {
        write_value(transaction, ASSISTANT_HISTORY_KEY, &history)?;
    }
    load(transaction)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::testing::open_temporary;

    #[test]
    fn defaults_apply_until_a_value_is_stored() {
        let (_dir, database) = open_temporary();
        let defaults = database.read(load).expect("load");
        assert_eq!(defaults.language, Language::Fr);
        assert_eq!(defaults.assistant_context, ContextSize::Standard);
        assert!(
            defaults.assistant_history,
            "the conversation is sent by default, as in every assistant"
        );
        assert_eq!(defaults.startup_page, StartupPage::Overview);
        assert_eq!(defaults.default_workspace, None);
        assert_eq!(
            defaults.notification_duration,
            NotificationDuration::Standard
        );
        assert!(defaults.notification_confirmations);
        assert_eq!(defaults.text_size, TextSize::Standard);
        assert_eq!(defaults.motion, Motion::System);
        let updated = database
            .write(|tx| {
                update(
                    tx,
                    &SettingsPatch {
                        language: Some(Language::En),
                        startup_page: Some(StartupPage::LastPage),
                        notification_duration: Some(NotificationDuration::UntilClosed),
                        notification_confirmations: Some(false),
                        text_size: Some(TextSize::Larger),
                        motion: Some(Motion::Reduced),
                        assistant_context: Some(ContextSize::Compact),
                        assistant_history: Some(false),
                        ..SettingsPatch::default()
                    },
                )
            })
            .expect("update");
        assert_eq!(updated.language, Language::En);
        let reloaded = database.read(load).expect("reload");
        assert_eq!(
            reloaded,
            AppSettings {
                language: Language::En,
                startup_page: StartupPage::LastPage,
                default_workspace: None,
                notification_duration: NotificationDuration::UntilClosed,
                notification_confirmations: false,
                text_size: TextSize::Larger,
                motion: Motion::Reduced,
                assistant_context: ContextSize::Compact,
                assistant_history: false,
            }
        );
    }

    fn workspace(database: &crate::db::Database, name: &str) -> String {
        database
            .write(|tx| {
                crate::repo::workspaces::create(
                    tx,
                    &crate::repo::workspaces::NewWorkspace {
                        name: name.to_owned(),
                        description: None,
                        color: None,
                        icon: None,
                    },
                )
            })
            .expect("workspace")
            .id
    }

    fn set_default(database: &crate::db::Database, choice: Option<&str>) -> AppResult<AppSettings> {
        database.write(|tx| {
            update(
                tx,
                &SettingsPatch {
                    default_workspace: Some(choice.map(str::to_owned)),
                    ..SettingsPatch::default()
                },
            )
        })
    }

    #[test]
    fn the_default_workspace_is_an_existing_workspace_that_is_not_archived() {
        let (_dir, database) = open_temporary();
        let research = workspace(&database, "Recherche");
        let archived = workspace(&database, "Ancien");
        database
            .write(|tx| crate::repo::workspaces::set_archived(tx, &archived, true).map(|_| ()))
            .expect("archived");

        assert_eq!(
            set_default(&database, Some(&research))
                .expect("set")
                .default_workspace,
            Some(research.clone())
        );
        // Unknown, archived or absurd ids are refused, and the choice in force stays.
        for refused in [archived.as_str(), "unknown", &"x".repeat(200)] {
            assert!(matches!(
                set_default(&database, Some(refused)),
                Err(AppError::InvalidInput(_))
            ));
        }
        assert_eq!(
            database.read(load).expect("load").default_workspace,
            Some(research.clone())
        );
        // A patch without the field leaves it; `null` clears it.
        database
            .write(|tx| {
                update(
                    tx,
                    &SettingsPatch {
                        motion: Some(Motion::Reduced),
                        ..SettingsPatch::default()
                    },
                )
            })
            .expect("other setting");
        assert_eq!(
            database.read(load).expect("load").default_workspace,
            Some(research)
        );
        assert_eq!(
            set_default(&database, None)
                .expect("cleared")
                .default_workspace,
            None
        );
    }

    #[test]
    fn a_default_workspace_archived_or_deleted_since_no_longer_applies() {
        let (_dir, database) = open_temporary();
        let research = workspace(&database, "Recherche");
        set_default(&database, Some(&research)).expect("set");
        database
            .write(|tx| crate::repo::workspaces::set_archived(tx, &research, true).map(|_| ()))
            .expect("archived");
        assert_eq!(database.read(load).expect("load").default_workspace, None);
        // Brought back from the archive, it applies again: the choice was kept.
        database
            .write(|tx| crate::repo::workspaces::set_archived(tx, &research, false).map(|_| ()))
            .expect("unarchived");
        assert_eq!(
            database.read(load).expect("load").default_workspace,
            Some(research.clone())
        );
        database
            .write(|tx| crate::repo::workspaces::delete(tx, &research).map(|_| ()))
            .expect("deleted");
        assert_eq!(database.read(load).expect("load").default_workspace, None);
    }

    #[test]
    fn a_patch_tells_an_absent_default_workspace_from_a_cleared_one() {
        let absent: SettingsPatch =
            serde_json::from_str(r#"{"motion":"reduced"}"#).expect("absent");
        assert_eq!(absent.default_workspace, None);
        let cleared: SettingsPatch =
            serde_json::from_str(r#"{"defaultWorkspace":null}"#).expect("cleared");
        assert_eq!(cleared.default_workspace, Some(None));
        let chosen: SettingsPatch =
            serde_json::from_str(r#"{"defaultWorkspace":"abc"}"#).expect("chosen");
        assert_eq!(chosen.default_workspace, Some(Some("abc".to_owned())));
        assert!(serde_json::from_str::<SettingsPatch>(r#"{"textSize":"huge"}"#).is_err());
    }

    #[test]
    fn an_unreadable_stored_value_falls_back_to_the_default() {
        let (_dir, database) = open_temporary();
        database
            .write(|tx| {
                tx.execute(
                    "INSERT INTO app_settings VALUES ('general.language', '\"klingon\"', 0)",
                    [],
                )?;
                Ok(())
            })
            .expect("store invalid value");
        assert_eq!(database.read(load).expect("load").language, Language::Fr);
    }

    #[test]
    fn unknown_fields_in_a_patch_are_rejected() {
        let parsed: Result<SettingsPatch, _> =
            serde_json::from_str(r#"{"language":"en","theme":"pink"}"#);
        assert!(parsed.is_err());
    }
}
