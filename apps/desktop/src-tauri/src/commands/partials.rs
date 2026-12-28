//! Local storage settings. The renderer can only confirm opaque IDs from a
//! previous review, never pass filesystem paths to the cleanup backend.
use super::{app_config_dir, expand_home_dir, AppState};
use crate::partial_cleanup::{Cleanup, Review, BUSY};
use nekolattice_core::now_ms;
use nekolattice_storage::partial::Interruption;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

static RUNNING: Mutex<()> = Mutex::new(());

fn configured_root(state: &AppState) -> Result<PathBuf, String> {
    let config = state.config.lock().map_err(|e| e.to_string())?;
    Ok(expand_home_dir(&config.receive_dir))
}

pub(super) fn record_interruption(root: &Path, event: Interruption) {
    let result = app_config_dir()
        .and_then(|config| Cleanup::new(&config, root))
        .and_then(|store| store.record(event, now_ms() as u64));
    if result.is_err() {
        eprintln!("NekoLattice: interrupted file left outside automatic cleanup");
    }
}

#[tauri::command(async)]
pub fn review_partials(state: State<'_, AppState>) -> Result<Review, String> {
    Cleanup::new(&app_config_dir()?, &configured_root(&state)?)?.review()
}

#[tauri::command(async)]
pub fn set_partial_retention(
    state: State<'_, AppState>,
    scope: String,
    days: u8,
) -> Result<(), String> {
    Cleanup::new(&app_config_dir()?, &configured_root(&state)?)?.set_days(&scope, days)
}

fn clean(state: &AppState, review: Option<(String, Vec<String>)>) -> Result<usize, String> {
    let _run = RUNNING.try_lock().map_err(|_| BUSY)?;
    let root = configured_root(state)?;
    let store = Cleanup::new(&app_config_dir()?, &root)?;
    let idle = || {
        let active = state.active_receive.try_lock().ok()?;
        if active.is_some() {
            return None;
        }
        let config = state.config.try_lock().ok()?;
        if root != expand_home_dir(&config.receive_dir) {
            return None;
        }
        Some((active, config))
    };
    match review {
        Some((scope, ids)) => store.clear(&scope, &ids, idle),
        None => store.expire(now_ms() as u64, idle),
    }
}

#[tauri::command]
pub async fn clear_partials(
    app: AppHandle,
    scope: String,
    ids: Vec<String>,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        clean(&app.state::<AppState>(), Some((scope, ids)))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub(crate) fn expire_partials_on_startup(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        if clean(&app.state::<AppState>(), None).is_err() {
            eprintln!("NekoLattice: skipped resume cleanup on startup");
        }
    });
}
