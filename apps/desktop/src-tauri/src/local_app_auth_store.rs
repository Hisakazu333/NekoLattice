//! Private JSON persistence for verifiable local app credentials and scoped
//! workspace grants, kept completely separate from legacy Bundle authorizations.

use std::fs;
use std::path::{Path, PathBuf};

use nekolattice_service::local_app::{LocalAppAuthSnapshot, LocalAppAuthStore};

use crate::device_identity::app_config_dir;

pub fn load_local_app_auth_store(now_ms: u64) -> Result<LocalAppAuthStore, String> {
    let path = local_app_auth_file_path()?;
    load_local_app_auth_store_at(&path, now_ms)
}

pub fn save_local_app_auth_store(store: &LocalAppAuthStore) -> Result<(), String> {
    let path = local_app_auth_file_path()?;
    save_local_app_auth_store_at(&path, store)
}

pub(crate) fn load_local_app_auth_store_at(
    path: &Path,
    now_ms: u64,
) -> Result<LocalAppAuthStore, String> {
    if !path.exists() {
        return Ok(LocalAppAuthStore::new());
    }
    let content = fs::read_to_string(path).map_err(|error| {
        format!(
            "failed to read local app auth store {}: {error}",
            path.display()
        )
    })?;
    let snapshot: LocalAppAuthSnapshot = serde_json::from_str(&content).map_err(|error| {
        format!(
            "invalid local app auth store format {}: {error}",
            path.display()
        )
    })?;
    LocalAppAuthStore::from_snapshot(snapshot, now_ms).map_err(|error| error.into_message())
}

pub(crate) fn save_local_app_auth_store_at(
    path: &Path,
    store: &LocalAppAuthStore,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            format!(
                "failed to create local app auth directory {}: {error}",
                parent.display()
            )
        })?;
    }
    let snapshot = store.to_snapshot();
    let json = serde_json::to_string_pretty(&snapshot)
        .map_err(|error| format!("failed to serialize local app auth store: {error}"))?;
    crate::atomic_file::replace_private_file(path, json.as_bytes()).map_err(|error| {
        format!(
            "failed to write local app auth store {}: {error}",
            path.display()
        )
    })
}

pub(crate) fn local_app_auth_file_path() -> Result<PathBuf, String> {
    Ok(app_config_dir()?.join("local_app_auth.json"))
}
